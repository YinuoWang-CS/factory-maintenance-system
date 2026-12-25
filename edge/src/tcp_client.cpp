#include "tcp_client.hpp"

#include <netdb.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

#include <memory>
#include <utility>

#ifndef MSG_NOSIGNAL                               // Mac 没有这个选项，用下面的 SO_NOSIGPIPE 代替
#define MSG_NOSIGNAL 0
#endif

TcpClient& TcpClient::operator=(TcpClient&& other) noexcept {
    if (this != &other) {
        close();
        fd_ = std::exchange(other.fd_, -1);
    }
    return *this;
}

bool TcpClient::connect(const std::string& host, const std::string& port) {
    close();
    addrinfo hints{};
    hints.ai_family = AF_UNSPEC;                   // IPv4 和 IPv6 都可以
    hints.ai_socktype = SOCK_STREAM;
    addrinfo* raw = nullptr;
    if (getaddrinfo(host.c_str(), port.c_str(), &hints, &raw) != 0) return false;
    // 智能指针配上自定义的释放函数：不管从哪里返回，都会调用 freeaddrinfo
    const std::unique_ptr<addrinfo, decltype(&freeaddrinfo)> list(raw, &freeaddrinfo);

    for (const addrinfo* a = list.get(); a != nullptr; a = a->ai_next) {        // 一个名字可能有多个地址，逐个试
        const int fd = ::socket(a->ai_family, a->ai_socktype, a->ai_protocol);
        if (fd < 0) continue;
        const timeval timeout{5, 0};               // 对方 5 秒不收数据，就当成断线
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof timeout);
#ifdef SO_NOSIGPIPE
        const int on = 1;
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on);
#endif
        if (::connect(fd, a->ai_addr, a->ai_addrlen) == 0) {
            fd_ = fd;
            return true;
        }
        ::close(fd);
    }
    return false;
}

bool TcpClient::send_line(const std::string& line) {
    if (fd_ < 0) return false;
    const std::string data = line + '\n';
    std::size_t sent = 0;
    while (sent < data.size()) {                   // send 可能只发出一部分，要循环直到发完
        const ssize_t n = ::send(fd_, data.data() + sent, data.size() - sent, MSG_NOSIGNAL);
        if (n <= 0) {
            close();
            return false;
        }
        sent += static_cast<std::size_t>(n);
    }
    return true;
}

void TcpClient::close() {
    if (fd_ >= 0) ::close(fd_);
    fd_ = -1;
}
