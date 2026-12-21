// Demo data for presentations. Run: node seed_demo.js     Remove it all later: node seed_demo.js --remove
require('dotenv').config();
const { Pool } = require('pg'), bcrypt = require('bcryptjs'), fs = require('fs'), path = require('path');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const q = (t, p) => pool.query(t, p).then(r => r.rows);

const PEOPLE = [ // code, name, role, dept, designation, field?, basic
  ['DEMO01', 'Priya Sharma', 'hr', 'HR', 'HR Manager', false, 45000],
  ['DEMO02', 'Rahul Verma', 'manager', 'Sales', 'Sales Manager', false, 55000],
  ['DEMO03', 'Amit Singh', 'employee', 'Engineering', 'Software Engineer', false, 40000],
  ['DEMO04', 'Neha Gupta', 'employee', 'Finance', 'Accountant', false, 32000],
  ['DEMO05', 'Karan Mehta', 'employee', 'Sales', 'Field Sales Executive', true, 25000],
  ['DEMO06', 'Sana Khan', 'employee', 'Sales', 'Field Sales Executive', true, 26000],
];
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

async function remove() {
  const ids = "(SELECT id FROM employees WHERE emp_code LIKE 'DEMO%')";
  for (const t of ['payslips', 'location_pings', 'attendance', 'leaves', 'salary_structure'])
    await q(`DELETE FROM ${t} WHERE employee_id IN ${ids}`);
  await q("DELETE FROM employees WHERE emp_code LIKE 'DEMO%'");
  console.log('Demo data removed.');
}

async function seed() {
  await remove();
  const [office] = await q('SELECT * FROM offices ORDER BY id LIMIT 1');
  const hash = await bcrypt.hash('Demo@123', 10);
  fs.mkdirSync('uploads/demo', { recursive: true });
  fs.writeFileSync('uploads/demo/placeholder.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="#dfe6ef"/><circle cx="120" cy="95" r="45" fill="#8a9bb3"/><rect x="50" y="150" width="140" height="70" rx="35" fill="#8a9bb3"/><text x="120" y="232" font-size="14" text-anchor="middle" fill="#456">Demo selfie</text></svg>');
  const today = new Date();
  for (const [code, name, role, dept, desig, field, basic] of PEOPLE) {
    const [e] = await q(`INSERT INTO employees(emp_code,name,email,phone,password_hash,role,office_id,department,designation,is_field_staff,basic_salary)
      VALUES($1,$2,$3,'9999900000',$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [code, name, code.toLowerCase() + '@demo.com', hash, role, office.id, dept, desig, field, basic]);
    await q('INSERT INTO salary_structure(employee_id,basic,hra,allowances,pf_applicable,professional_tax,tds) VALUES($1,$2,$3,$4,true,200,$5)',
      [e.id, basic, Math.round(basic * 0.4), Math.round(basic * 0.1), basic > 40000 ? 1500 : 0]);
    for (let i = 0; i < 40; i++) { // last 40 days, skip Sundays, ~90% present
      const d = new Date(today); d.setDate(d.getDate() - i);
      if (d.getDay() === 0 || (i > 0 && Math.random() < 0.1)) continue;
      const day = ymd(d), tin = `${day} 09:${pad(rnd(10, 50))}:00+05:30`, tout = i === 0 ? null : `${day} 18:${pad(rnd(0, 40))}:00+05:30`;
      await q(`INSERT INTO attendance(employee_id,work_date,check_in_at,check_in_lat,check_in_lng,check_in_selfie,check_in_distance_m,check_out_at,check_out_selfie)
        VALUES($1,$2,$3,$4,$5,'demo/placeholder.svg',$6,$7,$8) ON CONFLICT DO NOTHING`,
        [e.id, day, tin, office.lat, office.lng, rnd(4, 35), tout, tout ? 'demo/placeholder.svg' : null]);
    }
    if (field) { // today's route: 40 points over the last 3 hours, ending now
      const dir = code === 'DEMO05' ? 1 : -1;
      for (let i = 0; i < 40; i++) {
        const t = new Date(Date.now() - (39 - i) * 270000);
        await q('INSERT INTO location_pings(employee_id,lat,lng,recorded_at) VALUES($1,$2,$3,$4)',
          [e.id, office.lat + dir * (0.0009 * i) + Math.sin(i / 4) * 0.002, office.lng + 0.0011 * i + Math.cos(i / 5) * 0.002, t]);
      }
    }
    if (code === 'DEMO03') {
      const f = new Date(today); f.setDate(f.getDate() + 5); const t = new Date(f); t.setDate(t.getDate() + 1);
      await q("INSERT INTO leaves(employee_id,from_date,to_date,reason,status) VALUES($1,$2,$3,'Family function','pending')", [e.id, ymd(f), ymd(t)]);
    }
    if (code === 'DEMO04') {
      const f = new Date(today); f.setDate(f.getDate() - 12);
      await q("INSERT INTO leaves(employee_id,from_date,to_date,reason,status) VALUES($1,$2,$2,'Medical','approved')", [e.id, ymd(f)]);
    }
  }
  console.log('Demo data added. Demo logins: demo01@demo.com ... demo06@demo.com, password Demo@123');
}
(process.argv.includes('--remove') ? remove() : seed()).catch(e => console.error(e)).finally(() => pool.end());
