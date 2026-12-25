# 工厂设备报修系统

[English](README.md) | 中文

[![CI](https://github.com/YinuoWang-CS/factory-maintenance-system/actions/workflows/ci.yml/badge.svg)](https://github.com/YinuoWang-CS/factory-maintenance-system/actions/workflows/ci.yml)

设备坏了，从发现到修好，全部在一个系统里完成。传感器发现异常时自动报警开单，维修工在手机上接单，主管能看到每台设备的停机时间和效率。

![现场页面](docs/images/floor.png)

## 解决什么问题

很多工厂还在用电话和纸质单子报修，常见的麻烦有三个：

| 问题 | 这个系统怎么解决 |
|---|---|
| 设备坏了没人发现，等到停机才知道 | 设备端每秒读传感器，发现异常自动开单 |
| 两个维修工去修同一台，或者都以为对方去了 | 一张单只有一个人能接成功，所有人的画面实时更新 |
| 说不清哪台设备最差、什么原因最多 | 自动计算 OEE、MTBF、MTTR 和故障原因排行 |

## 系统结构

```mermaid
flowchart LR
  E["设备端 edge<br/>C++17<br/>读传感器、判断报警"] -- "TCP，每行一条 JSON" --> G["网关 gateway<br/>C# / .NET 10<br/>凑成一批，先存硬盘再发送"]
  G -- "HTTP，按批次编号去重" --> S["后端 server<br/>TypeScript / NestJS"]
  S --> P[(PostgreSQL)]
  S <--> R[(Redis)]
  B["网页 web<br/>React 19"] -- "REST + WebSocket" --> S
  M["Prometheus + Grafana"] -. 每 5 秒读一次 .-> S & G
```

- **断网也不丢数据**：设备端有内存队列，网关有硬盘队列，服务器恢复后按顺序补发。
- **重复发送也不会算两次**：网关的每一批数据都有编号，后端收到相同编号就跳过。
- **同一个故障只开一张单**：由数据库的唯一索引保证，10 批数据同时到也一样。

## 运行

需要先安装 Docker。

```bash
git clone https://github.com/YinuoWang-CS/factory-maintenance-system.git
cd factory-maintenance-system
docker compose up --build
```

第一次要下载镜像和编译，会比较慢。看到 `服务器已启动` 之后，打开：

| 网址 | 内容 |
|---|---|
| http://localhost:8080 | 网页。点演示账号就能登录 |
| http://localhost:8080/api/docs | 接口文档，可以直接试 |
| http://localhost:3002 | Grafana 监控 |

启动约 1 分钟后，冲压机 PRS-01 会振动异常，看板上会自动出现一张紧急工单。

停止：`docker compose down`。连数据一起删除：`docker compose down -v`。

## 页面

| 设备详情 | 主管的指标页 |
|---|---|
| ![设备详情](docs/images/machine.png) | ![指标](docs/images/kpi.png) |

手机上也能用：

<img src="docs/images/m_floor.png" width="300" alt="手机页面">

## 测试

| 测试 | 数量 | 检查什么 |
|---|---|---|
| 设备端 | 26 | 报警判断、多线程队列、网络断开。另外用 AddressSanitizer 和 ThreadSanitizer 各跑一遍 |
| 网关 | 7 | 粘包、坏数据、服务器出错、断电重启 |
| 后端 | 40 | 权限、状态机、并发抢单、重复数据、指标计算（连真的 PostgreSQL） |
| 网页 | 13 | 按钮、表单、错误提示 |
| 端到端 | 8 | 用真的浏览器走完整流程，两个人同时操作，还有手机和无障碍 |
| 压力 | — | 50 个人不停点击，同时每秒 4,000 条读数 |

<details><summary>怎么在自己电脑上运行测试</summary>

```bash
# 后端（先启动数据库，第一次要创建测试用的数据库）
docker compose up -d postgres redis
docker compose exec postgres createdb -U factory factory_test
cd server && npm ci && npm test && cd ..

# 网页
cd web && npm ci && npm test && cd ..

# 端到端：先启动整个系统
docker compose up -d --build --wait
cd e2e && npm ci && npx playwright install chromium && npx playwright test && cd ..

# 压力测试（需要安装 k6）
k6 run -e BASE_URL=http://localhost:8080 load/load.js

# 设备端（需要 CMake 和 C++ 编译器）
cmake -S edge -B edge/build && cmake --build edge/build && ctest --test-dir edge/build

# 网关（需要 .NET 10 SDK 和 Node）
cd gateway && dotnet build -c Release && node --test tests/gateway.test.mjs
```

</details>

修改代码时，可以只用 Docker 启动数据库，后端和网页直接运行，改完马上能看到：

```bash
docker compose up -d postgres redis
cd server && npm run dev        # http://localhost:3001
cd web && npm run dev           # http://localhost:5173
```

- [测试计划和发现的问题](docs/测试计划.md)
- [压力测试报告](docs/压测报告.md)：去掉热点行之后，数据接收的 p95 从 532 毫秒降到 283 毫秒

## 文件夹

```
edge/         设备端（C++17，CMake，GoogleTest）
gateway/      网关（C#，.NET 10）
server/       后端（NestJS，PostgreSQL，Redis）。migrations/ 里是数据库表结构
web/          网页（React，TanStack Query，Recharts）
e2e/          端到端测试（Playwright）
load/         压力测试（k6）
monitoring/   Prometheus 报警规则和 Grafana 看板
.github/      CI：测试全部通过后，发布 Docker 镜像
```

## 说明

- 设备数据是程序模拟的，30 天的历史工单也是生成的演示数据，不是真实工厂的数据。
- 演示账号的密码是公开的。真正上线前要改密码、`JWT_SECRET` 和 `INGEST_API_KEY`，并使用 HTTPS。
- 还没有做：接入真实的 PLC（例如 OPC UA）、备件库存管理、保养计划。
