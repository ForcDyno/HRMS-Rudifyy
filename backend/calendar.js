// Shared date helpers: weekly offs, holidays and "today". Used by the server, the dashboard and the monthly attendance API.
module.exports = q => {
  const isoDay = d => d.toISOString().slice(0, 10);
  const eachDay = (f, t) => { const out = []; for (let d = new Date(f + 'T00:00:00Z'), e = new Date(t + 'T00:00:00Z'); d <= e && out.length < 366; d.setUTCDate(d.getUTCDate() + 1)) out.push(isoDay(d)); return out; };
  // holidays: Map(date -> name). pol: saturday policy.
  async function offCtx(rq = q) {
    const pol = ((await rq("SELECT value FROM settings WHERE key='saturday_policy'"))[0] || {}).value || 'working';
    const rows = await rq("SELECT to_char(holiday_date,'YYYY-MM-DD') d, name FROM holidays");
    const holNames = new Map(rows.map(x => [x.d, x.name]));
    return { pol, hol: new Set(holNames.keys()), holNames };
  }
  const isOff = (ds, { pol, hol }) => {
    const d = new Date(ds + 'T00:00:00Z'), w = d.getUTCDay();
    if (w === 0 || hol.has(ds)) return true;
    if (w === 6 && pol === 'all_off') return true;
    if (w === 6 && pol === 'second_fourth_off') { const n = Math.ceil(d.getUTCDate() / 7); return n === 2 || n === 4; }
    return false;
  };
  // The server runs in Asia/Kolkata (see TZ in server.js), so these are the company's local dates.
  const todayStr = () => { const n = new Date(), p = x => String(x).padStart(2, '0'); return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}`; };
  const monthNow = () => todayStr().slice(0, 7);
  return { isoDay, eachDay, offCtx, isOff, todayStr, monthNow };
};
