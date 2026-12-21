// Shared layout: icon sidebar + top bar for every page, plus a badge() helper.
// Add <link rel="stylesheet" href="/ui.css"> in <head> and <script src="/shell.js"></script> at the end of <body>.
(function () {
  var T = localStorage.t || '', role = '';
  try { role = JSON.parse(atob(T.split('.')[1])).role || ''; } catch (e) {}
  var I = { // simple line icons (24x24)
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17.5 14c2.6 0 4 1.7 4 4"/>',
    building: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 8h2M13 8h2M9 12h2M13 12h2M10 21v-4h4v4"/>',
    list: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 9l1.5 1.5L12 8M8 15l1.5 1.5L12 14M14.5 9.5H17M14.5 15.5H17"/>',
    exit: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M15 8l4 4-4 4M19 12H9"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18"/>',
    userplus: '<circle cx="10" cy="8" r="3.5"/><path d="M3 20c0-3.6 3-6 7-6s7 2.4 7 6M19 8v6M16 11h6"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5"/>',
    tasks: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12l2.5 2.5L16 9.5"/>',
    box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    door: '<path d="M6 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17"/><path d="M3 21h18M13 12v.5"/>',
    mega: '<path d="M3 11v3l12 5V6z"/><path d="M15 9a3 3 0 0 1 0 6M6 15l1 5h3l-1-4"/>',
    buoy: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M5.6 5.6l3.9 3.9M14.5 14.5l3.9 3.9M18.4 5.6l-3.9 3.9M9.5 14.5l-3.9 3.9"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5L15.5 10"/>'
  };
  window.hrIcon = function (n) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (I[n] || I.grid) + '</svg>'; };
  var groups = [
    ['', [['/dashboard.html', 'Dashboard', 'grid'], ['/today.html', 'Today\'s attendance', 'users'], ['/?view=att', 'Attendance and payroll', 'clock'], ['/profile.html', 'My profile', 'user']]],
    ['People', [['/staff.html', 'Employees', 'users'], ['/module.html?m=departments', 'Departments', 'building'], ['/module.html?m=checklists', 'Onboarding and offboarding', 'list'], ['/module.html?m=resignations', 'Resignations', 'exit']]],
    ['Time and leave', [['/module.html?m=shifts', 'Shifts', 'clock'], ['/policy.html', 'Leave and WFH', 'calendar'], ['/settings.html', 'Holidays and weekly off', 'sun'], ['/reports.html', 'Attendance report', 'chart']]],
    ['Pay', [['/module.html?m=adjustments', 'Bonus and overtime', 'wallet'], ['/module.html?m=expenses', 'Expenses', 'receipt']]],
    ['Hiring', [['/module.html?m=jobs', 'Job postings', 'briefcase'], ['/module.html?m=candidates', 'Candidates', 'userplus']]],
    ['Company', [['/module.html?m=announcements', 'Announcements', 'mega'], ['/module.html?m=helpdesk', 'Helpdesk', 'buoy'], ['/letter.html', 'Letters', 'mail']].concat(role === 'admin' ? [['/access.html', 'Access and roles', 'shield']] : [])]
  ];
  // Employees only get their own portal: Dashboard + their sections in the sidebar, and admin URLs send them back to Dashboard.
  if (role === 'employee') {
    groups = [
      ['', [['/me.html', 'Dashboard', 'grid'], ['/profile.html', 'My profile', 'user']]],
      ['My portal', [['/me.html#att', 'Attendance', 'clock'], ['/me.html#lv', 'Leaves', 'calendar'], ['/me.html#wfh', 'Work from home', 'sun'], ['/me.html#hol', 'Holidays', 'star'], ['/me.html#pay', 'Payslips', 'wallet']]],
      ['More', [['/module.html?m=expenses', 'My expenses', 'receipt'], ['/module.html?m=checklists', 'Onboarding docs', 'list'], ['/module.html?m=helpdesk', 'Helpdesk', 'buoy'], ['/module.html?m=announcements', 'Announcements', 'mega']]]
    ];
    var ok = { '/me.html': 1, '/profile.html': 1, '/payslip.html': 1 }, mm = /[?&]m=(expenses|checklists|helpdesk|announcements)(&|$)/.test(location.search);
    var p0 = location.pathname.replace(/index\.html$/, '') || '/';
    if (!ok[p0] && !(p0 === '/module.html' && mm)) { location.replace('/me.html'); return; }
  } else if (T) groups[0][1].splice(3, 0, ['/me.html', 'My attendance and leaves', 'calendar']);
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  window.badge = function (v, mod) {
    if (v == null || v === '') return '';
    var s = String(v), c = 'b-n';
    if (/^(approved|paid|resolved|done|achieved|accepted|joined|selected|available|active)$/i.test(s)) c = 'b-ok';
    else if (/^(pending|pending manager|pending hr|in progress|to do|applied|shortlisted|interview scheduled|not started|under repair|medium)$/i.test(s)) c = 'b-warn';
    else if (/^(rejected|closed|retired|terminated|deactivated|high)$/i.test(s)) c = 'b-bad';
    else if (/^open$/i.test(s)) c = mod === 'helpdesk' ? 'b-warn' : 'b-ok';
    return '<span class="badge ' + c + '">' + esc(s) + '</span>';
  };
  var path = location.pathname.replace(/index\.html$/, '') || '/', here = path + location.search;
  var isOn = function (href) {
    var h = location.hash || '';
    if (href.indexOf('#') >= 0) return path + h === href;
    if (role === 'employee' && href === '/me.html') return path === '/me.html' && (!h || h === '#dash');
    if (href === '/?view=att') return path === '/';
    return href === '/' ? path === '/' : here === href || (href.indexOf('?') < 0 && path === href);
  };
  var homeHref = !T ? '/' : (role === 'employee' ? '/me.html' : '/dashboard.html');
  var body = document.body, wrap = document.createElement('div');
  wrap.className = 'shell' + (!T && path === '/' ? ' nologin' : '');
  var side = document.createElement('aside'); side.className = 'side';
  side.innerHTML = '<a class="brand" href="' + homeHref + '"><span class="logo"><img src="/brand/logo-mark.png" alt="R"></span><span><b>Rudifyy</b><small>HRMS</small></span></a>' + groups.map(function (g) {
    return (g[0] ? '<div class="grp">' + g[0] + '</div>' : '') + g[1].map(function (l) {
      return '<a href="' + l[0] + '"' + (isOn(l[0]) ? ' class="on"' : '') + '>' + hrIcon(l[2]) + '<span>' + l[1] + '</span></a>';
    }).join('');
  }).join('');
  var syncSide = function () { side.querySelectorAll('a').forEach(function (a) { a.classList.toggle('on', isOn(a.getAttribute('href'))); }); };
  window.addEventListener('hashchange', syncSide);
  var sideBack = document.createElement('div'); sideBack.className = 'side-back';
  var setMenu = function (on) { side.classList.toggle('open', on); sideBack.classList.toggle('open', on); };
  side.addEventListener('click', function (e) { if (e.target.closest('a')) setMenu(false); });
  sideBack.onclick = function () { setMenu(false); };
  var name = ''; try { name = JSON.parse(atob(T.split('.')[1])).name || ''; } catch (e) {}
  var col = document.createElement('div'); col.className = 'body';
  var top = document.createElement('div'); top.className = 'top';
  top.innerHTML = '<div><button class="sec menu-btn" id="shMenu">Menu</button><h1 id="shTitle"></h1></div><div class="right"><a class="me" href="/profile.html" title="My profile"><span class="av" id="shAv">' + esc((name || 'U').charAt(0).toUpperCase()) + '</span><span>' + esc(name) + '</span></a><button class="sec" id="shOut">Log out</button></div>';
  var main = document.createElement('main'); main.className = 'main';
  Array.prototype.slice.call(body.childNodes).forEach(function (n) { if (n.nodeName !== 'SCRIPT') main.appendChild(n); });
  col.appendChild(top); col.appendChild(main); wrap.appendChild(side); wrap.appendChild(sideBack); wrap.appendChild(col);
  body.insertBefore(wrap, body.firstChild);
  // Keep the sidebar where the user was: remember its scroll position between pages and bring the current section into view.
  (function () {
    var KEY = 'hr_side_scroll', save = function () { try { sessionStorage.setItem(KEY, String(side.scrollTop)); } catch (e) {} };
    try { var sv = sessionStorage.getItem(KEY); if (sv !== null) side.scrollTop = +sv; } catch (e) {}
    var on = side.querySelector('a.on');
    if (on) { var sr = side.getBoundingClientRect(), ar = on.getBoundingClientRect();
      if (ar.top < sr.top + 70 || ar.bottom > sr.bottom - 24) side.scrollTop += (ar.top - sr.top) - side.clientHeight / 2 + on.offsetHeight / 2; }
    side.addEventListener('scroll', save); side.addEventListener('click', save); window.addEventListener('pagehide', save);
  })();

  // Profile photo in the top bar (only if the person has one)
  if (T) fetch('/api/profile', { headers: { Authorization: 'Bearer ' + T } }).then(function (r) { return r.json(); }).then(function (p) {
    if (p && p.photo_url) { var av = document.getElementById('shAv'); if (av) av.innerHTML = '<img alt="" src="' + p.photo_url + '">'; }
  }).catch(function () {});
  // Search box on every page: hides table rows and list items that do not match. Pages with their own search box (id="q") are left alone.
  if (T && !document.getElementById('q') && !(path === '/' && !T)) {
    var gs = document.createElement('div'); gs.className = 'gsearch'; gs.innerHTML = '<input type="search" id="shSearch" placeholder="Search this page" autocomplete="off">';
    top.insertBefore(gs, top.querySelector('.right'));
    var inp = gs.firstChild, none = document.createElement('div'), busy = false;
    none.className = 'sx-none sx-hide'; main.insertBefore(none, main.firstChild);
    var run = function () {
      busy = false; var v = inp.value.trim().toLowerCase(), shown = 0, total = 0;
      main.querySelectorAll('table tr, .li, .todo a, .hbar').forEach(function (el) {
        if (el.closest('#login') || el.closest('.hide')) return;
        if (el.tagName === 'TR' && !el.querySelector('td')) return; // header rows stay
        total++; var ok = !v || el.textContent.toLowerCase().indexOf(v) >= 0;
        el.classList.toggle('sx-hide', !ok); if (ok) shown++;
      });
      var msg = 'Nothing on this page matches "' + inp.value.trim() + '".'; if (none.textContent !== msg) none.textContent = msg; none.classList.toggle('sx-hide', !(v && total && !shown));
    };
    var later = function () { if (!busy) { busy = true; requestAnimationFrame(run); } };
    inp.addEventListener('input', later); new MutationObserver(function () { if (inp.value) later(); }).observe(main, { childList: true, subtree: true });
    document.addEventListener('keydown', function (e) { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName)) { e.preventDefault(); inp.focus(); } });
  }
  if (!document.querySelector('link[rel="icon"]')) {
    var fav = document.createElement('link'); fav.rel = 'icon'; fav.type = 'image/png'; fav.href = '/brand/favicon.png';
    document.head.appendChild(fav);
  }

  var h1 = document.getElementById('shTitle'), SUF = ' | Rudifyy HRMS', setTitle = function () {
    var raw = (document.title || 'Rudifyy').replace(SUF, ''); h1.textContent = raw; if (document.title !== raw + SUF) document.title = raw + SUF; };
  setTitle(); var tt = document.querySelector('title'); if (tt) new MutationObserver(setTitle).observe(tt, { childList: true });
  document.getElementById('shMenu').onclick = function () { setMenu(!side.classList.contains('open')); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setMenu(false); });
  document.getElementById('shOut').onclick = function () { localStorage.removeItem('t'); location.href = '/'; };
  if (!T && path === '/') setInterval(function () {
    if (localStorage.t) {
      var r2 = ''; try { r2 = JSON.parse(atob(localStorage.t.split('.')[1])).role || ''; } catch (e) {}
      location.href = r2 === 'employee' ? '/me.html' : '/dashboard.html';
    }
  }, 1000); // redirect once after login
})();
