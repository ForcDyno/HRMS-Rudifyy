require('dotenv').config();
process.env.TZ = process.env.TZ || 'Asia/Kolkata'; // one company time zone for "today" in the server and the database
const fs = require('fs'), path = require('path');
const crypto = require('crypto');
const express = require('express'), cors = require('cors'), jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs'), multer = require('multer'), { Pool } = require('pg');
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: `-c timezone=${process.env.TZ.replace(/[^A-Za-z0-9_\/+-]/g, '')}` });
pool.on('error', e => console.error('Database connection error (ignored, the pool reconnects):', e.message));
const s3 = new S3Client({ region: process.env.AWS_REGION }); // uses the EC2 IAM role in production
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const app = express();
app.use(cors()); app.use(express.json()); app.use(express.static('public'));
const LOCAL = !process.env.S3_BUCKET; // no S3 bucket configured = save selfies locally (testing only)
if (LOCAL) {
  fs.mkdirSync('uploads', { recursive: true });
  // Selfies are private: only links signed by the server (valid 10 minutes) can open a file.
  app.get('/uploads/*', (req, res) => {
    try {
      const key = req.params[0], d = jwt.verify(req.query.sig || '', process.env.JWT_SECRET);
      const root = path.resolve('uploads'), file = path.resolve(root, key);
      if (d.k !== key || !file.startsWith(root + path.sep)) throw new Error('bad link');
      res.sendFile(file);
    } catch (e) { res.status(403).send('This link has expired or is not allowed.'); }
  });
  console.log('LOCAL mode: selfies are saved in ./uploads');
}

const q = (t, p) => pool.query(t, p).then(r => r.rows);
// Runs work inside one database transaction; lockKey serializes callers touching the same logical resource.
async function tx(fn, lockKey) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    if (lockKey) await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [String(lockKey)]);
    const out = await fn((t, p) => c.query(t, p).then(r => r.rows));
    await c.query('COMMIT'); return out;
  } catch (e) { try { await c.query('ROLLBACK'); } catch (_) {} throw e; }
  finally { c.release(); }
}
const cal = require('./calendar')(q);
const wrap = fn => (req, res) => fn(req, res).catch(e => {
  if (e.code === '23505') {
    const what = /email/.test(e.constraint || '') ? 'This email is already registered' : /emp_code/.test(e.constraint || '') ? 'This employee code is already used' : 'This record already exists';
    return res.status(409).json({ error: what });
  }
  if (!e.status) console.error(e);
  res.status(e.status || 500).json({ error: e.status ? e.message : (e.message || 'Server error') });
});
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

function auth(roles) {
  return async (req, res, next) => {
    try {
      const u = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), process.env.JWT_SECRET);
      const [row] = await q('SELECT active, role, is_owner FROM employees WHERE id=$1', [u.id]);
      if (!row || !row.active) return res.status(401).json({ error: 'Account is deactivated' });
      u.role = row.role; u.is_owner = !!row.is_owner; // always use the current role from the database
      if (roles && !roles.includes(u.role)) return res.status(403).json({ error: 'Not allowed' });
      req.user = u; next();
    } catch { res.status(401).json({ error: 'Login required' }); }
  };
}
const dist = (a, b, c, d) => { // haversine, meters
  const R = 6371000, r = x => x * Math.PI / 180, dLat = r(c - a), dLng = r(d - b);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
};
async function saveSelfie(file, empId, kind) {
  const key = `selfies/${empId}/${new Date().toISOString().slice(0, 10)}-${kind}-${Date.now()}.jpg`;
  if (LOCAL) { const p = path.join('uploads', key); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, file.buffer); return key; }
  await s3.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: file.buffer, ContentType: file.mimetype }));
  return key;
}

