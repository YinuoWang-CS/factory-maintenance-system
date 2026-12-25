# Factory Maintenance System

English | [中文](README.zh-CN.md)

[![CI](https://github.com/YinuoWang-CS/factory-maintenance-system/actions/workflows/ci.yml/badge.svg)](https://github.com/YinuoWang-CS/factory-maintenance-system/actions/workflows/ci.yml)

When a machine breaks, everything from detection to repair happens in one system. A sensor reading that looks wrong raises an alarm and opens a work order automatically, a technician accepts it on a phone, and a supervisor sees the downtime and efficiency of every machine.

![Shop-floor page](docs/images/floor.png)

*The shop-floor page: machine status at the top, work orders by stage below. The interface is in Chinese.*

## The problem

Many factories still report faults by phone and paper. Three problems are common:

| Problem | How this system solves it |
|---|---|
| Nobody notices a fault until the machine stops | The edge device reads the sensors every second and opens a work order when something is wrong |
| Two technicians go to the same machine, or each thinks the other one went | Only one person can accept a work order, and everyone's screen updates live |
| Nobody can say which machine is worst or which cause is most common | OEE, MTBF, MTTR and a ranking of failure causes are calculated automatically |

## Architecture

```mermaid
flowchart LR
  E["Edge device<br/>C++17<br/>reads sensors, decides alarms"] -- "TCP, one JSON per line" --> G["Gateway<br/>C# / .NET 10<br/>batches, saves to disk, then sends"]
  G -- "HTTP, deduplicated by batch ID" --> S["Server<br/>TypeScript / NestJS"]
  S --> P[(PostgreSQL)]
  S <--> R[(Redis)]
  B["Web app<br/>React 19"] -- "REST + WebSocket" --> S
  M["Prometheus + Grafana"] -. scrape every 5 s .-> S & G
```

- **No data is lost when the network is down:** the edge device keeps a queue in memory and the gateway keeps one on disk. Both resend in order when the server is back.
- **Sending twice does not count twice:** every batch from the gateway has an ID, and the server skips an ID it has already received.
- **One fault opens only one work order:** a unique index in the database guarantees it, even when 10 batches arrive at the same time.

## Run it

Install Docker first.

```bash
git clone https://github.com/YinuoWang-CS/factory-maintenance-system.git
cd factory-maintenance-system
docker compose up --build
```

The first run downloads images and compiles, so it is slow. When you see `服务器已启动` ("server started"), open:

| Address | Content |
|---|---|
| http://localhost:8080 | Web app. Click a demo account to sign in |
| http://localhost:8080/api/docs | API documentation you can try directly |
| http://localhost:3002 | Grafana monitoring |

About 1 minute after start, press machine PRS-01 begins to vibrate abnormally and an urgent work order appears on the board.

Stop: `docker compose down`. Stop and delete the data too: `docker compose down -v`.

## Pages

| Machine detail | Supervisor's KPI page |
|---|---|
| ![Machine detail](docs/images/machine.png) | ![KPIs](docs/images/kpi.png) |

It also works on a phone:

<img src="docs/images/m_floor.png" width="300" alt="Phone view">

## Tests

| Tests | Count | What they check |
|---|---|---|
| Edge device | 26 | Alarm rules, multithreaded queue, network loss. Also run once each with AddressSanitizer and ThreadSanitizer |
| Gateway | 7 | Messages stuck together in TCP, bad data, server errors, restart after a power cut |
| Server | 40 | Permissions, state machine, two people grabbing the same job, duplicate data, KPI calculation (against a real PostgreSQL) |
| Web app | 13 | Buttons, forms, error messages |
| End to end | 8 | The whole flow in a real browser with two people at once, plus phone layout and accessibility |
| Load | — | 50 people clicking without pause while 4,000 readings arrive per second |

<details><summary>How to run the tests on your computer</summary>

```bash
# Server (start the databases first; create the test database the first time)
docker compose up -d postgres redis
docker compose exec postgres createdb -U factory factory_test
cd server && npm ci && npm test && cd ..

# Web app
cd web && npm ci && npm test && cd ..

# End to end: start the whole system first
docker compose up -d --build --wait
cd e2e && npm ci && npx playwright install chromium && npx playwright test && cd ..

# Load test (needs k6)
k6 run -e BASE_URL=http://localhost:8080 load/load.js

# Edge device (needs CMake and a C++ compiler)
cmake -S edge -B edge/build && cmake --build edge/build && ctest --test-dir edge/build

# Gateway (needs the .NET 10 SDK and Node)
cd gateway && dotnet build -c Release && node --test tests/gateway.test.mjs
```

</details>

While changing code, you can run only the databases in Docker and start the server and web app directly, so changes show at once:

```bash
docker compose up -d postgres redis
cd server && npm run dev        # http://localhost:3001
cd web && npm run dev           # http://localhost:5173
```

- [Test plan and problems found](docs/测试计划.md) (in Chinese)
- [Load test report](docs/压测报告.md) (in Chinese): after removing a hot row, the p95 of data ingestion fell from 532 ms to 283 ms

## Folders

```
edge/         edge device (C++17, CMake, GoogleTest)
gateway/      gateway (C#, .NET 10)
server/       server (NestJS, PostgreSQL, Redis). migrations/ holds the database schema
web/          web app (React, TanStack Query, Recharts)
e2e/          end-to-end tests (Playwright)
load/         load test (k6)
monitoring/   Prometheus alert rules and Grafana dashboard
.github/      CI: publishes Docker images after all tests pass
```

## Notes

- Machine data is simulated by a program, and the 30 days of past work orders are generated demo data. None of it comes from a real factory.
- The demo account passwords are public. Before real use, change the passwords, `JWT_SECRET` and `INGEST_API_KEY`, and use HTTPS.
- Not done yet: connecting a real PLC (for example over OPC UA), spare parts inventory, maintenance planning.
