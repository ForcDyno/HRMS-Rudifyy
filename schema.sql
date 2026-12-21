CREATE TABLE offices (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL,
  radius_m INT NOT NULL DEFAULT 50
);
CREATE TABLE employees (
  id SERIAL PRIMARY KEY, emp_code TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL, phone TEXT, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'employee' CHECK (role IN ('admin','hr','manager','employee')),
  office_id INT REFERENCES offices(id), department TEXT, designation TEXT,
  shift_start TIME DEFAULT '09:30', is_field_staff BOOLEAN DEFAULT FALSE,
  basic_salary NUMERIC(12,2) DEFAULT 0, active BOOLEAN DEFAULT TRUE,
  is_owner BOOLEAN NOT NULL DEFAULT FALSE, -- main admin of the company
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE attendance (
  id SERIAL PRIMARY KEY, employee_id INT NOT NULL REFERENCES employees(id),
  work_date DATE NOT NULL DEFAULT CURRENT_DATE,
  check_in_at TIMESTAMPTZ, check_in_lat DOUBLE PRECISION, check_in_lng DOUBLE PRECISION,
  check_in_selfie TEXT, check_in_distance_m INT,
  check_out_at TIMESTAMPTZ, check_out_lat DOUBLE PRECISION, check_out_lng DOUBLE PRECISION,
  check_out_selfie TEXT, status TEXT DEFAULT 'present',
  marked_by INT REFERENCES employees(id), manual_note TEXT,
  UNIQUE (employee_id, work_date)
);
CREATE TABLE leaves (
  id SERIAL PRIMARY KEY, employee_id INT NOT NULL REFERENCES employees(id),
  from_date DATE NOT NULL, to_date DATE NOT NULL, reason TEXT,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected'))
);
CREATE TABLE location_pings (
  id BIGSERIAL PRIMARY KEY, employee_id INT NOT NULL REFERENCES employees(id),
  lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL,
  recorded_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX ON location_pings (employee_id, recorded_at DESC);
-- Phase 3 (payroll): salary_components, payroll_runs, payslips
-- Placeholder location: set the real one from Admin panel > Office
INSERT INTO offices (name, lat, lng, radius_m) VALUES ('Head Office', 28.5355, 77.3910, 50);
CREATE TABLE IF NOT EXISTS salary_structure (
  employee_id INT PRIMARY KEY REFERENCES employees(id),
  basic NUMERIC(12,2) NOT NULL DEFAULT 0, hra NUMERIC(12,2) DEFAULT 0, allowances NUMERIC(12,2) DEFAULT 0,
  pf_applicable BOOLEAN DEFAULT TRUE, esi_applicable BOOLEAN DEFAULT FALSE,
  professional_tax NUMERIC(12,2) DEFAULT 0, tds NUMERIC(12,2) DEFAULT 0
);
CREATE TABLE IF NOT EXISTS payslips (
  id SERIAL PRIMARY KEY, employee_id INT NOT NULL REFERENCES employees(id), month TEXT NOT NULL,
  month_days INT, paid_days NUMERIC(5,1), basic NUMERIC(12,2), hra NUMERIC(12,2), allowances NUMERIC(12,2),
  gross NUMERIC(12,2), pf NUMERIC(12,2), esi NUMERIC(12,2), professional_tax NUMERIC(12,2), tds NUMERIC(12,2),
  net NUMERIC(12,2), generated_at TIMESTAMPTZ DEFAULT now(), UNIQUE (employee_id, month)
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS holidays (
  id SERIAL PRIMARY KEY, holiday_date DATE NOT NULL UNIQUE, name TEXT NOT NULL
);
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
INSERT INTO settings(key,value) VALUES ('max_admins','2'),('max_hrs','5') ON CONFLICT (key) DO NOTHING; -- admin / HR accounts this company may have (set by the software provider)
