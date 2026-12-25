#include "tcp_client.hpp"

#include <arpa/inet.h>
#include <gtest/gtest.h>
#include <sys/socket.h>
#include <unistd.h>

#include <string>

// 测试用的小服务器：随便找一个空闲端口
struct TinyServer {
    int fd = ::socket(AF_INET, SOCK_STREAM, 0);
    std::string port;
    TinyServer() {
        sockaddr_in a{};
        a.sin_family = AF_INET;
        a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        ::bind(fd, reinterpret_cast<sockaddr*>(&a), sizeof a);
        ::listen(fd, 1);
        socklen_t len = sizeof a;
        ::getsockname(fd, reinterpret_cast<sockaddr*>(&a), &len);
        port = std::to_string(ntohs(a.sin_port));
    }
    ~TinyServer() { ::close(fd); }
};

TEST(TcpClientTest, 发出的内容带换行符) {
    TinyServer server;
    TcpClient client;
    ASSERT_TRUE(client.connect("127.0.0.1", server.port));
    ASSERT_TRUE(client.send_line("你好"));
    const int peer = ::accept(server.fd, nullptr, nullptr);
    char buffer[32]{};
    const auto n = ::recv(peer, buffer, sizeof buffer, 0);
    EXPECT_EQ(std::string(buffer, static_cast<std::size_t>(n)), "你好\n");
    ::close(peer);
}

TEST(TcpClientTest, 没人监听时连接失败_不会崩溃) {
    std::string port;
    { TinyServer gone; port = gone.port; }                     // 服务器已经关了
    TcpClient client;
    EXPECT_FALSE(client.connect("127.0.0.1", port));
    EXPECT_FALSE(client.send_line("x"));
}

TEST(TcpClientTest, 对方断开后_发送返回失败而不是让程序退出) {
    TinyServer server;
    TcpClient client;
    ASSERT_TRUE(client.connect("127.0.0.1", server.port));
    ::close(::accept(server.fd, nullptr, nullptr));
    bool ok = true;
    for (int i = 0; i < 100 && ok; ++i) { ok = client.send_line("x"); ::usleep(1000); }
    EXPECT_FALSE(ok);
    EXPECT_FALSE(client.connected());
}

TEST(TcpClientTest, 转移之后旧对象不再拥有连接) {
    TinyServer server;
    TcpClient a;
    ASSERT_TRUE(a.connect("127.0.0.1", server.port));
    TcpClient b = std::move(a);
    EXPECT_FALSE(a.connected());                               // NOLINT：就是要检查转移之后的状态
    EXPECT_TRUE(b.connected());
}
