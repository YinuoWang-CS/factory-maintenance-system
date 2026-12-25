using System.Net;
using Microsoft.Extensions.Options;

namespace Gateway;

/// <summary>第 3 步：把硬盘上的数据按顺序发给服务器。失败就重试，每次多等一倍时间。</summary>
public sealed class BatchSender(
    Spool spool, IHttpClientFactory clients, IOptions<GatewayOptions> options, Metrics metrics, ILogger<BatchSender> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        var failures = 0;
        try
        {
            while (true)
            {
                var path = await spool.NextAsync(stop);
                var error = await TrySendAsync(path, stop);
                if (error is null) { failures = 0; continue; }

                metrics.FailedSend();
                failures++;
                // 1、2、4、8……秒，最多 30 秒，再加一点随机时间：很多网关同时恢复时，不会一起冲向服务器
                var seconds = Math.Min(options.Value.MaxRetrySeconds, Math.Pow(2, failures - 1));
                var wait = TimeSpan.FromSeconds(seconds * (0.5 + Random.Shared.NextDouble() / 2));
                log.LogWarning("发送失败（第 {Failures} 次）：{Error}。{Seconds:F1} 秒后重试，还有 {Count} 批", failures, error, wait.TotalSeconds, spool.Count);
                await Task.Delay(wait, stop);
            }
        }
        catch (OperationCanceledException) { }
    }

    /// <summary>成功返回 null，失败返回原因。</summary>
    private async Task<string?> TrySendAsync(string path, CancellationToken stop)
    {
        using var body = new ByteArrayContent(await File.ReadAllBytesAsync(path, stop));
        body.Headers.ContentType = new("application/json");
        try
        {
            using var response = await clients.CreateClient("server").PostAsync("/api/ingest/batches", body, stop);
            if (response.IsSuccessStatusCode)
            {
                spool.Done(path);                                 // 如果刚好在这一行之前断电，重启后会再发一次。服务器按批次编号去重，所以没关系
                metrics.SentBatch();
                return null;
            }
            if (response.StatusCode is HttpStatusCode.BadRequest or HttpStatusCode.RequestEntityTooLarge)
            {
                log.LogError("服务器拒绝了这一批，已移到 rejected 文件夹：{Body}", await response.Content.ReadAsStringAsync(stop));
                spool.Reject(path);
                return null;
            }
            return $"服务器返回 {(int)response.StatusCode}";        // 401、429、5xx：以后可能会好，继续重试
        }
        catch (HttpRequestException e) { return e.Message; }
        catch (OperationCanceledException) when (!stop.IsCancellationRequested) { return "超时"; }
    }
}
