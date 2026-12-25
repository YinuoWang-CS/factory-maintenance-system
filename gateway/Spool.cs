using System.Text.Json;
using Microsoft.Extensions.Options;

namespace Gateway;

/// <summary>
/// 硬盘上的待发送队列：每一批是一个文件，发送成功才删除。
/// 网关突然断电、服务器停了几个小时，数据都还在，恢复以后接着发。
/// </summary>
public sealed class Spool
{
    private readonly string _folder;
    private readonly string _rejected;
    private readonly int _max;
    private readonly SemaphoreSlim _signal = new(0);
    private int _count;

    public Spool(IOptions<GatewayOptions> options)
    {
        _folder = Path.GetFullPath(options.Value.SpoolFolder);
        _rejected = Path.Combine(_folder, "rejected");
        _max = options.Value.MaxSpoolFiles;
        Directory.CreateDirectory(_rejected);
        foreach (var half in Directory.GetFiles(_folder, "*.tmp")) File.Delete(half);      // 上次写到一半就断电的文件
        _count = Directory.GetFiles(_folder, "*.json").Length;
        if (_count > 0) _signal.Release();                        // 上次没发完的，启动后马上发
    }

    public int Count => Volatile.Read(ref _count);
    public bool Full => Count >= _max;

    public async Task SaveAsync(Batch batch)
    {
        var path = Path.Combine(_folder, batch.BatchId + ".json");
        // 先写临时文件再改名。改名是一瞬间完成的，所以永远不会读到只写了一半的文件
        await using (var file = File.Create(path + ".tmp"))
        {
            await JsonSerializer.SerializeAsync(file, batch, GatewayJson.Default.Batch);
        }
        File.Move(path + ".tmp", path);
        Interlocked.Increment(ref _count);
        _signal.Release();
    }

    /// <summary>最早的一批。没有就等待。编号按时间生成，所以按文件名排序就是按时间排序。</summary>
    public async Task<string> NextAsync(CancellationToken stop)
    {
        while (true)
        {
            var first = Directory.EnumerateFiles(_folder, "*.json").Order(StringComparer.Ordinal).FirstOrDefault();
            if (first is not null) return first;
            await _signal.WaitAsync(stop);
        }
    }

    public void Done(string path) { File.Delete(path); Interlocked.Decrement(ref _count); }

    /// <summary>服务器说内容有错（400），重发多少次都没用。移到一边，不能让它挡住后面的数据。</summary>
    public void Reject(string path)
    {
        File.Move(path, Path.Combine(_rejected, Path.GetFileName(path)), overwrite: true);
        Interlocked.Decrement(ref _count);
    }
}
