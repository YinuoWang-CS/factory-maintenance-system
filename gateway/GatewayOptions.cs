namespace Gateway;

/// <summary>网关的设置。可以用环境变量修改，例如 Gateway__ServerUrl=http://server:3001</summary>
public sealed class GatewayOptions
{
    public int TcpPort { get; set; } = 9000;                      // 设备连到这个端口
    public string ServerUrl { get; set; } = "http://localhost:3001";
    public string ApiKey { get; set; } = "dev-gateway-key";
    public string SpoolFolder { get; set; } = "spool";            // 还没发送成功的数据，保存在这个文件夹
    public int BatchSize { get; set; } = 200;                     // 满 200 条就发送
    public int BatchMilliseconds { get; set; } = 1000;            // 或者等够 1 秒就发送
    public int MaxSpoolFiles { get; set; } = 20_000;              // 最多存多少批，防止硬盘写满
    public int MaxRetrySeconds { get; set; } = 30;
}
