using System.Threading.Channels;
using Microsoft.Extensions.Options;

namespace Gateway;

/// <summary>第 2 步：把零散的消息凑成一批，写到硬盘。一条一条发的话，每条都要一次 HTTP 请求，太慢。</summary>
public sealed class BatchWriter(
    ChannelReader<object> input, Spool spool, IOptions<GatewayOptions> options, ILogger<BatchWriter> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        var maxWait = TimeSpan.FromMilliseconds(options.Value.BatchMilliseconds);
        while (!stop.IsCancellationRequested)
        {
            var messages = new List<object>(options.Value.BatchSize);
            try
            {
                if (spool.Full)                                   // 硬盘快满了，先不收新数据
                {
                    log.LogWarning("待发送的数据太多（{Count} 批），暂停接收", spool.Count);
                    await Task.Delay(TimeSpan.FromSeconds(1), stop);
                    continue;
                }
                messages.Add(await input.ReadAsync(stop));        // 等第一条，不限时间
                using var timer = CancellationTokenSource.CreateLinkedTokenSource(stop);
                timer.CancelAfter(maxWait);                       // 从第一条开始计时
                while (messages.Count < options.Value.BatchSize) messages.Add(await input.ReadAsync(timer.Token));
            }
            catch (OperationCanceledException) { }                // 时间到了，或者程序要停止：把已经收到的保存好
            if (messages.Count > 0) await spool.SaveAsync(ToBatch(messages));
        }
    }

    // CreateVersion7：按时间递增的编号，既不会重复，又能排序
    private static Batch ToBatch(List<object> messages) => new(
        Guid.CreateVersion7().ToString(), [.. messages.OfType<Reading>()], [.. messages.OfType<Alarm>()]);
}
