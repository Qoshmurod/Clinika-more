-- Invented rows for the old schema: at least one of everything a clinic cannot afford to lose.
INSERT INTO departments (id, name, code, queue_prefix) VALUES
  ('d0000000-0000-4000-8000-000000000001', 'Terapiya', 'TER', 'T'), ('d0000000-0000-4000-8000-000000000002', 'Laboratoriya', 'LAB', 'L');
INSERT INTO services (id, department_id, name, code, price) VALUES
  ('50000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Ko''rik', 'TER-001', 80000),
  ('50000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002', 'Qon tahlili', 'LAB-001', 45000.50);
INSERT INTO users (id, login, password_hash, role, role_id, first_name, last_name) VALUES
  ('a0000000-0000-4000-8000-000000000001', 'boss', 'hash-1', 'SUPER_ADMIN', NULL, 'Sinov', 'Rahbar'),
  ('a0000000-0000-4000-8000-000000000002', 'kassir', 'hash-2', 'STAFF', (SELECT id FROM roles WHERE name = 'Registrator'), 'Sinov', 'Kassir'),
  ('a0000000-0000-4000-8000-000000000003', 'vrach', 'hash-3', 'DOCTOR', NULL, 'Sinov', 'Shifokor');
INSERT INTO user_permissions (user_id, permission, granted_by_id) VALUES
  ('a0000000-0000-4000-8000-000000000003', 'REPORTS_DAILY', 'a0000000-0000-4000-8000-000000000001');
INSERT INTO user_permissions (user_id, permission, can_grant) VALUES ('a0000000-0000-4000-8000-000000000002', 'PAYMENT_BACKDATE', true);
INSERT INTO role_permissions (role_id, permission) SELECT id, 'PAYMENT_BACKDATE' FROM roles WHERE name = 'Registrator';
INSERT INTO doctors (id, user_id, specialty, room_number) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'Terapevt', '12');
INSERT INTO patients (id, first_name, last_name, middle_name, phone, birth_date, created_at)
  SELECT ('c0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'Bemor' || n, CASE WHEN n % 2 = 0 THEN 'Синов' ELSE 'O''tkir\sinov' END,
    CASE WHEN n % 3 = 0 THEN NULL ELSE '' END, '+99890' || lpad(n::text, 7, '0'), date '1980-01-01' + n, timestamptz '2026-01-01 09:00+05' + n * interval '7 hours'
  FROM generate_series(1, 500) n;
INSERT INTO contracts (id, contract_number, organization, start_date, end_date, file_name, file_mime, file_size, file_data) VALUES
  ('e0000000-0000-4000-8000-000000000001', 'SH-1', 'Sinov MChJ', '2026-01-01', '2026-12-31', 'a.pdf', 'application/pdf', 4, '\x25504446');
INSERT INTO contract_clients (contract_id, patient_id) VALUES ('e0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001');
INSERT INTO guarantee_letters (title, kind, file_name, file_mime, file_size, file_data) VALUES ('Xat', 'LETTER', 'x.pdf', 'application/pdf', 3, '\x000aff');
INSERT INTO payments (id, receipt_number, patient_id, total_amount, paid_amount, remaining_amount, refunded_amount, method, status, contract_id, created_by_id, created_at)
  SELECT ('f0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'R-' || lpad(n::text, 6, '0'), ('c0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
    45000.50, 45000.50, 0, CASE WHEN n % 50 = 0 THEN 45000.50 ELSE 0 END, (ARRAY['CASH', 'CARD', 'TRANSFER', 'CONTRACT'])[n % 4 + 1]::payment_method,
    CASE WHEN n % 50 = 0 THEN 'REFUNDED' ELSE 'PAID' END::payment_status,
    CASE WHEN n % 4 = 3 THEN 'e0000000-0000-4000-8000-000000000001'::uuid END, 'a0000000-0000-4000-8000-000000000002', timestamptz '2026-01-01 09:00+05' + n * interval '7 hours'
  FROM generate_series(1, 500) n;
UPDATE payments SET deleted_at = created_at + interval '1 hour', deleted_by_id = 'a0000000-0000-4000-8000-000000000001', delete_reason = 'sinov' WHERE receipt_number = 'R-000007';
INSERT INTO payment_items (payment_id, service_id, service_name, service_code, department_id, doctor_id, price, amount, unit, measure)
  SELECT id, '50000000-0000-4000-8000-000000000002', 'Qon tahlili', 'LAB-001', 'd0000000-0000-4000-8000-000000000002', NULL, 45000.50, 45000.50, 'DONA', 1.5 FROM payments;
INSERT INTO payment_transactions (payment_id, type, method, amount, created_at) SELECT id, 'PAYMENT', method, paid_amount, created_at FROM payments;
INSERT INTO payment_transactions (payment_id, type, method, amount, created_at)
  SELECT id, 'REFUND', method, refunded_amount, created_at + interval '1 day' FROM payments WHERE refunded_amount > 0;
INSERT INTO queue_tickets (id, ticket_number, prefix, sequence, queue_date, status, patient_id, doctor_id, department_id, payment_id)
  SELECT ('90000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'T' || n, 'T', n, date '2026-01-01' + n % 200, 'COMPLETED', ('c0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
    'b0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', ('f0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
  FROM generate_series(1, 500) n;
INSERT INTO visits (queue_ticket_id, patient_id, doctor_id, status, started_at, diagnosis) SELECT id, patient_id, doctor_id, 'COMPLETED', now(), E'Tashxis\nikki qator' FROM queue_tickets;
INSERT INTO patient_contracts (contract_number, patient_id, diagnosis, total_amount, verification_token) VALUES ('IS-2026/0001', 'c0000000-0000-4000-8000-000000000002', 'sinov', 1200000, 'token-1');
INSERT INTO patient_contract_counters (year, last_number) VALUES (2026, 1);
INSERT INTO day_closures (id, date, total, payments_count, by_method, closed_by_id, closed_at, snapshot_payment_ids) VALUES
  ('70000000-0000-4000-8000-000000000001', '2026-01-02', 45000.50, 1, '{"CASH": 45000.5}', 'a0000000-0000-4000-8000-000000000001', now(), ARRAY['f0000000-0000-4000-8000-000000000004'::uuid]);
INSERT INTO day_closure_items (closure_id, payment_id, label, method, amount) VALUES
  ('70000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000004', 'Qon tahlili', 'CASH', 45000.50);
INSERT INTO kiosk_requests (first_name, last_name, phone) VALUES ('Sinov', 'Kiosk', '+998901112233');
INSERT INTO system_settings (key, value) VALUES ('timezone', '"Asia/Tashkent"'), ('oldOnlySetting', 'true'), ('websiteContent', '{}');
INSERT INTO audit_logs (action, module, entity, new_value) VALUES ('PAYMENT', 'payments', 'Payment', '{"a": [1, null]}');
INSERT INTO website_articles (slug, locale, title, content) VALUES ('sinov', 'uz', 'Sinov', 'matn');
