#pragma once
#include <random>
#include <string>

#include "alarm_detector.hpp"
#include "message.hpp"

struct MachineSpec {
    std::string code;
    double temperature;                            // 正常温度
    double vibration;                              // 正常振动
    double parts_per_hour;                         // 理论产量
    double defect_rate;
};

enum class Fault { None, Temperature, Vibration };

// 模拟一台设备。没有真的传感器时，用它产生看起来合理的数据
class Machine {
public:
    Machine(MachineSpec spec, unsigned seed);

    Reading tick(Clock::time_point now);           // 过了一秒，产生一个读数
    void inject(Fault fault, int seconds) { fault_ = fault; fault_left_ = seconds; }    // 人为制造故障
    [[nodiscard]] Fault fault() const { return fault_; }
    [[nodiscard]] const MachineSpec& spec() const { return spec_; }

private:
    double noise(double size) { return std::normal_distribution<double>(0.0, size)(random_); }

    MachineSpec spec_;
    std::mt19937 random_;
    double temperature_;
    double vibration_;
    double unfinished_ = 0;                        // 还没做完的那一件，完成了多少
    Fault fault_ = Fault::None;
    int fault_left_ = 0;
};
