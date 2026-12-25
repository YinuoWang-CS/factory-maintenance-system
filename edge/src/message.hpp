#pragma once
#include <chrono>
#include <string>

using Clock = std::chrono::system_clock;

// 一条要发给网关的消息：设备读数，或者报警
struct Message {
    enum class Kind { Reading, Alarm };
    Kind kind;
    std::string json;                              // 一行 JSON，不含换行符
};

struct Reading {
    std::string machine;
    Clock::time_point time;
    double temperature;                            // 摄氏度
    double vibration;                              // 毫米/秒
    int parts;                                     // 这一秒做好的件数
    int defects;                                   // 其中的次品
};

struct Alarm {
    std::string machine;
    std::string code;                              // TEMP_HIGH 或 VIB_HIGH
    bool critical;
    double value;
    Clock::time_point time;
};

std::string to_iso8601(Clock::time_point time);    // 2026-01-01T08:00:00.123Z
Message to_message(const Reading& reading);
Message to_message(const Alarm& alarm);
