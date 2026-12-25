#include "machine.hpp"

#include <algorithm>
#include <utility>

Machine::Machine(MachineSpec spec, unsigned seed)
    : spec_(std::move(spec)), random_(seed), temperature_(spec_.temperature), vibration_(spec_.vibration) {}

Reading Machine::tick(Clock::time_point now) {
    if (fault_left_ > 0 && --fault_left_ == 0) fault_ = Fault::None;

    // 出故障时，目标值变高。实际值每秒向目标靠近 6%，所以曲线是慢慢升上去的，和真实设备一样
    const double target_t = fault_ == Fault::Temperature ? 102.0 : spec_.temperature;
    const double target_v = fault_ == Fault::Vibration ? 9.5 : spec_.vibration;
    temperature_ += (target_t - temperature_) * 0.06 + noise(0.25);
    vibration_ = std::max(0.0, vibration_ + (target_v - vibration_) * 0.06 + noise(0.05));

    Reading r{spec_.code, now, temperature_, vibration_, 0, 0};
    if (temperature_ < 95.0 && vibration_ < 7.5) {               // 太热或振动太大时，设备自动停下
        unfinished_ += spec_.parts_per_hour / 3600.0 * (0.88 + noise(0.03));
        while (unfinished_ >= 1.0) {
            unfinished_ -= 1.0;
            ++r.parts;
            if (std::bernoulli_distribution(spec_.defect_rate)(random_)) ++r.defects;
        }
    }
    return r;
}
