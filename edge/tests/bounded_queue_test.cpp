#include "bounded_queue.hpp"

#include <gtest/gtest.h>

#include <thread>
#include <vector>

static Message reading(const std::string& text) { return {Message::Kind::Reading, text}; }
static Message alarm(const std::string& text) { return {Message::Kind::Alarm, text}; }

TEST(BoundedQueueTest, 先进先出) {
    BoundedQueue q(10);
    q.push(reading("1"));
    q.push(reading("2"));
    EXPECT_EQ(q.pop()->json, "1");
    EXPECT_EQ(q.pop()->json, "2");
}

TEST(BoundedQueueTest, 满了丢最旧的读数_报警留下) {
    BoundedQueue q(3);
    q.push(alarm("报警"));
    q.push(reading("旧"));
    q.push(reading("中"));
    q.push(reading("新"));
    EXPECT_EQ(q.dropped(), 1u);
    EXPECT_EQ(q.pop()->json, "报警");
    EXPECT_EQ(q.pop()->json, "中");
    EXPECT_EQ(q.pop()->json, "新");
}

TEST(BoundedQueueTest, 发送失败放回去_顺序不变) {
    BoundedQueue q(10);
    q.push(reading("1"));
    q.push(reading("2"));
    q.push_front(*q.pop());
    EXPECT_EQ(q.pop()->json, "1");
}

TEST(BoundedQueueTest, 关闭后先取完剩下的再返回空) {
    BoundedQueue q(10);
    q.push(reading("1"));
    q.close();
    EXPECT_EQ(q.pop()->json, "1");
    EXPECT_FALSE(q.pop().has_value());
}

TEST(BoundedQueueTest, 关闭会叫醒正在等待的线程) {
    BoundedQueue q(10);
    std::thread waiter([&] { EXPECT_FALSE(q.pop().has_value()); });
    q.close();
    waiter.join();                                             // 没被叫醒的话，测试会卡在这里
}

TEST(BoundedQueueTest, 八个线程同时放_一条不少) {
    BoundedQueue q(100000);
    std::vector<std::thread> producers;
    for (int t = 0; t < 8; ++t) {
        producers.emplace_back([&] { for (int i = 0; i < 2000; ++i) q.push(reading("x")); });
    }
    int count = 0;
    std::thread consumer([&] { while (q.pop()) ++count; });
    for (auto& p : producers) p.join();
    q.close();
    consumer.join();
    EXPECT_EQ(count, 16000);
}
