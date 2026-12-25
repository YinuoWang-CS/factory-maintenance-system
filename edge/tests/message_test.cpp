#include "message.hpp"

#include <gtest/gtest.h>

static const auto TIME = Clock::time_point(std::chrono::milliseconds(1767225600123LL));      // 2026-01-01 00:00:00.123

TEST(MessageTest, 时间格式) { EXPECT_EQ(to_iso8601(TIME), "2026-01-01T00:00:00.123Z"); }

TEST(MessageTest, 读数的格式) {
    EXPECT_EQ(to_message(Reading{"CNC-01", TIME, 61.234, 1.5, 2, 1}).json,
              R"({"type":"reading","machine":"CNC-01","ts":"2026-01-01T00:00:00.123Z","temperature":61.23,"vibration":1.500,"parts":2,"defects":1})");
}

TEST(MessageTest, 报警的格式_编号由设备和类型和时间组成) {
    EXPECT_EQ(to_message(Alarm{"CNC-01", "TEMP_HIGH", true, 95.5, TIME}).json,
              R"({"type":"alarm","eventId":"CNC-01-TEMP_HIGH-1767225600123","machine":"CNC-01","code":"TEMP_HIGH","level":"critical","message":"温度过高","value":95.50,"occurredAt":"2026-01-01T00:00:00.123Z"})");
}
