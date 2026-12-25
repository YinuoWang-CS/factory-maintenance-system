using System.Text.Json.Serialization;

namespace Gateway;

// record：专门用来装数据的类型。编译器自动生成构造函数、相等比较和 ToString
public sealed record Reading(string Machine, DateTimeOffset Ts, double Temperature, double Vibration, int Parts, int Defects);

public sealed record Alarm(string EventId, string Machine, string Code, string Level, string Message, double Value, DateTimeOffset OccurredAt);

public sealed record Batch(string BatchId, IReadOnlyList<Reading> Readings, IReadOnlyList<Alarm> Alarms);

/// <summary>JSON 源生成器：编译时就写好转换代码，不在运行时用反射，更快也更省内存。</summary>
[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase, RespectNullableAnnotations = true,
    RespectRequiredConstructorParameters = true)]
[JsonSerializable(typeof(Reading))]
[JsonSerializable(typeof(Alarm))]
[JsonSerializable(typeof(Batch))]
public sealed partial class GatewayJson : JsonSerializerContext;
