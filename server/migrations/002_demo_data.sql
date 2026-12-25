-- 演示数据：4 个用户、4 台设备。所有演示账号的密码都是 demo1234
INSERT INTO users (username, display_name, role, password_hash) VALUES
    ('operator',   '李操作', 'operator',   '$2b$10$3HclFu.ncXjSFKwn1lv0LeEUQ5tnDTMqOQrrIVJ954reU/dlbbn7u'),
    ('technician', '王维修', 'technician', '$2b$10$3HclFu.ncXjSFKwn1lv0LeEUQ5tnDTMqOQrrIVJ954reU/dlbbn7u'),
    ('technician2', '陈维修', 'technician', '$2b$10$3HclFu.ncXjSFKwn1lv0LeEUQ5tnDTMqOQrrIVJ954reU/dlbbn7u'),
    ('manager',    '张主管', 'manager',    '$2b$10$3HclFu.ncXjSFKwn1lv0LeEUQ5tnDTMqOQrrIVJ954reU/dlbbn7u');

INSERT INTO machines (code, name, line, ideal_per_hour, created_at) VALUES
    ('CNC-01', '数控机床 1 号', 'A 线', 60,  now() - interval '30 days'),
    ('CNC-02', '数控机床 2 号', 'A 线', 60,  now() - interval '30 days'),
    ('PRS-01', '冲压机 1 号',   'B 线', 240, now() - interval '30 days'),
    ('INJ-01', '注塑机 1 号',   'B 线', 120, now() - interval '30 days');
