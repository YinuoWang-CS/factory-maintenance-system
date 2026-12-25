#include "message.hpp"

#include <cstdio>
#include <ctime>

std::string to_iso8601(Clock::time_point time) {
    using namespace std::chrono;
    const auto ms = duration_cast<milliseconds>(time.time_since_epoch()).count();
    const std::time_t seconds = ms / 1000;
    std::tm utc{};
    gmtime_r(&seconds, &utc);                      // 带 _r 的版本是线程安全的；普通的 gmtime 会共用一块内存
    char text[32];
    const std::size_t n = std::strftime(text, sizeof text, "%Y-%m-%dT%H:%M:%S", &utc);
    std::snprintf(text + n, sizeof text - n, ".%03dZ", static_cast<int>(ms % 1000));
    return text;
}

// 字段都是我们自己定义的简单文字和数字，不含引号等特殊字符，所以直接拼 JSON，不用引入额外的库
Message to_message(const Reading& r) {
    char json[256];
    std::snprintf(json, sizeof json,
                  R"({"type":"reading","machine":"%s","ts":"%s","temperature":%.2f,"vibration":%.3f,"parts":%d,"defects":%d})",
                  r.machine.c_str(), to_iso8601(r.time).c_str(), r.temperature, r.vibration, r.parts, r.defects);
    return {Message::Kind::Reading, json};
}

Message to_message(const Alarm& a) {
    const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(a.time.time_since_epoch()).count();
    char json[384];
    std::snprintf(json, sizeof json,
                  R"({"type":"alarm","eventId":"%s-%s-%lld","machine":"%s","code":"%s","level":"%s","message":"%s","value":%.2f,"occurredAt":"%s"})",
                  a.machine.c_str(), a.code.c_str(), static_cast<long long>(ms), a.machine.c_str(), a.code.c_str(),
                  a.critical ? "critical" : "warning", a.code == "TEMP_HIGH" ? "温度过高" : "振动过高", a.value,
                  to_iso8601(a.time).c_str());
    return {Message::Kind::Alarm, json};
}
