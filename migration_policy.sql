CREATE TABLE IF NOT EXISTS leave_types (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, paid BOOLEAN NOT NULL DEFAULT TRUE,
  days_per_month NUMERIC(4,1) NOT NULL DEFAULT 0, carry_forward BOOLEAN NOT NULL DEFAULT FALSE, active BOOLEAN NOT NULL DEFAULT TRUE
);
ALTER TABLE leaves ADD COLUMN IF NOT EXISTS leave_type_id INT REFERENCES leave_types(id);
CREATE TABLE IF NOT EXISTS wfh_requests (
  id SERIAL PRIMARY KEY, employee_id INT NOT NULL REFERENCES employees(id), wfh_date DATE NOT NULL, reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')), UNIQUE (employee_id, wfh_date)
);
INSERT INTO leave_types(name,paid,days_per_month,carry_forward) VALUES
  ('Casual Leave',true,1,true), ('Sick Leave',true,1,false), ('Leave Without Pay',false,0,false) ON CONFLICT (name) DO NOTHING;
INSERT INTO settings(key,value) VALUES ('wfh_monthly_limit','2') ON CONFLICT (key) DO NOTHING;
