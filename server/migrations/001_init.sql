-- 第 1 版表结构。以后要改表，就新建 002_xxx.sql，不改这个文件

-- 用户
CREATE TABLE users (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE,
    display_name  TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('operator', 'technician', 'manager')),   -- 操作员 / 维修工 / 主管
    password_hash TEXT NOT NULL
);

-- 设备
CREATE TABLE machines (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code         TEXT NOT NULL UNIQUE,                  -- 例如 CNC-01
    name         TEXT NOT NULL,
    line         TEXT NOT NULL,                         -- 所在产线
    ideal_per_hour INT NOT NULL,                        -- 理论产量（件/小时），用来计算 OEE
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 工单：系统的核心
CREATE TABLE work_orders (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    machine_id  BIGINT NOT NULL REFERENCES machines (id),
    title       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    priority    SMALLINT NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 4),            -- 1 低 2 中 3 高 4 紧急
    status      TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN
                ('OPEN', 'CLAIMED', 'IN_PROGRESS', 'WAITING_PARTS', 'RESOLVED', 'CLOSED', 'CANCELLED')),
    source      TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'alarm')),     -- 人工报修 / 设备报警
    alarm_code  TEXT,                                   -- 报警自动开单时才有
    alarm_count INT NOT NULL DEFAULT 0,                 -- 同一个问题报了几次警
    reporter_id BIGINT REFERENCES users (id),           -- 报警开的单没有报修人
    assignee_id BIGINT REFERENCES users (id),
    root_cause  TEXT,                                   -- 完工时必须填故障原因
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    claimed_at  TIMESTAMPTZ,
    started_at  TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    closed_at   TIMESTAMPTZ,
    version     INT NOT NULL DEFAULT 1                  -- 乐观锁：每改一次加 1
);

-- 关键约束：同一台设备、同一种报警，最多只能有一张「没关闭」的工单。
-- 设备每秒报一次警，也只会有一张单。这叫「部分唯一索引」，只对满足 WHERE 的行生效
CREATE UNIQUE INDEX one_open_order_per_alarm ON work_orders (machine_id, alarm_code)
    WHERE alarm_code IS NOT NULL AND status NOT IN ('CLOSED', 'CANCELLED');

-- 看板按状态查，再按优先级和时间排序
CREATE INDEX idx_orders_board ON work_orders (status, priority DESC, created_at);
CREATE INDEX idx_orders_machine ON work_orders (machine_id, created_at DESC);
-- 设备状态（运行 / 有故障 / 停机）不保存，由没修好的工单算出来。这个小索引只包含没修好的单，算起来很快
CREATE INDEX idx_orders_unresolved ON work_orders (machine_id, priority)
    WHERE status NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED');

-- 工单历史：谁、什么时候、做了什么。只增加，不修改
CREATE TABLE work_order_events (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    work_order_id BIGINT NOT NULL REFERENCES work_orders (id),
    actor_id      BIGINT REFERENCES users (id),         -- 空 = 系统自动
    action        TEXT NOT NULL,
    from_status   TEXT,
    to_status     TEXT NOT NULL,
    note          TEXT NOT NULL DEFAULT '',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_events_order ON work_order_events (work_order_id, id);

-- 报警记录
CREATE TABLE alarms (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id      TEXT NOT NULL UNIQUE,                 -- 网关生成的编号。网络重试时会重复发送，靠它去重
    machine_id    BIGINT NOT NULL REFERENCES machines (id),
    code          TEXT NOT NULL,                        -- TEMP_HIGH / VIB_HIGH
    level         TEXT NOT NULL CHECK (level IN ('warning', 'critical')),
    message       TEXT NOT NULL,
    value         DOUBLE PRECISION,
    occurred_at   TIMESTAMPTZ NOT NULL,
    work_order_id BIGINT REFERENCES work_orders (id)
);
CREATE INDEX idx_alarms_machine ON alarms (machine_id, occurred_at DESC);

-- 传感器读数：数量最大的表
CREATE TABLE telemetry (
    machine_id  BIGINT NOT NULL REFERENCES machines (id),
    ts          TIMESTAMPTZ NOT NULL,
    temperature REAL NOT NULL,
    vibration   REAL NOT NULL
);
CREATE INDEX idx_telemetry_machine_ts ON telemetry (machine_id, ts DESC);

-- 每小时产量：收到数据时直接累加（预聚合）。计算一个月的 OEE 时，只需要读几千行，不用扫描几百万条读数
CREATE TABLE production_hourly (
    machine_id BIGINT NOT NULL REFERENCES machines (id),
    hour       TIMESTAMPTZ NOT NULL,
    parts      INT NOT NULL,                            -- 总产量
    defects    INT NOT NULL,                            -- 其中的次品
    PRIMARY KEY (machine_id, hour)
);

-- 已经处理过的数据批次。网关重试时会重复发送同一批，靠它保证只算一次
CREATE TABLE ingest_batches (
    batch_id    TEXT PRIMARY KEY,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
