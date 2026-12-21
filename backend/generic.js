// Generic module engine: tables, CRUD, permissions, dashboard stats, bank report. Definitions live in modules.js.
const defs = require('./modules');
const SQLT = { text: 'TEXT', textarea: 'TEXT', number: 'NUMERIC', file: 'TEXT', date: 'DATE', datetime: 'TIMESTAMPTZ', time: 'TIME', bool: 'BOOLEAN', select: 'TEXT', ref: 'INT' };
const REFS = { employees: { table: 'employees', label: 'name' }, jobs: { table: 'm_jobs', label: 'title' }, shifts: { table: 'm_shifts', label: 'name' } };
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const getDef = n => (Object.prototype.hasOwnProperty.call(defs, n) ? defs[n] : null);

module.exports = ({ app, q, tx, wrap, auth, bcrypt, defaultEmpPassword, upload, saveDoc, signedUrl }) => {
  const cal = require('./calendar')(q);
  const isMgr = (d, u) => (d.manage || ['admin', 'hr']).includes(u.role);
  const canCreate = (d, u) => isMgr(d, u) || d.create === 'all';
  // multipart (file) or JSON bodies; multer ignores JSON requests
  const docs = (req, res, next) => upload.any()(req, res, err => (err ? res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is too large (maximum 5 MB)' : err.message }) : next()));
  const fileOf = (req, k) => (req.files || []).find(x => x.fieldname === k);
  const checkDoc = file => { if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.mimetype || '')) throw bad('Only photos (JPG, PNG, WebP) or PDF files are allowed as documents'); };
  // rows a non-manager may see: their own, plus (for modules with team:true) their reporting team's
  const ownSql = (d, alias = 'm') => `(${d.ownerField ? `${alias}.${d.ownerField}=$1 OR ` : ''}${alias}.created_by=$1${d.team && d.ownerField ? ` OR ${alias}.${d.ownerField} IN (SELECT id FROM employees WHERE reporting_manager_id=$1 AND active)` : ''})`;

  function coerce(f, v) {
    if (f.t === 'bool') return v === true || v === 'true' || v === 1 || v === '1';
    if (v === null || v === undefined || v === '') return null;
    switch (f.t) {
      case 'number': { const n = Number(v); if (isNaN(n)) throw bad(`${f.l} must be a number`); return n; }
      case 'date': if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad(`${f.l} must be a date (YYYY-MM-DD)`); return v;
      case 'time': if (!/^\d{2}:\d{2}/.test(v)) throw bad(`${f.l} must be a time (HH:MM)`); return v;
      case 'datetime': { const dt = new Date(v); if (isNaN(dt)) throw bad(`${f.l} is not a valid date and time`); return dt.toISOString(); }
      case 'select': if (!f.options.includes(String(v))) throw bad(`${f.l}: invalid choice`); return String(v);
      case 'ref': { const n = parseInt(v, 10); if (isNaN(n)) throw bad(`${f.l}: invalid selection`); return n; }
      default: return String(v).slice(0, 5000);
    }
  }
  const colSql = f => {
    let c = `${f.k} ${SQLT[f.t]}`;
    if (f.t === 'bool') c += ' DEFAULT FALSE';
    else if (f.default !== undefined) c += ` DEFAULT '${String(f.default).replace(/'/g, "''")}'`;
    return c;
  };

  async function ensureSchema() {
    await q(`ALTER TABLE employees ADD COLUMN IF NOT EXISTS reporting_manager_id INT, ADD COLUMN IF NOT EXISTS emergency_name TEXT,
      ADD COLUMN IF NOT EXISTS emergency_phone TEXT, ADD COLUMN IF NOT EXISTS join_date DATE, ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now(), ADD COLUMN IF NOT EXISTS bank_name TEXT, ADD COLUMN IF NOT EXISTS bank_account TEXT, ADD COLUMN IF NOT EXISTS ifsc TEXT, ADD COLUMN IF NOT EXISTS shift_id INT, ADD COLUMN IF NOT EXISTS photo_key TEXT`);
    // Main admin (owner): the first admin of the company. Only the main admin can give or take admin access.
    await q('ALTER TABLE employees ADD COLUMN IF NOT EXISTS is_owner BOOLEAN NOT NULL DEFAULT FALSE');
    await q("UPDATE employees SET is_owner=true WHERE id=(SELECT min(id) FROM employees WHERE role='admin') AND NOT EXISTS (SELECT 1 FROM employees WHERE is_owner)");
    await q("INSERT INTO settings(key,value) VALUES('max_admins','2'),('max_hrs','5') ON CONFLICT (key) DO NOTHING");
    try { await q('ALTER TABLE payslips ADD COLUMN IF NOT EXISTS bonus NUMERIC(12,2) DEFAULT 0, ADD COLUMN IF NOT EXISTS other_deductions NUMERIC(12,2) DEFAULT 0'); } catch (e) { console.error('payslips alter skipped:', e.message); }
    try {
      await q('ALTER TABLE attendance ALTER COLUMN check_in_selfie DROP NOT NULL');
      await q('ALTER TABLE attendance ADD COLUMN IF NOT EXISTS marked_by INT, ADD COLUMN IF NOT EXISTS manual_note TEXT');
    } catch (e) { console.error('attendance alter skipped:', e.message); }
    for (const [name, d] of Object.entries(defs))
      await q(`CREATE TABLE IF NOT EXISTS m_${name} (id SERIAL PRIMARY KEY, created_by INT, created_at TIMESTAMPTZ DEFAULT now()${d.fields.map(f => ', ' + colSql(f)).join('')})`);
    for (const name of Object.keys(defs)) await q(`ALTER TABLE m_${name} ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now()`);
    // fields added after a table was first created (e.g. the expense document and manager remarks)
    for (const [name, d] of Object.entries(defs))
      for (const f of d.fields) { try { await q(`ALTER TABLE m_${name} ADD COLUMN IF NOT EXISTS ${colSql(f)}`); } catch (e) { console.error(`m_${name}.${f.k}:`, e.message); } }
    try {
      await q('ALTER TABLE m_expenses ADD COLUMN IF NOT EXISTS manager_by INT, ADD COLUMN IF NOT EXISTS manager_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS hr_by INT, ADD COLUMN IF NOT EXISTS hr_at TIMESTAMPTZ');
      await q("ALTER TABLE m_expenses ALTER COLUMN status SET DEFAULT 'Pending manager'");
      await q("UPDATE m_expenses SET status='Pending HR' WHERE status='Pending'"); // claims made before the manager step existed go straight to HR
    } catch (e) { console.error('expenses migration:', e.message); }
    if (!(await q('SELECT 1 FROM m_shifts LIMIT 1')).length)
      await q("INSERT INTO m_shifts(name,shift_type,start_time,end_time) VALUES('General Shift','Day','09:30','18:30')");
  }
  async function nextEmpCode(rq = q) {
    const [r] = await rq("SELECT COALESCE(MAX(substring(emp_code from 4)::int),0)+1 AS n FROM employees WHERE emp_code ~ '^EMP[0-9]+$'");
    return 'EMP' + String(r.n).padStart(4, '0');
  }

  function listSql(d, name) {
    const refs = d.fields.filter(f => f.t === 'ref');
    const fmt = d.fields.filter(f => f.t === 'date' || f.t === 'time').map(f => (f.t === 'date' ? `to_char(m.${f.k},'YYYY-MM-DD') AS ${f.k}` : `to_char(m.${f.k},'HH24:MI') AS ${f.k}`));
    const labels = refs.map(f => `r_${f.k}.${REFS[f.ref].label} AS ${f.k}_label`);
    const joins = refs.map(f => `LEFT JOIN ${REFS[f.ref].table} r_${f.k} ON r_${f.k}.id=m.${f.k}`).join(' ');
    return `SELECT m.*, cb.name AS created_by_name${fmt.length ? ',' + fmt.join(',') : ''}${labels.length ? ',' + labels.join(',') : ''} FROM m_${name} m LEFT JOIN employees cb ON cb.id=m.created_by ${joins}`;
  }
  const ownsRow = (d, u, row) => (d.ownerField && row[d.ownerField] === u.id) || row.created_by === u.id;
  const publicField = f => ({ k: f.k, l: f.l, t: f.t, options: f.options, ref: f.ref, req: !!f.req, manageOnly: !!f.manageOnly, system: !!f.system, ownerSet: !!f.ownerSet, default: f.default });

  app.get('/api/m', auth(), (req, res) => res.json(Object.entries(defs)
    .filter(([, d]) => isMgr(d, req.user) || d.view !== 'manage')
    .map(([name, d]) => ({ name, title: d.title, canCreate: canCreate(d, req.user), canManage: isMgr(d, req.user) }))));

  app.get('/api/m/:name/meta', auth(), (req, res) => {
    const d = getDef(req.params.name); if (!d) return res.status(404).json({ error: 'Unknown module' });
    if (d.view === 'manage' && !isMgr(d, req.user)) return res.status(403).json({ error: 'Not allowed' });
    res.json({ name: req.params.name, title: d.title, fields: d.fields.map(publicField), canCreate: canCreate(d, req.user), canManage: isMgr(d, req.user),
      ownerEdit: d.ownerEdit || [], flow: d.flow || null, actions: isMgr(d, req.user) ? d.actions || [] : [] });
  });
  app.get('/api/m/:name/refs', auth(), wrap(async (req, res) => {
    const d = getDef(req.params.name); if (!d) return res.status(404).json({ error: 'Unknown module' });
    if (!isMgr(d, req.user)) return res.json({});
    const out = {};
    for (const f of d.fields.filter(x => x.t === 'ref'))
      out[f.ref] = out[f.ref] || await q(`SELECT id, ${REFS[f.ref].label} AS name FROM ${REFS[f.ref].table} ${f.ref === 'employees' ? 'WHERE active' : ''} ORDER BY 2`);
    res.json(out);
  }));
  async function expenseActionsFor(rows, user, rq = q) {
    const ids = [...new Set(rows.map(r => r.employee_id))];
    const rm = Object.fromEntries((await rq('SELECT e.id, e.reporting_manager_id AS mid, COALESCE(m.active,false) AS mactive FROM employees e LEFT JOIN employees m ON m.id=e.reporting_manager_id WHERE e.id=ANY($1)', [ids])).map(r => [r.id, r]));
    const hr = ['admin', 'hr'].includes(user.role);
    for (const r of rows) {
      const own = r.employee_id === user.id, m = rm[r.employee_id] || {}, a = [];
      if (r.status === 'Pending manager') {
        if (m.mid === user.id && !own) a.push('approve', 'reject');
        else if (hr && (!m.mid || !m.mactive) && (!own || user.is_owner)) a.push('approve', 'reject'); // no active manager: HR steps in
        else if (hr) a.push('reject');
      } else if (r.status === 'Pending HR' && hr) { if (!own || user.is_owner) a.push('approve'); a.push('reject'); }
      else if (r.status === 'Approved' && hr) a.push('pay');
      r._actions = a;
    }
  }
  app.get('/api/m/:name', auth(), wrap(async (req, res) => {
    const d = getDef(req.params.name); if (!d) return res.status(404).json({ error: 'Unknown module' });
    const params = []; let where = '';
    if (!isMgr(d, req.user)) {
      if (d.view === 'manage') return res.status(403).json({ error: 'Not allowed' });
      if (d.view === 'own') { params.push(req.user.id); where = `WHERE ${ownSql(d)}`; }
    }
    const rows = await q(`${listSql(d, req.params.name)} ${where} ORDER BY ${d.order || 'm.id DESC'} LIMIT 500`, params);
    for (const f of d.fields.filter(x => x.t === 'file')) for (const r of rows) if (r[f.k]) r[f.k + '_url'] = await signedUrl(r[f.k]);
    if (d.flow === 'expense') await expenseActionsFor(rows, req.user);
    res.json(rows);
  }));

  async function afterSave(name, row, vals, rq = q) {
    if (name === 'resignations' && vals.status === 'Accepted') await rq("UPDATE employees SET status='resigned' WHERE id=$1", [row.employee_id]);
  }
  app.post('/api/m/:name', auth(), docs, wrap(async (req, res) => {
    const name = req.params.name, d = getDef(name); if (!d) return res.status(404).json({ error: 'Unknown module' });
    if (!canCreate(d, req.user)) return res.status(403).json({ error: 'You cannot add records here' });
    const mgr = isMgr(d, req.user), cols = ['created_by'], vals = [req.user.id];
    for (const f of d.fields) {
      if (f.t === 'file') {
        const file = fileOf(req, f.k);
        if (!file) { if (f.req) throw bad(`${f.l} is required. Please attach a photo or PDF.`); cols.push(f.k); vals.push(null); continue; }
        checkDoc(file); cols.push(f.k); vals.push(await saveDoc(file, `docs/${name}`)); continue;
      }
      let v = req.body[f.k];
      if (f.system) v = f.default;
      else if (f.ownerSet && (!mgr || v === undefined || v === '')) v = req.user.id;
      else if (!mgr && f.manageOnly) v = f.default;
      else if (v === undefined || v === '') v = f.default;
      v = coerce(f, v);
      if (f.req && (v === null || v === undefined)) throw bad(`${f.l} is required`);
      cols.push(f.k); vals.push(v);
    }
    if (d.flow === 'expense') { // goes to the reporting manager first; straight to HR when there is no active manager
      const [m] = await q('SELECT m.id FROM employees e JOIN employees m ON m.id=e.reporting_manager_id AND m.active WHERE e.id=$1 AND m.id<>e.id', [vals[cols.indexOf('employee_id')]]);
      vals[cols.indexOf('status')] = m ? 'Pending manager' : 'Pending HR';
    }
    const r = await q(`INSERT INTO m_${name}(${cols.join(',')}) VALUES(${cols.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`, vals);
    await afterSave(name, r[0], r[0]);
    res.json({ id: r[0].id });
  }));
  app.put('/api/m/:name/:id', auth(), docs, wrap(async (req, res) => {
    const name = req.params.name, d = getDef(name); if (!d) return res.status(404).json({ error: 'Unknown module' });
    const out = await tx(async tq => {
      const [row] = await tq(`SELECT * FROM m_${name} WHERE id=$1 FOR UPDATE`, [req.params.id]);
      if (!row) throw bad('Record not found', 404);
      const mgr = isMgr(d, req.user);
      if (!mgr && !(ownsRow(d, req.user, row) && (d.ownerEdit || []).length)) throw bad('Not allowed', 403);
      if (req.body._v && row.updated_at && new Date(req.body._v).getTime() !== new Date(row.updated_at).getTime())
        throw bad('Someone else changed this record while you were editing. Reload the page and try again.', 409);
      const allowed = d.fields.filter(f => !f.system && (mgr || (d.ownerEdit || []).includes(f.k))), sets = [], vals = [], changed = {};
      for (const f of allowed) {
        if (f.t === 'file') { const file = fileOf(req, f.k); if (!file) continue; checkDoc(file); vals.push(await saveDoc(file, `docs/${name}`)); sets.push(`${f.k}=$${vals.length}`); continue; }
        if (req.body[f.k] === undefined) continue;
        const v = coerce(f, req.body[f.k]);
        if (f.req && v === null) throw bad(`${f.l} is required`);
        vals.push(v); sets.push(`${f.k}=$${vals.length}`); changed[f.k] = v;
      }
      if (!sets.length) throw bad('Nothing to update');
      vals.push(req.params.id);
      const [u] = await tq(`UPDATE m_${name} SET ${sets.join(',')},updated_at=now() WHERE id=$${vals.length} RETURNING updated_at`, vals);
      await afterSave(name, row, changed, tq);
      return u.updated_at;
    });
    res.json({ ok: true, _v: out });
  }));
  app.delete('/api/m/:name/:id', auth(), wrap(async (req, res) => {
    const d = getDef(req.params.name); if (!d) return res.status(404).json({ error: 'Unknown module' });
    if (!isMgr(d, req.user)) return res.status(403).json({ error: 'Not allowed' });
    await q(`DELETE FROM m_${req.params.name} WHERE id=$1`, [req.params.id]);
    res.json({ ok: true });
  }));

  // Expense approval steps: manager approves -> HR approves -> HR marks paid. Anyone can reject at their step (with a reason).
  app.post('/api/m/expenses/:id/:action', auth(), wrap(async (req, res) => {
    const act = req.params.action, remarks = String(req.body.remarks || '').trim().slice(0, 300);
    if (!['approve', 'reject', 'pay'].includes(act)) throw bad(`Invalid action ${act}`, 400);
    if (act === 'reject' && !remarks) throw bad('Please write the reason for rejecting');
    const msg = await tx(async tq => {
      const [row] = await tq('SELECT * FROM m_expenses WHERE id=$1 FOR UPDATE', [req.params.id]);
      if (!row) throw bad('Expense not found', 404);
      const statusAllows = act === 'pay' ? row.status === 'Approved' : ['Pending manager', 'Pending HR'].includes(row.status);
      if (!statusAllows) throw bad(`This expense is already ${row.status}`, 409);
      await expenseActionsFor([row], req.user, tq);
      if (!row._actions.includes(act)) throw bad(`You cannot ${act} this expense right now`, 403);
      const mgrStep = row.status === 'Pending manager' && row.employee_id !== req.user.id && (await tq('SELECT 1 FROM employees WHERE id=$1 AND reporting_manager_id=$2', [row.employee_id, req.user.id])).length > 0;
      const who = mgrStep ? ['manager_remarks', 'manager_by', 'manager_at'] : ['remarks', 'hr_by', 'hr_at'];
      if (act === 'pay') await tq("UPDATE m_expenses SET status='Paid', updated_at=now() WHERE id=$1", [row.id]);
      else await tq(`UPDATE m_expenses SET status=$2, ${who[0]}=COALESCE($3,${who[0]}), ${who[1]}=$4, ${who[2]}=now(), updated_at=now() WHERE id=$1`,
        [row.id, act === 'reject' ? 'Rejected' : mgrStep ? 'Pending HR' : 'Approved', remarks || null, req.user.id]);
      return act === 'pay' ? 'Marked as paid' : act === 'reject' ? 'Expense rejected' : mgrStep ? 'Approved. It now goes to HR.' : 'Approved. HR can now mark it paid.';
    });
    res.json({ message: msg });
  }));

  // Candidate -> employee conversion (auto employee ID, configured initial password)
  app.post('/api/m/candidates/:id/convert', auth(['admin', 'hr']), wrap(async (req, res) => {
    const initialPassword = defaultEmpPassword(), hash = await bcrypt.hash(initialPassword, 10);
    const out = await tx(async tq => { // serialize conversion so employee codes do not collide and a candidate converts only once
      const [c] = await tq('SELECT c.*, j.title AS job_title, j.department AS job_dept FROM m_candidates c LEFT JOIN m_jobs j ON j.id=c.job_id WHERE c.id=$1 FOR UPDATE OF c', [req.params.id]);
      if (!c) throw bad('Candidate not found', 404);
      if (!c.email) throw bad('Add the candidate email first (it becomes the login)');
      if (c.stage === 'Joined') throw bad('Already converted', 409);
      const code = await nextEmpCode(tq);
      const [e] = await tq(`INSERT INTO employees(emp_code,name,email,phone,password_hash,role,office_id,department,designation,join_date)
        VALUES($1,$2,$3,$4,$5,'employee',1,$6,$7,CURRENT_DATE) RETURNING id,emp_code`, [code, c.name, c.email, c.phone, hash, c.job_dept, c.job_title]);
      await tq("UPDATE m_candidates SET stage='Joined', updated_at=now() WHERE id=$1", [c.id]);
      return { emp_code: e.emp_code, initial_password: initialPassword, message: `Employee created: ${e.emp_code}. Login ${c.email} / ${initialPassword}` };
    }, 'employees');
    res.json(out);
  }));


  // ---- Counts shown on the app's Home tiles and More cards: [SQL condition on m., label] ----
  const COUNTS = {
    announcements: ["m.created_at > now() - interval '7 days'", 'new this week'], expenses: ["m.status IN ('Pending manager','Pending HR')", 'pending'],
    helpdesk: ["m.status<>'Resolved'", 'open'], resignations: ["m.status='Pending'", 'pending'],
    checklists: ['m.done IS NOT TRUE', 'to do'],
    jobs: ["m.status='Open'", 'open'], candidates: ["m.stage NOT IN ('Joined','Rejected')", 'in pipeline'],
    shifts: ['TRUE', 'total'], departments: ['TRUE', 'total'], adjustments: ['TRUE', 'records'],
  };
  async function counts(user) {
    const out = {};
    for (const [name, d] of Object.entries(defs)) {
      const mgr = isMgr(d, user);
      if (!mgr && d.view === 'manage') continue;
      const [cond, label] = COUNTS[name] || ['TRUE', 'total'], params = []; let where = '';
      if (!mgr && d.view === 'own') { params.push(user.id); where = `${ownSql(d)} AND `; }
      try { out[name] = { n: +(await q(`SELECT count(*)::int c FROM m_${name} m WHERE ${where}(${cond})`, params))[0].c, label }; }
      catch (e) { out[name] = { n: 0, label }; }
    }
    return out;
  }

  // Who is in, working from home, on leave or not in yet today (opened from the dashboard cards)
  app.get('/api/today', auth(['admin', 'hr', 'manager']), wrap(async (req, res) => {
    const ctx = await cal.offCtx(), today = cal.todayStr(), off = cal.isOff(today, ctx);
    const rows = await q(`SELECT e.id, e.emp_code, e.name, e.department, e.designation, e.role, e.is_field_staff, a.check_in_at, a.check_out_at, a.status AS att_status,
      (SELECT COALESCE(t.name,'Leave') FROM leaves l LEFT JOIN leave_types t ON t.id=l.leave_type_id
        WHERE l.employee_id=e.id AND l.status='approved' AND CURRENT_DATE BETWEEN l.from_date AND l.to_date LIMIT 1) AS leave_type
      FROM employees e LEFT JOIN attendance a ON a.employee_id=e.id AND a.work_date=CURRENT_DATE AND a.check_in_at IS NOT NULL
      WHERE e.active ORDER BY e.name`);
    for (const r of rows) r.state = r.check_in_at ? (r.att_status === 'wfh' ? 'wfh' : r.att_status === 'field' ? 'field' : 'office') : (r.leave_type && !off ? 'leave' : 'not_in');
    res.json({ date: today, off_today: off, off_reason: off ? (ctx.holNames.get(today) || 'Weekly off') : null, rows });
  }));

  // Today's attendance. Everyone is counted once: present (office or WFH), on leave (only if not checked in), or not checked in yet.
  // Admin and HR are staff too, so they are part of the headcount (they mark attendance in the app like everyone else).
  app.get('/api/dashboard', auth(['admin', 'hr', 'manager']), wrap(async (req, res) => {
    const n = async sql => +(await q(sql))[0].c;
    const ctx = await cal.offCtx(), today = cal.todayStr(), offToday = cal.isOff(today, ctx);
    const here = "FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE e.active AND a.work_date=CURRENT_DATE AND a.check_in_at IS NOT NULL";
    const employees = await n('SELECT count(*) c FROM employees WHERE active');
    const present = await n(`SELECT count(*) c ${here}`);
    const wfh = await n(`SELECT count(*) c ${here} AND a.status='wfh'`);
    const field = await n(`SELECT count(*) c ${here} AND a.status='field'`);
    const onLeave = offToday ? 0 : await n(`SELECT count(DISTINCT l.employee_id) c FROM leaves l JOIN employees e ON e.id=l.employee_id
      WHERE e.active AND l.status='approved' AND CURRENT_DATE BETWEEN l.from_date AND l.to_date
      AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.employee_id=l.employee_id AND a.work_date=CURRENT_DATE AND a.check_in_at IS NOT NULL)`);
    res.json({
      employees, present, wfh_today: wfh, field_today: field, in_office: Math.max(0, present - wfh - field), on_leave: onLeave,
      not_checked_in: Math.max(0, employees - present - onLeave),
      percent: employees ? Math.round(present / employees * 100) : 0,
      off_today: offToday, off_reason: offToday ? (ctx.holNames.get(today) || 'Weekly off') : null,
      pending_leaves: await n("SELECT count(*) c FROM leaves WHERE status='pending'"),
      pending_wfh: await n("SELECT count(*) c FROM wfh_requests WHERE status='pending'"),
      pending_expenses: req.user.role === 'manager'
        ? await n(`SELECT count(*) c FROM m_expenses x JOIN employees e ON e.id=x.employee_id WHERE x.status='Pending manager' AND e.reporting_manager_id=${+req.user.id}`)
        : await n("SELECT count(*) c FROM m_expenses WHERE status='Pending HR'"),
      open_tickets: await n("SELECT count(*) c FROM m_helpdesk WHERE status<>'Resolved'"),
      pending_resignations: await n("SELECT count(*) c FROM m_resignations WHERE status='Pending'"),
      open_jobs: await n("SELECT count(*) c FROM m_jobs WHERE status='Open'"),
      active_candidates: await n("SELECT count(*) c FROM m_candidates WHERE stage NOT IN ('Joined','Rejected')"),
      departments: await q("SELECT COALESCE(NULLIF(department,''),'Unassigned') AS name, count(*)::int AS c FROM employees WHERE active GROUP BY 1 ORDER BY 2 DESC"),
      holidays: await q("SELECT to_char(holiday_date,'YYYY-MM-DD') AS d, name FROM holidays WHERE holiday_date>=CURRENT_DATE ORDER BY holiday_date LIMIT 4"),
      announcements: await q("SELECT title, to_char(created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS d FROM m_announcements ORDER BY pinned DESC, id DESC LIMIT 4"),
    });
  }));

  app.get('/api/payroll/bank-report', auth(['admin', 'hr']), wrap(async (req, res) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || '')) throw bad('Month must be YYYY-MM');
    const rows = await q('SELECT e.emp_code,e.name,e.bank_name,e.bank_account,e.ifsc,p.net FROM payslips p JOIN employees e ON e.id=p.employee_id WHERE p.month=$1 ORDER BY e.name', [req.query.month]);
    const esc = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const csv = [['Employee code', 'Name', 'Bank', 'Account number', 'IFSC', 'Net pay'].map(esc).join(',')]
      .concat(rows.map(r => [r.emp_code, r.name, r.bank_name, r.bank_account, r.ifsc, r.net].map(esc).join(','))).join('\n');
    res.setHeader('Content-Type', 'text/csv'); res.setHeader('Content-Disposition', `attachment; filename="bank-transfer-${req.query.month}.csv"`);
    res.send(csv);
  }));

  return { ensureSchema, nextEmpCode, counts };
};
