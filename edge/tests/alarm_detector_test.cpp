#include "alarm_detector.hpp"

#include <gtest/gtest.h>

using namespace std::chrono_literals;

// 每秒喂一个数，返回产生的所有报警
static std::vector<Alarm> feed(AlarmDetector& d, Clock::time_point& now, double value, int seconds) {
    std::vector<Alarm> alarms;
    for (int i = 0; i < seconds; ++i) {
        now += 1s;
        if (auto a = d.update(value, now)) alarms.push_back(*a);
    }
    return alarms;
}

class AlarmDetectorTest : public ::testing::Test {
protected:
    AlarmDetector detector{"CNC-01", "TEMP_HIGH", {80, 92, 75}};
    Clock::time_point now{};
};

TEST_F(AlarmDetectorTest, 正常数值不报警) { EXPECT_TRUE(feed(detector, now, 60, 100).empty()); }

TEST_F(AlarmDetectorTest, 一次干扰不报警) {
    feed(detector, now, 60, 10);
    EXPECT_TRUE(feed(detector, now, 200, 1).empty());          // 平均值 = (60×9 + 200)/10 = 74
    EXPECT_FALSE(detector.active());
}

TEST_F(AlarmDetectorTest, 数据不够10个时不判断) {
    EXPECT_TRUE(feed(detector, now, 150, 9).empty());
    EXPECT_EQ(feed(detector, now, 150, 1).size(), 1u);
}

TEST_F(AlarmDetectorTest, 刚好等于报警线不报警) { EXPECT_TRUE(feed(detector, now, 80, 30).empty()); }

TEST_F(AlarmDetectorTest, 在报警线附近来回跳只报一次) {
    feed(detector, now, 60, 10);
    std::size_t count = 0;                         // 平均值在 78 和 82 之间来回，两次低于报警线 80，但没有低于恢复线 75
    for (double value : {82, 78, 82, 78, 82}) count += feed(detector, now, value, 10).size();
    EXPECT_EQ(count, 1u);
}

TEST_F(AlarmDetectorTest, 变严重时马上再报一次) {
    EXPECT_FALSE(feed(detector, now, 85, 12).at(0).critical);
    const auto alarms = feed(detector, now, 99, 10);
    ASSERT_EQ(alarms.size(), 1u);
    EXPECT_TRUE(alarms[0].critical);
}

TEST_F(AlarmDetectorTest, 持续报警时每分钟提醒一次) {
    EXPECT_EQ(feed(detector, now, 85, 10 + 125).size(), 3u);   // 第 10 秒、第 70 秒、第 130 秒
}

TEST_F(AlarmDetectorTest, 恢复之后再出问题会重新报警) {
    EXPECT_EQ(feed(detector, now, 85, 12).size(), 1u);
    feed(detector, now, 60, 12);
    EXPECT_FALSE(detector.active());
    EXPECT_EQ(feed(detector, now, 85, 12).size(), 1u);
}

TEST(RingBufferTest, 只保留最近N个) {
    RingBuffer<double, 3> b;
    EXPECT_EQ(b.mean(), 0);
    for (double v : {1.0, 2.0, 3.0, 10.0}) b.push(v);
    EXPECT_TRUE(b.full());
    EXPECT_DOUBLE_EQ(b.mean(), 5.0);                           // (2 + 3 + 10) / 3
}
