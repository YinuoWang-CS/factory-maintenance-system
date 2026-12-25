-- 演示用的 30 天历史（模拟数据，不是真实工厂的）。有了它，指标页面一打开就有内容可看
SELECT setseed(0.42);                                   -- 固定随机种子，每次生成的结果一样

-- 1. 历史工单：每台设备每隔 1 到 4 天坏一次
WITH plan AS (
    SELECT m.id AS machine_id, m.code, n,
           m.created_at + interval '1 day' * (n * CASE m.code WHEN 'PRS-01' THEN 1.6 WHEN 'CNC-01' THEN 2.6 ELSE 4.1 END + random()) AS created_at,
           random() AS kind, random() AS wait, random() AS fix, random() AS cause
    FROM machines m, generate_series(0, 17) AS n
), orders AS (
    SELECT *,
           CASE WHEN kind < 0.35 THEN 4 WHEN kind < 0.65 THEN 3 ELSE 2 END AS priority,
           -- 大部分故障来自报警；冲压机主要是振动，注塑机主要是温度
           CASE WHEN kind > 0.85 THEN NULL
                WHEN code = 'PRS-01' OR (code LIKE 'CNC%' AND cause < 0.6) THEN 'VIB_HIGH' ELSE 'TEMP_HIGH' END AS alarm_code
    FROM plan WHERE created_at < now() - interval '1 day'
)
INSERT INTO work_orders (machine_id, title, priority, status, source, alarm_code, alarm_count, reporter_id, assignee_id,
                         root_cause, created_at, claimed_at, started_at, resolved_at, closed_at, version)
SELECT machine_id,
       CASE alarm_code WHEN 'VIB_HIGH' THEN '振动过高' WHEN 'TEMP_HIGH' THEN '温度过高' ELSE '有异响，请检查' END,
       priority, 'CLOSED', CASE WHEN alarm_code IS NULL THEN 'manual' ELSE 'alarm' END, alarm_code,
       CASE WHEN alarm_code IS NULL THEN 0 ELSE 1 + floor(cause * 6)::int END,
       CASE WHEN alarm_code IS NULL THEN (SELECT id FROM users WHERE username = 'operator') END,
       (SELECT id FROM users WHERE username = CASE WHEN wait < 0.6 THEN 'technician' ELSE 'technician2' END),
       CASE WHEN alarm_code = 'VIB_HIGH'  THEN (ARRAY['轴承磨损', '轴承磨损', '螺丝松动', '润滑不足'])[1 + floor(cause * 4)::int]
            WHEN alarm_code = 'TEMP_HIGH' THEN (ARRAY['冷却液不足', '冷却液不足', '风扇堵塞', '传感器故障'])[1 + floor(fix * 4)::int]
            ELSE '螺丝松动' END,
       created_at,
       created_at + interval '1 minute' * (3 + wait * 25 / priority),                    -- 越紧急，接单越快
       created_at + interval '1 minute' * (8 + wait * 40 / priority),
       created_at + interval '1 minute' * (30 + wait * 40 / priority + fix * fix * 240),
       created_at + interval '1 minute' * (60 + wait * 40 / priority + fix * fix * 240),
       6
FROM orders;

-- 2. 每小时产量：停机的时间没有产量
INSERT INTO production_hourly (machine_id, hour, parts, defects)
SELECT machine_id, hour, parts, round(parts * CASE code WHEN 'INJ-01' THEN 0.035 ELSE 0.012 END * (0.5 + random()))::int
FROM (
    SELECT m.id AS machine_id, m.code, h.hour,
           floor(m.ideal_per_hour * (0.80 + 0.15 * random()) * (1 - d.down))::int AS parts
    FROM machines m
    CROSS JOIN generate_series(date_trunc('hour', m.created_at) + interval '1 hour',
                               date_trunc('hour', now()) - interval '1 hour', interval '1 hour') AS h (hour)
    LEFT JOIN LATERAL (                                 -- 这一小时里，停机占多大比例
        -- 注意：没有停机时 sum 是 NULL，而 LEAST(1, NULL) 会得到 1，所以要先用 COALESCE 换成 0
        SELECT LEAST(1, COALESCE(sum(EXTRACT(EPOCH FROM LEAST(w.resolved_at, h.hour + interval '1 hour')
                                                       - GREATEST(w.created_at, h.hour))), 0) / 3600)::float AS down
        FROM work_orders w
        WHERE w.machine_id = m.id AND w.priority = 4
          AND w.created_at < h.hour + interval '1 hour' AND w.resolved_at > h.hour
    ) d ON true
) t;
