// 设备端程序：每台设备一个线程，每秒产生一个读数，并在本地判断要不要报警。
// 主线程负责发送。断网时消息先留在队列里，连上以后继续发。
//
//   ./edge --host localhost --port 9000 --fault CNC-01:temperature
#include <atomic>
#include <chrono>
#include <csignal>
#include <iostream>
#include <string>
#include <thread>
#include <vector>

#include "alarm_detector.hpp"
#include "bounded_queue.hpp"
#include "machine.hpp"
#include "tcp_client.hpp"

using namespace std::chrono_literals;

namespace {

std::atomic<bool> running{true};                   // 多个线程都会读它，所以要用 atomic
extern "C" void on_signal(int) { running = false; }

struct Options {
    std::string host = "localhost";
    std::string port = "9000";
    std::string fault_machine;                     // 启动 20 秒后，让这台设备出故障
    Fault fault = Fault::None;
    double random_fault = 0.0;                     // 每台设备每秒随机出故障的概率
};

Options parse(int argc, char** argv) {
    Options o;
    for (int i = 1; i + 1 < argc; i += 2) {
        const std::string key = argv[i];
        const std::string value = argv[i + 1];
        if (key == "--host") o.host = value;
        else if (key == "--port") o.port = value;
        else if (key == "--random-fault") o.random_fault = std::stod(value);
        else if (key == "--fault") {
            const auto colon = value.find(':');
            o.fault_machine = value.substr(0, colon);
            o.fault = value.substr(colon + 1) == "vibration" ? Fault::Vibration : Fault::Temperature;
        }
    }
    return o;
}

void run_machine(const MachineSpec& spec, unsigned seed, const Options& options, BoundedQueue& queue) {
    Machine machine(spec, seed);
    AlarmDetector temperature(spec.code, "TEMP_HIGH", {80.0, 92.0, 75.0});
    AlarmDetector vibration(spec.code, "VIB_HIGH", {4.5, 7.1, 3.5});
    std::mt19937 dice(seed + 1000);
    auto next = std::chrono::steady_clock::now();
    for (int second = 0; running; ++second) {
        if (second == 20 && options.fault_machine == spec.code) machine.inject(options.fault, 120);
        if (machine.fault() == Fault::None && std::bernoulli_distribution(options.random_fault)(dice)) {
            machine.inject(dice() % 2 ? Fault::Temperature : Fault::Vibration, 120);
        }
        const auto now = Clock::now();
        const Reading r = machine.tick(now);
        queue.push(to_message(r));
        if (const auto alarm = temperature.update(r.temperature, now)) queue.push(to_message(*alarm));
        if (const auto alarm = vibration.update(r.vibration, now)) queue.push(to_message(*alarm));
        next += 1s;
        std::this_thread::sleep_until(next);       // 按固定时刻醒来。用 sleep_for 的话，误差会一秒一秒积累
    }
}

}  // namespace

int main(int argc, char** argv) {
    const Options options = parse(argc, argv);
    std::signal(SIGINT, on_signal);
    std::signal(SIGTERM, on_signal);

    const std::vector<MachineSpec> specs = {
        {"CNC-01", 58, 1.4, 60, 0.012}, {"CNC-02", 56, 1.3, 60, 0.012},
        {"PRS-01", 49, 2.4, 240, 0.012}, {"INJ-01", 66, 0.8, 120, 0.035},
    };
    BoundedQueue queue(20000);                     // 4 台设备，大约能存 80 分钟的数据
    std::vector<std::thread> threads;
    for (std::size_t i = 0; i < specs.size(); ++i) {
        threads.emplace_back(run_machine, std::cref(specs[i]), static_cast<unsigned>(i + 1), std::cref(options), std::ref(queue));
    }
    std::thread stopper([&] {                      // 收到停止信号后，叫醒正在等消息的主线程
        while (running) std::this_thread::sleep_for(100ms);
        queue.close();
    });

    TcpClient client;
    auto wait = 1s;
    while (running) {
        if (!client.connected()) {
            if (client.connect(options.host, options.port)) {
                std::cout << "已连接网关，队列里有 " << queue.size() << " 条消息" << std::endl;
                wait = 1s;
            } else {
                std::cout << "连不上网关，" << wait.count() << " 秒后再试" << std::endl;
                for (auto left = wait * 10; running && left > 0s; left -= 1s) std::this_thread::sleep_for(100ms);       // 分成小段睡，收到停止信号时能马上退出
                wait = std::min(wait * 2, std::chrono::seconds(30));             // 每次多等一倍，最多 30 秒
                continue;
            }
        }
        auto message = queue.pop();
        if (!message) break;
        if (!client.send_line(message->json)) queue.push_front(std::move(*message));
    }
    for (auto& t : threads) t.join();
    stopper.join();
    std::cout << "已停止。丢弃的读数：" << queue.dropped() << std::endl;
}
