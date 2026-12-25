cmake_minimum_required(VERSION 3.20)
project(edge LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

# 检查工具：cmake -DSANITIZE=address 找内存错误，-DSANITIZE=thread 找多线程抢数据的错误
set(SANITIZE "" CACHE STRING "address 或 thread")
if(SANITIZE)
  add_compile_options(-fsanitize=${SANITIZE} -g -O1)
  add_link_options(-fsanitize=${SANITIZE})
endif()

find_package(Threads REQUIRED)

# 业务代码做成一个库，主程序和测试都用它
add_library(edge_core src/alarm_detector.cpp src/machine.cpp src/message.cpp src/tcp_client.cpp)
target_include_directories(edge_core PUBLIC src)
target_compile_options(edge_core PRIVATE -Wall -Wextra -Wpedantic -Werror)      # 有警告就不让编译通过
target_link_libraries(edge_core PUBLIC Threads::Threads)

add_executable(edge src/main.cpp)
target_link_libraries(edge PRIVATE edge_core)

option(BUILD_TESTS "编译测试" ON)
if(BUILD_TESTS)
  include(FetchContent)                                # 自动下载 GoogleTest
  FetchContent_Declare(googletest URL https://github.com/google/googletest/archive/refs/tags/v1.17.0.tar.gz
                       URL_HASH SHA256=65fab701d9829d38cb77c14acdc431d2108bfdbf8979e40eb8ae567edf10b27c)
  FetchContent_MakeAvailable(googletest)
  enable_testing()
  add_executable(edge_tests tests/alarm_detector_test.cpp tests/bounded_queue_test.cpp tests/machine_test.cpp
                            tests/message_test.cpp tests/tcp_client_test.cpp)
  target_link_libraries(edge_tests PRIVATE edge_core GTest::gtest_main)
  include(GoogleTest)
  gtest_discover_tests(edge_tests)
endif()
