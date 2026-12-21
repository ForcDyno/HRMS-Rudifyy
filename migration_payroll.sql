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
