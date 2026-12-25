#pragma once
#include <algorithm>
#include <condition_variable>
#include <cstddef>
#include <deque>
#include <mutex>
#include <optional>

#include "message.hpp"

// 多个线程共用的队列，有大小上限。
// 断网时消息会越积越多。满了以后，丢掉最旧的读数，但尽量不丢报警：少几个读数没关系，漏一个报警可能出事故。
class BoundedQueue {
public:
    explicit BoundedQueue(std::size_t capacity) : capacity_(capacity) {}

    void push(Message message) {
        {
            std::lock_guard<std::mutex> lock(mutex_);          // 离开这对大括号时自动解锁，中途出错也不会忘记
            if (items_.size() >= capacity_) drop_one();
            items_.push_back(std::move(message));
        }
        ready_.notify_one();                                   // 先解锁再叫醒对方，对方醒来就能马上拿到锁
    }

    // 取一条消息。队列空时，等待；关闭后，取完剩下的就返回空
    std::optional<Message> pop() {
        std::unique_lock<std::mutex> lock(mutex_);
        ready_.wait(lock, [this] { return closed_ || !items_.empty(); });       // 必须带条件：线程可能会无故醒来
        if (items_.empty()) return std::nullopt;
        Message message = std::move(items_.front());
        items_.pop_front();
        return message;
    }

    // 发送失败时放回最前面，保持顺序
    void push_front(Message message) {
        std::lock_guard<std::mutex> lock(mutex_);
        items_.push_front(std::move(message));
    }

    void close() {
        {
            std::lock_guard<std::mutex> lock(mutex_);
            closed_ = true;
        }
        ready_.notify_all();
    }

    [[nodiscard]] std::size_t size() const {
        std::lock_guard<std::mutex> lock(mutex_);
        return items_.size();
    }
    [[nodiscard]] std::size_t dropped() const {
        std::lock_guard<std::mutex> lock(mutex_);
        return dropped_;
    }

private:
    void drop_one() {
        auto oldest = std::find_if(items_.begin(), items_.end(),
                                   [](const Message& m) { return m.kind == Message::Kind::Reading; });
        items_.erase(oldest == items_.end() ? items_.begin() : oldest);         // 全是报警时，只能丢最旧的
        ++dropped_;
    }

    const std::size_t capacity_;
    mutable std::mutex mutex_;
    std::condition_variable ready_;
    std::deque<Message> items_;
    bool closed_ = false;
    std::size_t dropped_ = 0;
};
