namespace Gateway;

/// <summary>运行情况的计数。多个线程同时加，所以用 Interlocked，不会少算。</summary>
public sealed class Metrics
{
    private long _received, _invalid, _sentBatches, _failedSends, _connections;

    public void Received() => Interlocked.Increment(ref _received);
    public void Invalid() => Interlocked.Increment(ref _invalid);
    public void SentBatch() => Interlocked.Increment(ref _sentBatches);
    public void FailedSend() => Interlocked.Increment(ref _failedSends);
    public void Connection(int change) => Interlocked.Add(ref _connections, change);

    /// <summary>Prometheus 能读懂的文字格式。</summary>
    public string ToPrometheus(int spoolFiles) => $"""
        # TYPE gateway_messages_received_total counter
        gateway_messages_received_total {Interlocked.Read(ref _received)}
        # TYPE gateway_messages_invalid_total counter
        gateway_messages_invalid_total {Interlocked.Read(ref _invalid)}
        # TYPE gateway_batches_sent_total counter
        gateway_batches_sent_total {Interlocked.Read(ref _sentBatches)}
        # TYPE gateway_send_failures_total counter
        gateway_send_failures_total {Interlocked.Read(ref _failedSends)}
        # TYPE gateway_connections gauge
        gateway_connections {Interlocked.Read(ref _connections)}
        # TYPE gateway_spool_files gauge
        gateway_spool_files {spoolFiles}

        """;
}
