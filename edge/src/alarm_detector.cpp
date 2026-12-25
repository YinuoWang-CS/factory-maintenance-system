#include "alarm_detector.hpp"

#include <utility>

AlarmDetector::AlarmDetector(std::string machine, std::string code, Limits limits, std::chrono::seconds repeat)
    : machine_(std::move(machine)), code_(std::move(code)), limits_(limits), repeat_(repeat) {}

std::optional<Alarm> AlarmDetector::update(double value, Clock::time_point now) {
    window_.push(value);
    if (!window_.full()) return std::nullopt;      // 数据还不够，先不判断

    const double mean = window_.mean();
    const State before = state_;
    if (mean < limits_.clear) {
        state_ = State::Normal;
    } else if (mean > limits_.critical) {
        state_ = State::Critical;
    } else if (mean > limits_.warning && state_ == State::Normal) {
        state_ = State::Warning;                   // 已经是 Critical 时，不降回 Warning
    }                                              // 在恢复线和报警线之间：保持原来的状态

    if (state_ == State::Normal) return std::nullopt;
    const bool worse = state_ > before;
    if (!worse && now - last_sent_ < repeat_) return std::nullopt;
    last_sent_ = now;
    return Alarm{machine_, code_, state_ == State::Critical, mean, now};
}
