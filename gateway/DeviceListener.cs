using System.Buffers;
using System.IO.Pipelines;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.Extensions.Options;

namespace Gateway;

/// <summary>第 1 步：接收设备的 TCP 连接，把每一行 JSON 变成对象，放进 Channel。</summary>
public sealed class DeviceListener(
    ChannelWriter<object> output, IOptions<GatewayOptions> options, Metrics metrics, ILogger<DeviceListener> log) : BackgroundService
{
    private const int MaxLine = 4096;                             // 一行最多 4 KB，防止有人一直发不换行的数据，把内存撑爆

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        // 能用 IPv6 就两种都接受。有些电脑和容器关掉了 IPv6，那就只用 IPv4，否则程序一启动就会报错退出
        var listener = new TcpListener(Socket.OSSupportsIPv6 ? IPAddress.IPv6Any : IPAddress.Any, options.Value.TcpPort);
        if (Socket.OSSupportsIPv6) listener.Server.DualMode = true;
        listener.Start();
        log.LogInformation("等待设备连接，端口 {Port}", options.Value.TcpPort);
        try
        {
            while (true)
            {
                var client = await listener.AcceptTcpClientAsync(stop);
                _ = HandleAsync(client, stop);                    // 不等它结束，马上去接下一台设备
            }
        }
        catch (OperationCanceledException) { }                    // 正常停止
        finally { listener.Stop(); }
    }

    private async Task HandleAsync(TcpClient client, CancellationToken stop)
    {
        var address = client.Client.RemoteEndPoint;
        metrics.Connection(+1);
        log.LogInformation("设备已连接：{Address}", address);
        try
        {
            using (client)
            {
                var reader = PipeReader.Create(client.GetStream());
                while (true)
                {
                    // TCP 是一条没有边界的水管：一次可能收到半行，也可能收到好几行（粘包）。
                    // 所以每次先把完整的行取出来，剩下的半行留到下一次
                    var result = await reader.ReadAsync(stop);
                    var buffer = result.Buffer;
                    while (TryReadLine(ref buffer, out var line)) await ParseAsync(line, stop);
                    if (buffer.Length > MaxLine) throw new InvalidDataException("一行超过 4 KB");
                    reader.AdvanceTo(buffer.Start, buffer.End);   // 告诉它：处理到哪里了，看到哪里了
                    if (result.IsCompleted) break;                // 对方关闭了连接
                }
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception e) when (e is IOException or InvalidDataException or SocketException)
        {
            log.LogWarning("设备 {Address} 断开：{Reason}", address, e.Message);
        }
        finally { metrics.Connection(-1); }
    }

    private static bool TryReadLine(ref ReadOnlySequence<byte> buffer, out ReadOnlySequence<byte> line)
    {
        var end = buffer.PositionOf((byte)'\n');
        if (end is null) { line = default; return false; }
        line = buffer.Slice(0, end.Value);
        buffer = buffer.Slice(buffer.GetPosition(1, end.Value));  // 跳过换行符
        return true;
    }

    private async ValueTask ParseAsync(ReadOnlySequence<byte> line, CancellationToken stop)
    {
        object? message;
        try { message = Parse(line); }
        catch (Exception e) when (e is JsonException or InvalidOperationException or KeyNotFoundException or FormatException) { message = null; }
        if (message is null)
        {
            metrics.Invalid();                                    // 一行坏了只跳过这一行，不断开连接
            return;
        }
        metrics.Received();
        await output.WriteAsync(message, stop);                   // Channel 满了会在这里等，于是不再读 TCP，设备那边也会慢下来（背压）
    }

    private static object? Parse(ReadOnlySequence<byte> line)
    {
        using var json = JsonDocument.Parse(line);
        return json.RootElement.GetProperty("type").GetString() switch
        {
            "reading" => json.RootElement.Deserialize(GatewayJson.Default.Reading),
            "alarm" => json.RootElement.Deserialize(GatewayJson.Default.Alarm),
            _ => null,
        };
    }
}
