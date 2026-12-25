#pragma once
#include <array>
#include <cstddef>

// 环形缓冲区：只保留最近 N 个数，新的覆盖最旧的。
// 内存大小固定，不会反复申请内存，适合在设备旁边长期运行。
template <typename T, std::size_t N>
class RingBuffer {
public:
    void push(T value) {
        if (size_ == N) {
            sum_ -= data_[next_];                  // 减去要被覆盖的旧值
        } else {
            ++size_;
        }
        data_[next_] = value;
        sum_ += value;
        next_ = (next_ + 1) % N;                   // 走到末尾就回到开头
    }

    [[nodiscard]] bool full() const { return size_ == N; }
    [[nodiscard]] std::size_t size() const { return size_; }
    // 平均值：一直记着总和，所以不管 N 多大，都只需要一次除法
    [[nodiscard]] T mean() const { return size_ == 0 ? T{} : sum_ / static_cast<T>(size_); }

private:
    std::array<T, N> data_{};
    std::size_t next_ = 0;
    std::size_t size_ = 0;
    T sum_{};
};
