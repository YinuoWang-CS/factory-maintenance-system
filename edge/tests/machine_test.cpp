#include "machine.hpp"

#include <gtest/gtest.h>

using namespace std::chrono_literals;

static const MachineSpec SPEC{"PRS-01", 49, 2.4, 240, 0.02};

TEST(MachineTest, 种子一样_数据就一样) {
    Machine a(SPEC, 7), b(SPEC, 7);
    for (int i = 0; i < 100; ++i) EXPECT_EQ(a.tick({}).temperature, b.tick({}).temperature);
}

TEST(MachineTest, 一小时的产量在理论产量的80到95之间) {
    Machine m(SPEC, 1);
    int parts = 0;
    for (int i = 0; i < 3600; ++i) parts += m.tick({}).parts;
    EXPECT_GT(parts, 240 * 0.80);
    EXPECT_LT(parts, 240 * 0.95);
}

TEST(MachineTest, 故障时温度升高并停止生产_结束后恢复) {
    Machine m(SPEC, 1);
    m.inject(Fault::Temperature, 120);
    int parts = 0;
    for (int i = 0; i < 119; ++i) {
        const Reading r = m.tick({});
        if (i > 60) parts += r.parts;
    }
    EXPECT_EQ(parts, 0);
    EXPECT_GT(m.tick({}).temperature, 92);
    for (int i = 0; i < 120; ++i) m.tick({});
    EXPECT_NEAR(m.tick({}).temperature, 49, 4);
    EXPECT_EQ(m.fault(), Fault::None);
}

TEST(MachineTest, 从故障数据能检测出报警) {                    // 设备 + 报警判断，两部分一起测
    Machine m(SPEC, 1);
    AlarmDetector d("PRS-01", "TEMP_HIGH", {80, 92, 75});
    m.inject(Fault::Temperature, 120);
    Clock::time_point now{};
    std::vector<bool> levels;
    for (int i = 0; i < 118; ++i) {
        now += 1s;
        if (auto a = d.update(m.tick(now).temperature, now)) levels.push_back(a->critical);
    }
    ASSERT_GE(levels.size(), 2u);
    EXPECT_FALSE(levels[0]);                                   // 先警告
    EXPECT_TRUE(levels[1]);                                    // 再变严重
}
