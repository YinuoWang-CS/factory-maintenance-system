#pragma once
#include <string>

// TCP 连接。对象销毁时自动关闭连接（RAII），不会泄漏
class TcpClient {
public:
    TcpClient() = default;
    ~TcpClient() { close(); }

    // 一个连接只能有一个主人：不能复制，只能转移
    TcpClient(const TcpClient&) = delete;
    TcpClient& operator=(const TcpClient&) = delete;
    TcpClient(TcpClient&& other) noexcept : fd_(other.fd_) { other.fd_ = -1; }
    TcpClient& operator=(TcpClient&& other) noexcept;

    bool connect(const std::string& host, const std::string& port);
    bool send_line(const std::string& line);       // 自动在后面加换行符；失败返回 false
    void close();
    [[nodiscard]] bool connected() const { return fd_ >= 0; }

private:
    int fd_ = -1;                                  // 操作系统给的连接编号，-1 表示没有连接
};
