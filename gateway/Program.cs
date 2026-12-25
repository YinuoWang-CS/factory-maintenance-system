// 网关：连接车间设备和服务器。
//   设备 --TCP--> DeviceListener --Channel--> BatchWriter --硬盘--> BatchSender --HTTP--> 服务器
using System.Threading.Channels;
using Gateway;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);
builder.Services.Configure<GatewayOptions>(builder.Configuration.GetSection("Gateway"));
builder.Services.AddSingleton<Metrics>().AddSingleton<Spool>();

// 有上限的 Channel：满了就让写的一方等待，不会无限占用内存
var channel = Channel.CreateBounded<object>(new BoundedChannelOptions(5000) { SingleReader = true });
builder.Services.AddSingleton(channel.Reader).AddSingleton(channel.Writer);

builder.Services.AddHttpClient("server", (services, http) =>
{
    var options = services.GetRequiredService<IOptions<GatewayOptions>>().Value;
    http.BaseAddress = new Uri(options.ServerUrl);
    http.Timeout = TimeSpan.FromSeconds(10);
    http.DefaultRequestHeaders.Add("x-api-key", options.ApiKey);
});
builder.Services.AddHostedService<DeviceListener>().AddHostedService<BatchWriter>().AddHostedService<BatchSender>();

var app = builder.Build();
app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
app.MapGet("/metrics", (Metrics metrics, Spool spool) => Results.Text(metrics.ToPrometheus(spool.Count), "text/plain; version=0.0.4"));
app.Run();