// Documents (bills, receipts): saved like selfies, opened only through short-lived signed links
async function saveDoc(file, folder) {
  const ext = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/webp': 'webp' }[file.mimetype] || 'jpg';
  const key = `${folder}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  if (LOCAL) { const p = path.join('uploads', key); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, file.buffer); return key; }
  await s3.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: file.buffer, ContentType: file.mimetype }));
  return key;
}
const signedUrl = async (key, mins = 60) => !key ? null : LOCAL ? '/uploads/' + key + '?sig=' + jwt.sign({ k: key }, process.env.JWT_SECRET, { expiresIn: mins + 'm' })
  : getSignedUrl(s3, new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }), { expiresIn: mins * 60 });

function defaultEmpPassword() {
  const pw = (process.env.DEFAULT_EMPLOYEE_PASSWORD || '').trim();
  if (!pw) throw bad('Server configuration error: DEFAULT_EMPLOYEE_PASSWORD is not set', 500);
  return pw;
}
const generic = require('./generic')({ app, q, tx, wrap, auth, bcrypt, defaultEmpPassword, upload, saveDoc, signedUrl });

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.get('/privacy', (req, res) => res.sendFile(path.join(__dirname, 'public', 'privacy.html')));
app.get('/terms', (req, res) => res.sendFile(path.join(__dirname, 'public', 'terms.html')));

// ---- Auth ----
const userInfo = u => ({ id: u.id, name: u.name, role: u.role, is_field_staff: u.is_field_staff, is_owner: !!u.is_owner });
app.get('/api/me', auth(), wrap(async (req, res) => res.json(userInfo((await q('SELECT * FROM employees WHERE id=$1', [req.user.id]))[0]))));
app.post('/api/auth/login', wrap(async (req, res) => {
  const [u] = await q('SELECT * FROM employees WHERE email=$1 AND active', [req.body.email]);
  if (!u || !(await bcrypt.compare(req.body.password || '', u.password_hash))) return res.status(401).json({ error: 'Incorrect email or password' });
  const token = jwt.sign({ id: u.id, role: u.role, name: u.name }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: userInfo(u) });
}));

// Google sign-in: only employees already registered (and active) can sign in; nobody is created automatically.
// The website asks which Google web client to use (empty = Google sign-in not set up, so the button shows a hint)
app.get('/api/auth/google-config', (req, res) => res.json({
  client_id: (process.env.GOOGLE_WEB_CLIENT_ID || '').trim(),
  android_client_id: (process.env.GOOGLE_ANDROID_CLIENT_ID || '').trim(),
  ios_client_id: (process.env.GOOGLE_IOS_CLIENT_ID || '').trim() }));
app.post('/api/auth/google', wrap(async (req, res) => {
  const ids = [...(process.env.GOOGLE_CLIENT_IDS || '').split(','), process.env.GOOGLE_WEB_CLIENT_ID || '', process.env.GOOGLE_ANDROID_CLIENT_ID || '', process.env.GOOGLE_IOS_CLIENT_ID || ''].map(x => x.trim()).filter(Boolean);
  if (!ids.length) return res.status(501).json({ error: 'Google sign-in is not set up on the server yet' });
  let payload;
  try {
    const { OAuth2Client } = require('google-auth-library');
    payload = (await new OAuth2Client().verifyIdToken({ idToken: req.body.id_token, audience: ids })).getPayload();
  } catch (e) { return res.status(401).json({ error: 'Google sign-in could not be verified' }); }
  if (!payload.email_verified) return res.status(401).json({ error: 'Your Google email is not verified' });
  if (process.env.GOOGLE_ALLOWED_DOMAIN && payload.hd !== process.env.GOOGLE_ALLOWED_DOMAIN) return res.status(403).json({ error: 'Please use your company Google account' });
  const [u] = await q('SELECT * FROM employees WHERE lower(email)=lower($1) AND active', [payload.email]);
  if (!u) return res.status(403).json({ error: 'This Google account is not registered. Ask HR to add your email.' });
  const token = jwt.sign({ id: u.id, role: u.role, name: u.name }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: userInfo(u) });
}));

// ---- Offices & Employees (admin/hr) ----
app.get('/api/offices', auth(['admin', 'hr']), wrap(async (_, res) => res.json(await q('SELECT o.*, (SELECT count(*) FROM employees e WHERE e.office_id=o.id)::int AS employees FROM offices o ORDER BY o.id'))));
function officeBody(b) {
  const name = String(b.name || '').trim(), lat = Number(b.lat), lng = Number(b.lng), radius_m = Math.round(Number(b.radius_m)) || 50;
  if (!name) throw bad('Enter the office name');
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw bad('Enter valid coordinates like 28.4744, 77.5040');
  if (radius_m < 5 || radius_m > 5000) throw bad('Radius must be between 5 and 5000 metres');
  return { name, lat, lng, radius_m };
}
app.post('/api/offices', auth(['admin']), wrap(async (req, res) => {
  const o = officeBody(req.body);
  const [dup] = await q('SELECT id FROM offices WHERE lower(name)=lower($1) AND lat=$2 AND lng=$3', [o.name, o.lat, o.lng]);
  if (dup) throw bad(`This office already exists (ID ${dup.id}). Use its Edit button to change it.`);
  res.json((await q('INSERT INTO offices(name,lat,lng,radius_m) VALUES($1,$2,$3,$4) RETURNING *', [o.name, o.lat, o.lng, o.radius_m]))[0]);
}));
app.put('/api/offices/:id', auth(['admin']), wrap(async (req, res) => {
  const o = officeBody(req.body);
  const r = (await q('UPDATE offices SET name=$1,lat=$2,lng=$3,radius_m=$4 WHERE id=$5 RETURNING *', [o.name, o.lat, o.lng, o.radius_m, req.params.id]))[0];
  if (!r) throw bad('Office not found', 404);
  res.json(r);
}));
app.get('/api/my-office', auth(), wrap(async (req, res) => res.json((await q('SELECT o.id,o.name,o.lat,o.lng,o.radius_m FROM offices o JOIN employees e ON e.office_id=o.id WHERE e.id=$1', [req.user.id]))[0] || null)));
// Remove copies (same name and place) created by saving more than once: employees move to the oldest copy.
app.post('/api/offices/cleanup', auth(['admin']), wrap(async (req, res) => {
  const dups = await q(`SELECT o.id, k.keep FROM offices o JOIN (SELECT lower(name) n, lat, lng, min(id) keep FROM offices GROUP BY 1,2,3 HAVING count(*)>1) k
    ON lower(o.name)=k.n AND o.lat=k.lat AND o.lng=k.lng WHERE o.id<>k.keep`);
  for (const d of dups) { await q('UPDATE employees SET office_id=$1 WHERE office_id=$2', [d.keep, d.id]); await q('DELETE FROM offices WHERE id=$1', [d.id]); }
  res.json({ removed: dups.length });
}));
app.delete('/api/offices/:id', auth(['admin']), wrap(async (req, res) => {
  const [o] = await q('SELECT id, name FROM offices WHERE id=$1', [req.params.id]);
  if (!o) throw bad('Office not found', 404);
  if ((await q('SELECT count(*)::int c FROM offices'))[0].c <= 1) throw bad('You need at least one office for attendance. Edit it instead of deleting.');
  const [n] = await q('SELECT count(*)::int c FROM employees WHERE office_id=$1', [o.id]);
  if (n.c > 0) throw bad(`${n.c} employee${n.c == 1 ? ' is' : 's are'} assigned to "${o.name}". Move them to another office first (Employees page), then delete.`);
  await q('DELETE FROM offices WHERE id=$1', [o.id]);
  res.json({ ok: true });
}));
app.get('/api/employees', auth(['admin', 'hr', 'manager']), wrap(async (_, res) =>
  res.json(await q('SELECT e.id,emp_code,e.name,email,phone,role,e.office_id,e.reporting_manager_id,e.emergency_name,e.emergency_phone,e.join_date::text AS join_date,e.status,e.bank_name,e.bank_account,e.ifsc,e.shift_id,e.updated_at,department,designation,is_field_staff,basic_salary,active,o.name AS office FROM employees e LEFT JOIN offices o ON o.id=e.office_id ORDER BY e.id'))));
// ---- Who can give admin / HR access, and how many (limits are set by the software provider, see /developer.html) ----
const ROLES = ['admin', 'hr', 'manager', 'employee'];
const LIMIT_DEFAULT = { admin: 2, hr: 5 };
const LIMIT_KEY = { admin: 'max_admins', hr: 'max_hrs' };
const LABEL = { admin: 'admin', hr: 'HR' };
async function getLimits(rq = q) {
  const m = Object.fromEntries((await rq("SELECT key,value FROM settings WHERE key IN ('max_admins','max_hrs')")).map(r => [r.key, +r.value]));
  return { admin: m.max_admins ?? LIMIT_DEFAULT.admin, hr: m.max_hrs ?? LIMIT_DEFAULT.hr };
}
async function roleUsage(rq = q) {
  const out = { admin: 0, hr: 0 };
  for (const r of await rq("SELECT role, count(*)::int c FROM employees WHERE active AND role IN ('admin','hr') GROUP BY role")) out[r.role] = r.c;
  return out;
}
// target = existing employee row or null (new account). Throws an error when the change is not allowed.
async function guardRoleChange(actor, target, newRole, newActive, rq = q) {
  if (newRole !== undefined && newRole !== null && !ROLES.includes(newRole)) throw bad('Invalid role');
  if (target && target.is_owner) {
    if (actor.id !== target.id) throw bad('Only the main admin can change the main admin account', 403);
    if (newRole && newRole !== 'admin') throw bad('The main admin cannot be given a lower role');
    if (newActive === false) throw bad('The main admin cannot be deactivated');
  }
  const role = newRole || (target ? target.role : 'employee'), active = newActive ?? (target ? target.active : true);
  const roleChanged = !target || role !== target.role;
  if (target && target.role === 'admin' && !actor.is_owner && actor.id !== target.id) throw bad('Only the main admin can change admin accounts', 403);
  if (target && actor.id === target.id && roleChanged) throw bad('You cannot change your own role');
  if (role === 'admin' && roleChanged && !actor.is_owner) throw bad('Only the main admin can give admin access', 403);
  if (role === 'hr' && roleChanged && actor.role !== 'admin') throw bad('Only an admin can give HR access', 403);
  const takesSeat = LIMIT_KEY[role] && active && !(target && target.active && target.role === role);
  if (takesSeat) {
    const lim = (await getLimits(rq))[role], used = (await roleUsage(rq))[role];
    if (used >= lim) throw bad(`This company can have ${lim} ${LABEL[role]} account${lim === 1 ? '' : 's'} and all are used. Ask your software provider to increase the limit.`, 409);
  }
}
app.get('/api/access', auth(['admin']), wrap(async (req, res) => {
  res.json({ limits: await getLimits(), used: await roleUsage(), is_owner: !!req.user.is_owner,
    people: await q("SELECT id,emp_code,name,email,role,active,is_owner,department FROM employees WHERE role IN ('admin','hr','manager') ORDER BY (role='admin') DESC, (role='hr') DESC, name") });
}));
// Software provider only: protected by DEVELOPER_KEY in .env (header x-developer-key)
function devAuth(req, res, next) {
  const key = process.env.DEVELOPER_KEY || '', given = String(req.headers['x-developer-key'] || '');
  if (!key) return res.status(501).json({ error: 'Developer access is not enabled. Set DEVELOPER_KEY in the server .env file.' });
  const a = crypto.createHash('sha256').update(given).digest(), b = crypto.createHash('sha256').update(key).digest();
  if (!crypto.timingSafeEqual(a, b)) return setTimeout(() => res.status(401).json({ error: 'Wrong developer key' }), 800);
  next();
}
app.get('/api/developer/limits', devAuth, wrap(async (_, res) => res.json({ limits: await getLimits(), used: await roleUsage() })));
app.put('/api/developer/limits', devAuth, wrap(async (req, res) => {
  const used = await roleUsage(), out = {};
  for (const role of ['admin', 'hr']) {
    const n = parseInt(req.body[role], 10);
    if (isNaN(n) || n < 0 || n > 1000) throw bad(`${LABEL[role]} limit must be a number between 0 and 1000`);
    if (role === 'admin' && n < 1) throw bad('A company needs at least 1 admin (the main admin)');
    if (n < used[role]) throw bad(`${used[role]} ${LABEL[role]} account(s) are already active. Remove access from some of them first, then lower the limit to ${n}.`, 409);
    out[role] = n;
    await q('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2', [LIMIT_KEY[role], String(n)]);
  }
  res.json({ limits: out, used });
}));

app.post('/api/employees', auth(['admin', 'hr']), wrap(async (req, res) => {
  const b = req.body, initialPassword = defaultEmpPassword(), hash = await bcrypt.hash(initialPassword, 10);
  res.json(await tx(async tq => { // serialize employee creation so role limits and auto emp_code stay accurate
    await guardRoleChange(req.user, null, b.role || 'employee', true, tq);
    const code = b.emp_code && b.emp_code.trim() ? b.emp_code.trim() : await generic.nextEmpCode(tq);
    const [e] = await tq(`INSERT INTO employees(emp_code,name,email,phone,password_hash,role,office_id,department,designation,is_field_staff,basic_salary,
      reporting_manager_id,emergency_name,emergency_phone,join_date,bank_name,bank_account,ifsc,shift_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,COALESCE($15::date,CURRENT_DATE),$16,$17,$18,$19) RETURNING id,emp_code,name,email`,
      [code, b.name, b.email, b.phone, hash, b.role || 'employee', b.office_id || 1, b.department, b.designation, !!b.is_field_staff, b.basic_salary || 0,
        b.reporting_manager_id || null, b.emergency_name || null, b.emergency_phone || null, b.join_date || null, b.bank_name || null, b.bank_account || null, b.ifsc || null, b.shift_id || null]);
    return { ...e, initial_password: initialPassword };
  }, 'employees'));
}));

// ---- Employee management & passwords ----
app.put('/api/employees/:id', auth(['admin', 'hr']), wrap(async (req, res) => {
  const b = req.body, id = +req.params.id;
  if (b.status !== undefined && !['active', 'resigned', 'terminated'].includes(b.status)) return res.status(400).json({ error: 'Invalid status' });
  if (b.status === 'terminated') b.active = false; // terminated employees lose access immediately
  if (id === req.user.id && b.active === false) return res.status(400).json({ error: 'You cannot deactivate your own account' });
  res.json(await tx(async tq => {
    const [t] = await tq('SELECT id, role, active, is_owner, updated_at FROM employees WHERE id=$1 FOR UPDATE', [id]);
    if (!t) throw bad('Employee not found', 404);
    if (b._v && new Date(b._v).getTime() !== new Date(t.updated_at).getTime()) throw bad('Someone else changed this employee while you were editing. Reload the page and try again.', 409);
    await guardRoleChange(req.user, t, b.role || undefined, b.active ?? undefined, tq);
    const r = await tq(`UPDATE employees SET name=COALESCE($1,name),phone=COALESCE($2,phone),role=COALESCE($3,role),department=COALESCE($4,department),
      designation=COALESCE($5,designation),is_field_staff=COALESCE($6,is_field_staff),active=COALESCE($7,active),office_id=COALESCE($8,office_id),
      reporting_manager_id=COALESCE($9,reporting_manager_id),emergency_name=COALESCE($10,emergency_name),emergency_phone=COALESCE($11,emergency_phone),
      join_date=COALESCE($12::date,join_date),status=COALESCE($13,status),bank_name=COALESCE($14,bank_name),bank_account=COALESCE($15,bank_account),
      ifsc=COALESCE($16,ifsc),shift_id=COALESCE($17,shift_id),updated_at=now() WHERE id=$18 RETURNING id,name,role,active,status,updated_at AS _v`,
      [b.name ?? null, b.phone ?? null, b.role ?? null, b.department ?? null, b.designation ?? null, b.is_field_staff ?? null, b.active ?? null, b.office_id ?? null,
        b.reporting_manager_id || null, b.emergency_name || null, b.emergency_phone || null, b.join_date || null, b.status ?? null, b.bank_name || null, b.bank_account || null, b.ifsc || null, b.shift_id || null, id]);
    return r[0];
  }, 'employees'));
}));
app.post('/api/employees/:id/reset-password', auth(['admin', 'hr']), wrap(async (req, res) => {
  const [t] = await q('SELECT id, role, is_owner FROM employees WHERE id=$1', [req.params.id]);
  if (!t) return res.status(404).json({ error: 'Employee not found' });
  if ((t.is_owner || t.role === 'admin') && t.id !== req.user.id && !req.user.is_owner) return res.status(403).json({ error: 'Only the main admin can reset an admin password' });
  if (t.is_owner && t.id !== req.user.id) return res.status(403).json({ error: 'Only the main admin can reset the main admin password' });
  const temp = 'Tmp@' + crypto.randomBytes(4).toString('hex');
  await q('UPDATE employees SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(temp, 10), req.params.id]);
  res.json({ temp_password: temp });
}));
app.post('/api/auth/change-password', auth(), wrap(async (req, res) => {
  const { old_password, new_password } = req.body;
  if (!new_password || new_password.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
  const [u] = await q('SELECT password_hash FROM employees WHERE id=$1', [req.user.id]);
  if (!(await bcrypt.compare(old_password || '', u.password_hash))) return res.status(400).json({ error: 'Current password is incorrect' });
  await q('UPDATE employees SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(new_password, 10), req.user.id]);
  res.json({ ok: true });
}));

// ---- Attendance: selfie COMPULSORY + geofence ----
async function geoCheck(req) {
  const lat = +req.body.lat, lng = +req.body.lng, acc = +req.body.accuracy || 0;
  if (!req.file) return { error: 'A selfie is required' };
  if (isNaN(lat) || isNaN(lng)) return { error: 'Location not available' };
  if (req.body.mocked === 'true') return { error: 'Fake location detected' };
  if (acc > +process.env.MAX_GPS_ACCURACY_M) return { error: `GPS accuracy is poor (${Math.round(acc)}m). Move to an open area and try again` };
  const [w] = await q("SELECT 1 FROM wfh_requests WHERE employee_id=$1 AND wfh_date=CURRENT_DATE AND status='approved'", [req.user.id]);
  if (w) return { lat, lng, d: null, wfh: true }; // approved work-from-home today: no office radius check (selfie + GPS still required)
  const [o] = await q('SELECT o.* FROM offices o JOIN employees e ON e.office_id=o.id WHERE e.id=$1', [req.user.id]);
  if (!o) return { error: 'No office assigned to this employee' };
  const d = dist(lat, lng, o.lat, o.lng);
  if (d > o.radius_m) return { error: `You are ${d}m away from "${o.name}" (limit ${o.radius_m}m).\nYour phone location: ${lat.toFixed(5)}, ${lng.toFixed(5)} (accuracy ${Math.round(acc)}m).\nOffice saved at: ${(+o.lat).toFixed(5)}, ${(+o.lng).toFixed(5)}.\nIf you are inside the office, the saved office location is wrong: the admin can fix it from the app (Profile > Office location) while standing in the office.` };
  return { lat, lng, d };
}
app.post('/api/attendance/check-in', auth(), upload.single('selfie'), wrap(async (req, res) => {
  const g = await geoCheck(req); if (g.error) return res.status(400).json({ error: g.error });
  const key = await saveSelfie(req.file, req.user.id, 'in');
  const r = await q(`INSERT INTO attendance(employee_id,check_in_at,check_in_lat,check_in_lng,check_in_selfie,check_in_distance_m,status)
    VALUES($1,now(),$2,$3,$4,$5,$6) ON CONFLICT (employee_id,work_date) DO NOTHING RETURNING *`, [req.user.id, g.lat, g.lng, key, g.d, g.wfh ? 'wfh' : 'present']);
  if (!r.length) return res.status(400).json({ error: 'You have already checked in today' });
  res.json(r[0]);
}));
app.post('/api/attendance/check-out', auth(), upload.single('selfie'), wrap(async (req, res) => {
  const g = await geoCheck(req); if (g.error) return res.status(400).json({ error: g.error });
  const key = await saveSelfie(req.file, req.user.id, 'out');
  const r = await q(`UPDATE attendance SET check_out_at=now(),check_out_lat=$2,check_out_lng=$3,check_out_selfie=$4
    WHERE employee_id=$1 AND work_date=CURRENT_DATE AND check_out_at IS NULL RETURNING *`, [req.user.id, g.lat, g.lng, key]);
  if (!r.length) return res.status(400).json({ error: 'Please check in first, or you have already checked out' });
  res.json(r[0]);
}));
app.get('/api/attendance/me', auth(), wrap(async (req, res) =>
  res.json(await q("SELECT *, to_char(work_date,'YYYY-MM-DD') AS work_date FROM attendance WHERE employee_id=$1 ORDER BY attendance.work_date DESC LIMIT 60", [req.user.id]))));
app.get('/api/attendance', auth(['admin', 'hr', 'manager']), wrap(async (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const rows = await q(`SELECT e.id AS emp_id,e.emp_code,e.name,e.is_field_staff,mb.name AS marked_by_name,a.* FROM employees e
    LEFT JOIN attendance a ON a.employee_id=e.id AND a.work_date=$1 LEFT JOIN employees mb ON mb.id=a.marked_by
    WHERE e.active ORDER BY e.name`, [date]);
  for (const r of rows) for (const k of ['check_in_selfie', 'check_out_selfie'])
    if (r[k]) r[k + '_url'] = LOCAL ? '/uploads/' + r[k] + '?sig=' + jwt.sign({ k: r[k] }, process.env.JWT_SECRET, { expiresIn: '10m' }) : await getSignedUrl(s3, new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: r[k] }), { expiresIn: 600 });
  res.json(rows);
}));
app.post('/api/attendance/manual', auth(['admin', 'hr']), wrap(async (req, res) => {
  const { employee_id, work_date, status, check_in_time, check_out_time, note } = req.body;
  const empId = parseInt(employee_id, 10);
  if (!empId) throw bad('Employee is required');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(work_date || '')) throw bad('Valid date (YYYY-MM-DD) is required');
  if (!['present', 'wfh', 'field', 'absent'].includes(status)) throw bad('Status must be present, wfh, field or absent');
  const [emp] = await q('SELECT id FROM employees WHERE id=$1 AND active', [empId]);
  if (!emp) throw bad('Employee not found', 404);
  if (status === 'absent') {
    await q('DELETE FROM attendance WHERE employee_id=$1 AND work_date=$2::date', [empId, work_date]);
    return res.json({ ok: true, removed: true });
  }
  if (!/^\d{2}:\d{2}$/.test(check_in_time || '')) throw bad('Check-in time (HH:MM) is required');
  const outT = check_out_time ? String(check_out_time).trim() : null;
  if (outT && !/^\d{2}:\d{2}$/.test(outT)) throw bad('Check-out time must be HH:MM');
  if (outT && outT < check_in_time) throw bad('Check-out time cannot be before check-in time');
  const tz = process.env.TZ || 'Asia/Kolkata';
  const cleanNote = note ? String(note).trim().slice(0, 300) : null;
  const [row] = await q(`INSERT INTO attendance(employee_id,work_date,check_in_at,check_out_at,status,marked_by,manual_note)
    VALUES($1,$2::date,($2::date + $3::time) AT TIME ZONE $7,CASE WHEN $4::text IS NULL THEN NULL ELSE ($2::date + $4::time) AT TIME ZONE $7 END,$5,$6,$8)
    ON CONFLICT (employee_id,work_date) DO UPDATE SET
      check_in_at=EXCLUDED.check_in_at, check_out_at=EXCLUDED.check_out_at, status=EXCLUDED.status, marked_by=EXCLUDED.marked_by, manual_note=EXCLUDED.manual_note
    RETURNING *`, [empId, work_date, check_in_time, outT, status, req.user.id, tz, cleanNote]);
  res.json(row);
}));

// ---- Monthly attendance: overall percent + every day with check-in / check-out / hours ----
// Percent = days present / working days so far. Weekly offs, holidays and approved-leave days are not counted as working days.
// A day worked on a weekly off or holiday is shown as present but is not added to the percent (so it can never go above 100%).
async function monthAttendance(empId, month) {
  const [emp] = await q(`SELECT e.id, e.name, COALESCE(e.join_date, (e.created_at AT TIME ZONE 'Asia/Kolkata')::date)::text AS joined FROM employees e WHERE e.id=$1`, [empId]);
  if (!emp) throw bad('Employee not found', 404);
  const grace = +process.env.LATE_GRACE_MIN || 15;
  const att = new Map((await q(`SELECT to_char(a.work_date,'YYYY-MM-DD') AS date, a.status, a.check_in_at, a.check_out_at, a.check_in_distance_m,
      extract(epoch FROM (a.check_out_at - a.check_in_at))/3600 AS hours,
      ((a.check_in_at AT TIME ZONE 'Asia/Kolkata')::time > COALESCE(sh.start_time, e.shift_start) + make_interval(mins => $3::int)) AS late
    FROM attendance a JOIN employees e ON e.id=a.employee_id LEFT JOIN m_shifts sh ON sh.id=e.shift_id
    WHERE a.employee_id=$1 AND to_char(a.work_date,'YYYY-MM')=$2 AND a.check_in_at IS NOT NULL`, [empId, month, grace])).map(r => [r.date, r]));
  const leaves = await q(`SELECT to_char(l.from_date,'YYYY-MM-DD') f, to_char(l.to_date,'YYYY-MM-DD') t, COALESCE(t.name,'Leave') AS type
    FROM leaves l LEFT JOIN leave_types t ON t.id=l.leave_type_id WHERE l.employee_id=$1 AND l.status='approved'`, [empId]);
  const ctx = await cal.offCtx(), today = cal.todayStr(), [y, m] = month.split('-').map(Number), dim = new Date(y, m, 0).getDate();
  const sum = { working_days: 0, present: 0, wfh: 0, field: 0, leave: 0, absent: 0, off: 0, late: 0, extra_days: 0, missing_checkout: 0, total_hours: 0 };
  const days = [];
  for (let i = 1; i <= dim; i++) {
    const date = `${month}-${String(i).padStart(2, '0')}`, wd = new Date(date + 'T00:00:00Z').getUTCDay();
    const holiday = ctx.holNames.get(date) || null, off = cal.isOff(date, ctx), lv = leaves.find(l => date >= l.f && date <= l.t);
    const a = att.get(date), d = { date, day: i, weekday: wd, state: 'future', holiday_name: holiday, leave_type: lv ? lv.type : null, check_in_at: null, check_out_at: null, hours: null, late: false, wfh: false, field: false, missing_checkout: false, ongoing: false };
    if (date < emp.joined) d.state = 'na';
    else if (a) {
      const hrs = a.hours == null ? null : Math.round(a.hours * 100) / 100;
      const st = a.status === 'wfh' ? 'wfh' : a.status === 'field' ? 'field' : 'present';
      Object.assign(d, { state: st, check_in_at: a.check_in_at, check_out_at: a.check_out_at, hours: hrs, late: !!a.late, wfh: st === 'wfh', field: st === 'field', distance_m: a.check_in_distance_m });
      if (!a.check_out_at) { if (date < today) { d.missing_checkout = true; sum.missing_checkout++; } else d.ongoing = date === today; }
      if (hrs) sum.total_hours += hrs;
      if (off) { sum.extra_days++; d.extra = true; } else { sum.present++; sum.working_days++; if (st === 'wfh') sum.wfh++; if (st === 'field') sum.field++; if (a.late) sum.late++; }
    } else if (off) { d.state = holiday ? 'holiday' : 'off'; if (date <= today) sum.off++; }
    else if (lv) { d.state = 'leave'; if (date <= today) sum.leave++; }
    else if (date > today) d.state = 'future';
    else if (date === today) d.state = 'pending'; // today, not checked in yet: not counted as absent
    else { d.state = 'absent'; sum.absent++; sum.working_days++; }
    days.push(d);
  }
  sum.total_hours = Math.round(sum.total_hours * 10) / 10;
  sum.percent = sum.working_days ? Math.round(sum.present / sum.working_days * 100) : null;
  return { month, today, employee: { id: emp.id, name: emp.name }, summary: sum, days };
}
app.get('/api/attendance/month', auth(), wrap(async (req, res) => {
  const month = req.query.month || monthNow();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'Month must be YYYY-MM' });
  let empId = req.user.id;
  if (req.query.employee_id && +req.query.employee_id !== req.user.id) {
    if (!['admin', 'hr', 'manager'].includes(req.user.role)) return res.status(403).json({ error: 'Not allowed' });
    empId = +req.query.employee_id;
  }
  res.json(await monthAttendance(empId, month));
}));

// ---- Field sales live tracking ----
app.post('/api/tracking/ping', auth(), wrap(async (req, res) => {
  await q('INSERT INTO location_pings(employee_id,lat,lng) VALUES($1,$2,$3)', [req.user.id, req.body.lat, req.body.lng]);
  res.json({ ok: true });
}));
app.get('/api/tracking/live', auth(['admin', 'hr', 'manager']), wrap(async (_, res) => {
  const rows = await q(`SELECT DISTINCT ON (p.employee_id) e.id,e.name,e.emp_code,e.designation,e.photo_key,p.lat,p.lng,p.recorded_at FROM location_pings p
    JOIN employees e ON e.id=p.employee_id WHERE e.active ORDER BY p.employee_id,p.recorded_at DESC`);
  for (const r of rows) { r.photo_url = await signedUrl(r.photo_key); delete r.photo_key; }
  res.json(rows);
}));

app.get('/api/tracking/route', auth(['admin', 'hr', 'manager']), wrap(async (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  res.json(await q("SELECT lat,lng,recorded_at FROM location_pings WHERE employee_id=$1 AND (recorded_at AT TIME ZONE 'Asia/Kolkata')::date=$2::date ORDER BY recorded_at", [req.query.employee_id, date]));
}));

// ---- Settings & holidays ----
app.get('/api/settings', auth(['admin', 'hr']), wrap(async (_, res) => {
  const [r] = await q("SELECT value FROM settings WHERE key='saturday_policy'");
  res.json({ saturday_policy: r ? r.value : 'working' });
}));
app.put('/api/settings', auth(['admin', 'hr']), wrap(async (req, res) => {
  const v = req.body.saturday_policy;
  if (!['working', 'all_off', 'second_fourth_off'].includes(v)) return res.status(400).json({ error: 'Invalid policy' });
  await q("INSERT INTO settings(key,value) VALUES('saturday_policy',$1) ON CONFLICT (key) DO UPDATE SET value=$1", [v]);
  res.json({ saturday_policy: v });
}));
app.get('/api/holidays', auth(), wrap(async (_, res) =>
  res.json(await q("SELECT id,to_char(holiday_date,'YYYY-MM-DD') AS holiday_date,name FROM holidays ORDER BY holidays.holiday_date"))));
app.post('/api/holidays', auth(['admin', 'hr']), wrap(async (req, res) => {
  const { holiday_date, name } = req.body;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(holiday_date || '') || !name) return res.status(400).json({ error: 'Date (YYYY-MM-DD) and name are required' });
  res.json((await q('INSERT INTO holidays(holiday_date,name) VALUES($1,$2) ON CONFLICT (holiday_date) DO UPDATE SET name=$2 RETURNING id', [holiday_date, name]))[0]);
}));
app.delete('/api/holidays/:id', auth(['admin', 'hr']), wrap(async (req, res) => {
  await q('DELETE FROM holidays WHERE id=$1', [req.params.id]); res.json({ ok: true });
}));

// ---- Leave policy, balances & WFH ----
const { isoDay, eachDay, offCtx, isOff, todayStr, monthNow } = cal;

// Balance per leave type. Carry-forward type: (months since joining x days/month) - all used. Lapse type: days/month - used this month.
async function getBalances(empId, rq = q) {
  const [emp] = await rq("SELECT to_char(created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM') AS joined FROM employees WHERE id=$1", [empId]);
  const types = await rq('SELECT * FROM leave_types WHERE active ORDER BY id');
  const ls = await rq("SELECT leave_type_id, to_char(from_date,'YYYY-MM-DD') f, to_char(to_date,'YYYY-MM-DD') t FROM leaves WHERE employee_id=$1 AND status IN ('pending','approved') AND leave_type_id IS NOT NULL", [empId]);
  const ctx = await offCtx(rq), used = {};
  for (const l of ls) for (const d of eachDay(l.f, l.t)) if (!isOff(d, ctx)) {
    used[l.leave_type_id] = used[l.leave_type_id] || {};
    used[l.leave_type_id][d.slice(0, 7)] = (used[l.leave_type_id][d.slice(0, 7)] || 0) + 1;
  }
  const now = monthNow(), [jy, jm] = emp.joined.split('-').map(Number), [ny, nm] = now.split('-').map(Number);
  const months = Math.max(1, (ny - jy) * 12 + (nm - jm) + 1);
  return types.map(t => {
    const u = used[t.id] || {}, usedAll = Object.values(u).reduce((a, b) => a + b, 0), usedNow = u[now] || 0, dpm = +t.days_per_month;
    return { ...t, days_per_month: dpm, used_this_month: usedNow, usedByMonth: u,
      available: t.paid ? (t.carry_forward ? months * dpm - usedAll : dpm - usedNow) : null };
  });
}
async function wfhLimit(rq = q) { const r = (await rq("SELECT value FROM settings WHERE key='wfh_monthly_limit'"))[0]; return r ? +r.value : 2; }

app.get('/api/policy', auth(), wrap(async (req, res) => {
  const my_balances = (await getBalances(req.user.id)).map(({ usedByMonth, ...b }) => b);
  const [{ c }] = await q("SELECT count(*) c FROM wfh_requests WHERE employee_id=$1 AND to_char(wfh_date,'YYYY-MM')=$2 AND status IN ('pending','approved')", [req.user.id, monthNow()]);
  res.json({ leave_types: await q('SELECT * FROM leave_types ORDER BY id'), my_balances, wfh: { limit: await wfhLimit(), used: +c, month: monthNow() } });
}));
app.post('/api/leave-types', auth(['admin', 'hr']), wrap(async (req, res) => {
  const b = req.body; if (!b.name) return res.status(400).json({ error: 'Name is required' });
  res.json((await q('INSERT INTO leave_types(name,paid,days_per_month,carry_forward) VALUES($1,$2,$3,$4) RETURNING *', [b.name, b.paid !== false, b.days_per_month || 0, !!b.carry_forward]))[0]);
}));
app.put('/api/leave-types/:id', auth(['admin', 'hr']), wrap(async (req, res) => {
  const b = req.body;
  res.json((await q(`UPDATE leave_types SET name=COALESCE($1,name),paid=COALESCE($2,paid),days_per_month=COALESCE($3,days_per_month),
    carry_forward=COALESCE($4,carry_forward),active=COALESCE($5,active) WHERE id=$6 RETURNING *`,
    [b.name ?? null, b.paid ?? null, b.days_per_month ?? null, b.carry_forward ?? null, b.active ?? null, req.params.id]))[0]);
}));
app.put('/api/settings/wfh', auth(['admin']), wrap(async (req, res) => {
  const n = parseInt(req.body.wfh_monthly_limit, 10);
  if (isNaN(n) || n < 0 || n > 31) return res.status(400).json({ error: 'Limit must be between 0 and 31' });
  await q("INSERT INTO settings(key,value) VALUES('wfh_monthly_limit',$1) ON CONFLICT (key) DO UPDATE SET value=$1", [String(n)]);
  res.json({ wfh_monthly_limit: n });
}));
app.post('/api/wfh', auth(), wrap(async (req, res) => {
  const { wfh_date, reason } = req.body;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(wfh_date || '')) return res.status(400).json({ error: 'Invalid date' });
  if (wfh_date < todayStr()) return res.status(400).json({ error: 'Date cannot be in the past' });
  if (!reason || !reason.trim()) return res.status(400).json({ error: 'Please write a reason for HR' });
  res.json(await tx(async tq => { // check + insert together so two quick taps cannot bypass the monthly limit
    const limit = await wfhLimit(tq);
    const [{ c }] = await tq("SELECT count(*) c FROM wfh_requests WHERE employee_id=$1 AND to_char(wfh_date,'YYYY-MM')=$2 AND status IN ('pending','approved')", [req.user.id, wfh_date.slice(0, 7)]);
    if (+c >= limit) throw bad(`Monthly WFH limit reached (${limit} per month, set by admin)`);
    const r = await tq('INSERT INTO wfh_requests(employee_id,wfh_date,reason) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING *', [req.user.id, wfh_date, reason.trim()]);
    if (!r.length) throw bad('You already requested WFH for this date');
    return r[0];
  }, 'wfh:' + req.user.id));
}));
app.get('/api/wfh/me', auth(), wrap(async (req, res) =>
  res.json(await q("SELECT id,reason,status,to_char(wfh_date,'YYYY-MM-DD') AS wfh_date FROM wfh_requests WHERE employee_id=$1 ORDER BY wfh_requests.wfh_date DESC LIMIT 60", [req.user.id]))));
app.get('/api/wfh', auth(['admin', 'hr', 'manager']), wrap(async (_, res) =>
  res.json(await q("SELECT w.id,e.name,w.reason,w.status,to_char(w.wfh_date,'YYYY-MM-DD') AS wfh_date FROM wfh_requests w JOIN employees e ON e.id=w.employee_id ORDER BY w.id DESC LIMIT 200"))));
app.put('/api/wfh/:id', auth(['admin', 'hr']), wrap(async (req, res) => {
  if (!['approved', 'rejected'].includes(req.body.status)) return res.status(400).json({ error: 'Invalid status' });
  const [w0] = await q('SELECT employee_id FROM wfh_requests WHERE id=$1', [req.params.id]);
  if (!w0) return res.status(404).json({ error: 'Request not found' });
  res.json(await tx(async tq => {
    const [w] = await tq("SELECT employee_id, status, to_char(wfh_date,'YYYY-MM') AS m FROM wfh_requests WHERE id=$1 FOR UPDATE", [req.params.id]);
    if (w.status !== 'pending') throw bad(`Already ${w.status} by someone else`, 409);
    if (req.body.status === 'approved') {
      const limit = await wfhLimit(tq);
      const [{ c }] = await tq("SELECT count(*) c FROM wfh_requests WHERE employee_id=$1 AND to_char(wfh_date,'YYYY-MM')=$2 AND status='approved' AND id<>$3", [w.employee_id, w.m, req.params.id]);
      if (+c >= limit) throw bad(`Cannot approve: this would exceed the monthly WFH limit set by admin (${limit})`);
    }
    return (await tq('UPDATE wfh_requests SET status=$1 WHERE id=$2 RETURNING *', [req.body.status, req.params.id]))[0];
  }, 'wfh:' + w0.employee_id));
}));

// ---- Monthly attendance report ----
// Late = check-in after the employee's shift_start + grace. Half-day = worked fewer than HALF_DAY_HOURS. Report only; payroll is not changed by these.
app.get('/api/reports/attendance', auth(['admin', 'hr', 'manager']), wrap(async (req, res) => {
  const month = req.query.month || '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'Month must be YYYY-MM' });
  const grace = +process.env.LATE_GRACE_MIN || 15, half = +process.env.HALF_DAY_HOURS || 4.5;
  const rows = await q(`SELECT e.id,e.emp_code,e.name,
      count(a.id) FILTER (WHERE a.check_in_at IS NOT NULL) AS present,
      count(a.id) FILTER (WHERE a.status='wfh') AS wfh,
      count(a.id) FILTER (WHERE a.status='field') AS field,
      count(a.id) FILTER (WHERE (a.check_in_at AT TIME ZONE 'Asia/Kolkata')::time > COALESCE(sh.start_time, e.shift_start) + make_interval(mins => $2::int)) AS late,
      count(a.id) FILTER (WHERE a.check_out_at IS NOT NULL AND extract(epoch FROM a.check_out_at - a.check_in_at)/3600 < $3::numeric) AS half_days,
      count(a.id) FILTER (WHERE a.check_out_at IS NULL AND a.work_date < CURRENT_DATE) AS missing_checkout,
      round(coalesce(sum(extract(epoch FROM a.check_out_at - a.check_in_at))/3600, 0)::numeric, 1) AS hours,
      count(a.id) FILTER (WHERE a.check_out_at IS NOT NULL AND (a.check_out_at AT TIME ZONE 'Asia/Kolkata')::time < COALESCE(sh.end_time, '18:00'::time) - interval '15 minutes') AS early_out,
      round(coalesce(sum(GREATEST(0, extract(epoch FROM a.check_out_at - a.check_in_at)/3600 - COALESCE(mod((extract(epoch FROM (sh.end_time - sh.start_time))/3600 + 24)::numeric, 24), 9))), 0)::numeric, 1) AS overtime_hours
    FROM employees e LEFT JOIN m_shifts sh ON sh.id=e.shift_id LEFT JOIN attendance a ON a.employee_id=e.id AND to_char(a.work_date,'YYYY-MM')=$1
    WHERE e.active GROUP BY e.id ORDER BY e.name`, [month, grace, half]);
  const [y, m] = month.split('-').map(Number), dim = new Date(y, m, 0).getDate();
  const iso = d => d.toISOString().slice(0, 10);
  const days = [...Array(dim)].map((_, i) => new Date(Date.UTC(y, m - 1, i + 1)));
  const pol = ((await q("SELECT value FROM settings WHERE key='saturday_policy'"))[0] || {}).value || 'working';
  const hol = (await q("SELECT to_char(holiday_date,'YYYY-MM-DD') d FROM holidays WHERE to_char(holiday_date,'YYYY-MM')=$1", [month])).map(x => x.d);
  const offs = new Set(days.filter(d => {
    const w = d.getUTCDay();
    if (w === 0) return true;
    if (w === 6 && pol === 'all_off') return true;
    if (w === 6 && pol === 'second_fourth_off') { const n = Math.ceil(d.getUTCDate() / 7); return n === 2 || n === 4; }
    return false;
  }).map(iso).concat(hol));
  const now = new Date(), pad = n => String(n).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  for (const r of rows) {
    const att = new Set((await q("SELECT to_char(work_date,'YYYY-MM-DD') d FROM attendance WHERE employee_id=$1 AND check_in_at IS NOT NULL AND to_char(work_date,'YYYY-MM')=$2", [r.id, month])).map(x => x.d));
    const lv = await q("SELECT to_char(from_date,'YYYY-MM-DD') f,to_char(to_date,'YYYY-MM-DD') t FROM leaves WHERE employee_id=$1 AND status='approved'", [r.id]);
    r.absent = days.map(iso).filter(d => d <= today && !offs.has(d) && !att.has(d) && !lv.some(l => d >= l.f && d <= l.t)).length;
  }
  res.json(rows);
}));

// ---- Leaves ----
app.post('/api/leaves', auth(), wrap(async (req, res) => {
  const { from_date, to_date, reason, leave_type_id } = req.body, re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(from_date || '') || !re.test(to_date || '') || to_date < from_date) return res.status(400).json({ error: 'Invalid dates' });
  res.json(await tx(async tq => { // balance check + insert together so concurrent requests cannot spend the last day twice
    const bal = (await getBalances(req.user.id, tq)).find(b => b.id == leave_type_id);
    if (!bal) throw bad('Please select a leave type');
    const ctx = await offCtx(tq), reqDays = eachDay(from_date, to_date).filter(d => !isOff(d, ctx));
    if (!reqDays.length) throw bad('These dates are all holidays or weekly offs');
    if (bal.paid && bal.carry_forward && reqDays.length > bal.available) throw bad(`Only ${bal.available} day(s) of ${bal.name} available`);
    if (bal.paid && !bal.carry_forward) {
      const per = {}; reqDays.forEach(d => { per[d.slice(0, 7)] = (per[d.slice(0, 7)] || 0) + 1; });
      for (const [m, c] of Object.entries(per))
        if ((bal.usedByMonth[m] || 0) + c > bal.days_per_month) throw bad(`${bal.name} limit for ${m} is ${bal.days_per_month} day(s) (unused days lapse at month end)`);
    }
    return (await tq('INSERT INTO leaves(employee_id,from_date,to_date,reason,leave_type_id) VALUES($1,$2,$3,$4,$5) RETURNING *', [req.user.id, from_date, to_date, reason, bal.id]))[0];
  }, 'leave:' + req.user.id));
}));
app.get('/api/leaves/me', auth(), wrap(async (req, res) =>
  res.json(await q("SELECT l.id,l.reason,l.status,t.name AS type,to_char(l.from_date,'YYYY-MM-DD') AS from_date,to_char(l.to_date,'YYYY-MM-DD') AS to_date FROM leaves l LEFT JOIN leave_types t ON t.id=l.leave_type_id WHERE l.employee_id=$1 ORDER BY l.from_date DESC", [req.user.id]))));
app.get('/api/leaves', auth(['admin', 'hr', 'manager']), wrap(async (_, res) =>
  res.json(await q("SELECT l.id,e.name,to_char(l.from_date,'YYYY-MM-DD') AS from_date,to_char(l.to_date,'YYYY-MM-DD') AS to_date,l.reason,l.status,t.name AS type FROM leaves l JOIN employees e ON e.id=l.employee_id LEFT JOIN leave_types t ON t.id=l.leave_type_id ORDER BY l.id DESC"))));
app.put('/api/leaves/:id', auth(['admin', 'hr', 'manager']), wrap(async (req, res) => {
  if (!['approved', 'rejected'].includes(req.body.status)) return res.status(400).json({ error: 'Invalid status' });
  const r = await q("UPDATE leaves SET status=$1 WHERE id=$2 AND status='pending' RETURNING *", [req.body.status, req.params.id]);
  if (!r.length) { // nothing changed: either it does not exist, or someone else already decided it
    const [cur] = await q('SELECT status FROM leaves WHERE id=$1', [req.params.id]);
    return res.status(cur ? 409 : 404).json({ error: cur ? `Already ${cur.status} by someone else` : 'Leave request not found' });
  }
  res.json(r[0]);
}));

// ---- Salary structure & payroll ----
app.get('/api/salary/:id', auth(['admin', 'hr']), wrap(async (req, res) =>
  res.json((await q('SELECT * FROM salary_structure WHERE employee_id=$1', [req.params.id]))[0] || {})));
app.put('/api/salary/:id', auth(['admin', 'hr']), wrap(async (req, res) => {
  const b = req.body;
  res.json((await q(`INSERT INTO salary_structure(employee_id,basic,hra,allowances,pf_applicable,esi_applicable,professional_tax,tds)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (employee_id) DO UPDATE SET
    basic=$2,hra=$3,allowances=$4,pf_applicable=$5,esi_applicable=$6,professional_tax=$7,tds=$8 RETURNING *`,
    [req.params.id, b.basic || 0, b.hra || 0, b.allowances || 0, !!b.pf_applicable, !!b.esi_applicable, b.professional_tax || 0, b.tds || 0]))[0]);
}));

const r2 = n => Math.round(n * 100) / 100;
// Rules: weekly offs (Sunday + Saturdays per policy) and company holidays are paid. Paid days = offs + holidays + days present + approved-leave days.
// PF = 12% of earned basic (basic capped at 15,000). ESI = 0.75% of gross if gross <= 21,000. PT and TDS are fixed monthly amounts from the salary structure.
async function runPayroll(month, rq = q) {
  const [y, m] = month.split('-').map(Number), dim = new Date(y, m, 0).getDate();
  const iso = d => d.toISOString().slice(0, 10);
  const days = [...Array(dim)].map((_, i) => new Date(Date.UTC(y, m - 1, i + 1)));
  const pol = ((await rq("SELECT value FROM settings WHERE key='saturday_policy'"))[0] || {}).value || 'working';
  const hol = (await rq("SELECT to_char(holiday_date,'YYYY-MM-DD') d FROM holidays WHERE to_char(holiday_date,'YYYY-MM')=$1", [month])).map(x => x.d);
  const offs = days.filter(d => {
    const w = d.getUTCDay();
    if (w === 0) return true;
    if (w === 6 && pol === 'all_off') return true;
    if (w === 6 && pol === 'second_fourth_off') { const n = Math.ceil(d.getUTCDate() / 7); return n === 2 || n === 4; }
    return false;
  }).map(iso).concat(hol);
  const emps = await rq("SELECT e.id,s.* FROM employees e JOIN salary_structure s ON s.employee_id=e.id WHERE e.active");
  const out = [];
  for (const e of emps) {
    const att = (await rq("SELECT to_char(work_date,'YYYY-MM-DD') d FROM attendance WHERE employee_id=$1 AND check_in_at IS NOT NULL AND to_char(work_date,'YYYY-MM')=$2", [e.id, month])).map(r => r.d);
    const lv = await rq("SELECT to_char(l.from_date,'YYYY-MM-DD') f,to_char(l.to_date,'YYYY-MM-DD') t FROM leaves l LEFT JOIN leave_types lt ON lt.id=l.leave_type_id WHERE l.employee_id=$1 AND l.status='approved' AND COALESCE(lt.paid,true)", [e.id]);
    const paid = new Set(offs); att.forEach(d => paid.add(d));
    days.map(iso).forEach(d => { if (lv.some(l => d >= l.f && d <= l.t)) paid.add(d); });
    const f = paid.size / dim;
    const basic = r2(e.basic * f), hra = r2(e.hra * f), allow = r2(e.allowances * f), gross = r2(basic + hra + allow);
    const pf = e.pf_applicable ? r2(Math.min(basic, 15000) * 0.12) : 0;
    const esi = e.esi_applicable && gross <= 21000 ? r2(gross * 0.0075) : 0;
    const pt = +e.professional_tax, tds = +e.tds;
    const adj = await rq('SELECT adj_type, COALESCE(SUM(amount),0) AS s FROM m_adjustments WHERE employee_id=$1 AND month=$2 GROUP BY adj_type', [e.id, month]);
    const bonus = r2(adj.filter(a => a.adj_type !== 'Deduction').reduce((t, a) => t + +a.s, 0));
    const other = r2(adj.filter(a => a.adj_type === 'Deduction').reduce((t, a) => t + +a.s, 0));
    const net = r2(gross + bonus - pf - esi - pt - tds - other);
    out.push((await rq(`INSERT INTO payslips(employee_id,month,month_days,paid_days,basic,hra,allowances,gross,pf,esi,professional_tax,tds,net,bonus,other_deductions)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT (employee_id,month) DO UPDATE SET
      month_days=$3,paid_days=$4,basic=$5,hra=$6,allowances=$7,gross=$8,pf=$9,esi=$10,professional_tax=$11,tds=$12,net=$13,bonus=$14,other_deductions=$15,generated_at=now() RETURNING *`,
      [e.id, month, dim, paid.size, basic, hra, allow, gross, pf, esi, pt, tds, net, bonus, other]))[0]);
  }
  return out;
}
app.post('/api/payroll/run', auth(['admin', 'hr']), wrap(async (req, res) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(req.body.month || '')) return res.status(400).json({ error: 'Month must be YYYY-MM' });
  res.json(await tx(tq => runPayroll(req.body.month, tq), 'payroll:' + req.body.month)); // two people pressing Generate together run sequentially
}));
app.get('/api/payroll', auth(['admin', 'hr']), wrap(async (req, res) =>
  res.json(await q('SELECT p.*,e.name,e.emp_code FROM payslips p JOIN employees e ON e.id=p.employee_id WHERE p.month=$1 ORDER BY e.name', [req.query.month]))));
app.get('/api/payslips/me', auth(), wrap(async (req, res) =>
  res.json(await q('SELECT * FROM payslips WHERE employee_id=$1 ORDER BY month DESC', [req.user.id]))));
app.get('/api/payslip/:id', auth(), wrap(async (req, res) => {
  const [p] = await q('SELECT p.*,e.name,e.emp_code,e.department,e.designation FROM payslips p JOIN employees e ON e.id=p.employee_id WHERE p.id=$1', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Not found' });
  if (p.employee_id !== req.user.id && !['admin', 'hr'].includes(req.user.role)) return res.status(403).json({ error: 'Not allowed' });
  res.json(p);
}));


// ---- Profile (own details + photo) and the counts shown on the app's Home tiles ----
const photoUrl = async key => {
  if (!key) return null;
  if (LOCAL) return '/uploads/' + key + '?sig=' + jwt.sign({ k: key }, process.env.JWT_SECRET, { expiresIn: '1h' });
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }), { expiresIn: 3600 });
};
async function getProfile(id) {
  const [e] = await q(`SELECT e.id,e.emp_code,e.name,e.email,e.phone,e.role,e.department,e.designation,e.is_field_staff,e.status,e.is_owner,
      COALESCE(e.join_date,(e.created_at AT TIME ZONE 'Asia/Kolkata')::date)::text AS join_date, e.emergency_name,e.emergency_phone,e.bank_name,e.bank_account,e.ifsc,e.photo_key,
      o.name AS office, m.name AS manager_name, sh.name AS shift_name, to_char(sh.start_time,'HH24:MI') AS shift_start, to_char(sh.end_time,'HH24:MI') AS shift_end
    FROM employees e LEFT JOIN offices o ON o.id=e.office_id LEFT JOIN employees m ON m.id=e.reporting_manager_id LEFT JOIN m_shifts sh ON sh.id=COALESCE(e.shift_id,(SELECT min(id) FROM m_shifts)) WHERE e.id=$1`, [id]);
  if (!e) throw bad('Employee not found', 404);
  const acc = e.bank_account ? String(e.bank_account) : '';
  const out = { ...e, bank_account: acc ? 'XXXX' + acc.slice(-4) : null, photo_url: await photoUrl(e.photo_key) };
  delete out.photo_key; return out;
}
app.get('/api/profile', auth(), wrap(async (req, res) => res.json(await getProfile(req.user.id))));
app.put('/api/profile', auth(), wrap(async (req, res) => {
  const b = req.body, clean = v => (v === undefined ? null : String(v).trim().slice(0, 100));
  if (b.phone && !/^[0-9+\-\s]{7,20}$/.test(String(b.phone))) throw bad('Enter a valid phone number');
  if (b.emergency_phone && !/^[0-9+\-\s]{7,20}$/.test(String(b.emergency_phone))) throw bad('Enter a valid emergency phone number');
  await q('UPDATE employees SET phone=COALESCE($1,phone), emergency_name=COALESCE($2,emergency_name), emergency_phone=COALESCE($3,emergency_phone) WHERE id=$4',
    [clean(b.phone), clean(b.emergency_name), clean(b.emergency_phone), req.user.id]);
  res.json(await getProfile(req.user.id));
}));
app.post('/api/profile/photo', auth(), upload.single('photo'), wrap(async (req, res) => {
  if (!req.file) throw bad('Choose a photo first');
  if (!/^image\//.test(req.file.mimetype || '')) throw bad('Only image files are allowed');
  const key = `profiles/${req.user.id}/${Date.now()}.jpg`;
  if (LOCAL) { const p = path.join('uploads', key); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, req.file.buffer); }
  else await s3.send(new PutObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key, Body: req.file.buffer, ContentType: req.file.mimetype }));
  await q('UPDATE employees SET photo_key=$1 WHERE id=$2', [key, req.user.id]);
  res.json({ photo_url: await photoUrl(key) });
}));
app.get('/api/home/counts', auth(), wrap(async (req, res) => {
  const one = async (sql, p) => +(await q(sql, p))[0].c;
  let percent = null; try { percent = (await monthAttendance(req.user.id, monthNow())).summary.percent; } catch (e) { console.error('home counts attendance:', e.message); }
  res.json({ modules: await generic.counts(req.user), attendance_percent: percent,
    leave: await one("SELECT (SELECT count(*) FROM leaves WHERE employee_id=$1 AND status='pending') + (SELECT count(*) FROM wfh_requests WHERE employee_id=$1 AND status='pending') c", [req.user.id]),
    payslips: await one('SELECT count(*) c FROM payslips WHERE employee_id=$1', [req.user.id]) });
}));

// ---- First run: admin user ----
(async () => {
  await generic.ensureSchema();
  const [{ count }] = await q('SELECT count(*) FROM employees');
  // Keep the main admin's email synced with ADMIN_EMAIL in .env (password stays untouched).
  const wantEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (wantEmail) {
    const [owner] = await q('SELECT id, email FROM employees WHERE is_owner ORDER BY id LIMIT 1');
    if (owner && owner.email.toLowerCase() !== wantEmail) {
      const [clash] = await q('SELECT id FROM employees WHERE lower(email)=$1 AND id<>$2', [wantEmail, owner.id]);
      if (clash) console.warn('ADMIN_EMAIL', wantEmail, 'is already used by another employee; main admin email not changed');
      else { await q('UPDATE employees SET email=$1 WHERE id=$2', [wantEmail, owner.id]); console.log('Main admin email changed to', wantEmail); }
    }
  }
  if (+count === 0) {
    await q("INSERT INTO employees(emp_code,name,email,password_hash,role,office_id,is_owner) VALUES('ADM001','Admin',$1,$2,'admin',1,true)",
      [process.env.ADMIN_EMAIL, await bcrypt.hash(process.env.ADMIN_PASSWORD, 10)]);
    console.log('Admin created:', process.env.ADMIN_EMAIL);
  }
  app.listen(process.env.PORT || 3000, () => console.log('HRMS running'));
})();
