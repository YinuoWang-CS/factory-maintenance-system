#pragma once
#include <chrono>
#include <optional>
#include <string>

#include "message.hpp"
#include "ring_buffer.hpp"

struct Limits {
    double warning;                                // 平均值超过它：警告
    double critical;                               // 平均值超过它：严重
    double clear;                                  // 降到它以下，才算恢复正常（要比 warning 低一些）
};

// 判断一个传感器要不要报警。三个设计，都是为了减少误报：
//   1. 看最近 10 个读数的平均值，不看单个值。一次干扰不会报警
//   2. 报警线和恢复线分开。数值在报警线附近来回跳时，不会反复报警
//   3. 同一个报警持续时，每隔一分钟才提醒一次；情况变严重时，马上再报
class AlarmDetector {
public:
    AlarmDetector(std::string machine, std::string code, Limits limits,
                  std::chrono::seconds repeat = std::chrono::seconds(60));

    std::optional<Alarm> update(double value, Clock::time_point now);
    [[nodiscard]] bool active() const { return state_ != State::Normal; }

private:
    enum class State { Normal, Warning, Critical };

    std::string machine_;
    std::string code_;
    Limits limits_;
    std::chrono::seconds repeat_;
    RingBuffer<double, 10> window_;
    State state_ = State::Normal;
    Clock::time_point last_sent_{};
};
