// Concurrency test: many people using the server at the same moment. Run it against a TEST copy of your server.
//   node tools/concurrency_test.js http://localhost:3000 admin@company.com AdminPassword
// It creates a few "loadtest" employees (and deactivates them at the end). Needs Node 18+.
require('dotenv').config();
const [BASE, EMAIL, PASS, EMP_PASS_ARG] = process.argv.slice(2);
const DEFAULT_EMP_PASS = (EMP_PASS_ARG || process.env.DEFAULT_EMPLOYEE_PASSWORD || '').trim();
if (!BASE || !EMAIL || !PASS || !DEFAULT_EMP_PASS) { console.log('Usage: node tools/concurrency_test.js <server url> <admin email> <admin password> [default employee password]'); process.exit(1); }
const stamp = Date.now(); let failures = 0;
const call = async (path, tok, method = 'GET', body) => {
  const r = await fetch(BASE + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await r.json(); } catch (e) {} return { code: r.status, body: j };
};
const check = (name, ok, extra = '') => { console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (extra ? '  (' + extra + ')' : '')); if (!ok) failures++; };
const pad = n => String(n).padStart(2, '0');
function weekdays(year, month0, count) { const out = []; for (let d = 1; out.length < count && d <= 28; d++) { const w = new Date(Date.UTC(year, month0, d)).getUTCDay(); if (w > 0 && w < 6) out.push(`${year}-${pad(month0 + 1)}-${pad(d)}`); } return out; }

(async () => {
  const admin = await call('/auth/login', null, 'POST', { email: EMAIL, password: PASS });
  if (!admin.body.token) { console.log('Admin login failed:', admin.body.error); process.exit(1); }
  const A = admin.body.token;

  // 1) 8 employees created at the same moment: nobody should fail, every employee code must be different
  const made = await Promise.all([...Array(8)].map((_, i) => call('/employees', A, 'POST', { name: 'LoadTest ' + (i + 1), email: `loadtest${i + 1}-${stamp}@example.com`, role: 'employee' })));
  const codes = made.filter(r => r.code === 200).map(r => r.body.emp_code);
  check('8 employees created together, none failed', made.every(r => r.code === 200), made.map(r => r.code).join(','));
  check('all employee codes are different', new Set(codes).size === codes.length, codes.join(' '));
  if (!codes.length) process.exit(1);

  // 2) leave: many requests at once must not go beyond the balance
  const emp = await call('/auth/login', null, 'POST', { email: `loadtest1-${stamp}@example.com`, password: DEFAULT_EMP_PASS }); const E = emp.body.token;
  const pol = (await call('/policy', E)).body, now = new Date(), nm = (now.getUTCMonth() + 1) % 12, ny = now.getUTCFullYear() + (now.getUTCMonth() === 11 ? 1 : 0);
  const type = pol.my_balances.find(b => b.paid);
  if (type) {
    const days = weekdays(ny, nm, 12);
    const res = await Promise.all(days.map(d => call('/leaves', E, 'POST', { from_date: d, to_date: d, leave_type_id: type.id, reason: 'load test' })));
    const ok = res.filter(r => r.code === 200);
    const limit = type.carry_forward ? Math.floor(type.available) : Math.floor(type.days_per_month);
    check(`12 leave requests at once for "${type.name}": accepted ${ok.length}, allowed ${limit}`, ok.length <= limit && res.every(r => r.code === 200 || r.code === 400), res.map(r => r.code).join(','));
    // 3) the same leave approved and rejected at the same moment: only one can win
    if (ok.length) {
      const id = ok[0].body.id, both = await Promise.all([call('/leaves/' + id, A, 'PUT', { status: 'approved' }), call('/leaves/' + id, A, 'PUT', { status: 'rejected' })]);
      check('approve + reject at the same time: exactly one wins', both.filter(r => r.code === 200).length === 1 && both.filter(r => r.code === 409).length === 1, both.map(r => r.code).join(','));
    }
  } else console.log('SKIP  leave test (no paid leave type found)');

  // 4) WFH: more requests than the monthly limit
  const limit = pol.wfh.limit, wd = weekdays(ny, nm, limit + 4);
  const w = await Promise.all(wd.map(d => call('/wfh', E, 'POST', { wfh_date: d, reason: 'load test' })));
  check(`${wd.length} WFH requests at once with a monthly limit of ${limit}: accepted ${w.filter(r => r.code === 200).length}`, w.filter(r => r.code === 200).length <= limit, w.map(r => r.code).join(','));

  // 5) two people edit the same employee: the second save (from an old screen) must be refused
  const list = (await call('/employees', A)).body, mine = list.find(x => x.email === `loadtest2-${stamp}@example.com`);
  const first = await call('/employees/' + mine.id, A, 'PUT', { department: 'Team A', _v: mine.updated_at });
  const second = await call('/employees/' + mine.id, A, 'PUT', { department: 'Team B', _v: mine.updated_at });
  check('second save with an old version is refused (409)', first.code === 200 && second.code === 409, `${first.code}, ${second.code}`);

  // cleanup: deactivate the test employees
  const fresh = (await call('/employees', A)).body.filter(x => /^loadtest\d+-/.test(x.email));
  await Promise.all(fresh.map(x => call('/employees/' + x.id, A, 'PUT', { active: false })));
  console.log(`\nDone. ${failures ? failures + ' check(s) FAILED' : 'All checks passed'}. ${fresh.length} test employees were deactivated (emails start with loadtest).`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.log('Test crashed:', e.message); process.exit(1); });
