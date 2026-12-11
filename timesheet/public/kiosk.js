import { api, t, esc, getLang, setLang, locale, fmtTime, fmtDur, initials, colorFor } from './common.js';

const app = document.getElementById('app');
const ICON = {
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>',
  badge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17c.5-2 2-3 3.5-3s3 1 3.5 3M15 9h3M15 13h3"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
};

let state = { company: 'Timesheet', employees: [], visitors: [] };
let view = { name: 'home' };
let idleTimer, doneTimer, clockTimer;

async function refresh() { state = await api('/api/kiosk/state'); }

/* Any touch resets the "back to home after 45 s" timer; the home screen refreshes itself every 20 s. */
function armIdle() {
  clearTimeout(idleTimer);
  if (view.name !== 'home') idleTimer = setTimeout(() => go('home'), 45_000);
}
['pointerdown', 'keydown'].forEach((e) => addEventListener(e, armIdle, { passive: true }));
setInterval(() => { if (view.name === 'home') go('home', {}, true); }, 20_000);

async function go(name, extra = {}, quiet = false) {
  clearTimeout(doneTimer); clearInterval(clockTimer);
  view = { name, ...extra };
  try { await refresh(); } catch { /* offline: keep the last known data */ }
  render();
  armIdle();
}

function shell(inner, { back = true, title = '' } = {}) {
  const emp = state.employees.filter((e) => e.since).length;
  app.innerHTML = `
    <div class="topbar">
      <div class="brand"><div class="logo">${ICON.clock}</div><span>${esc(state.company)}</span></div>
      <div style="display:flex;gap:10px;align-items:center">
        <button class="pill" id="lang">${getLang() === 'fr' ? 'English' : 'Français'}</button>
      </div>
    </div>
    <div class="stage">${inner}</div>
    <div class="foot">${emp + state.visitors.length ? `${emp} ${t('employees').toLowerCase()} · ${state.visitors.length} ${t('visitors').toLowerCase()} ${t('onSite')} · ` : ''}<a href="/admin">${t('admin')}</a></div>`;
  document.getElementById('lang').onclick = () => { setLang(getLang() === 'fr' ? 'en' : 'fr'); render(); };
}

const backBtn = `<button class="btn" data-go="home">← ${t('back')}</button>`;
function bindNav() { app.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go))); }

function render() {
  ({ home: renderHome, employee: renderEmployees, confirm: renderConfirm, visitor: renderVisitor, done: renderDone }[view.name])();
  bindNav();
}

function renderHome() {
  shell(`
    <div class="clock"><div class="time" id="time"></div><div class="date" id="date"></div></div>
    <div class="choose">
      <button class="tile emp" data-go="employee">${ICON.user}<div><h2>${t('tileEmpTitle')}</h2><p>${t('tileEmpSub')}</p></div></button>
      <button class="tile vis" data-go="visitor">${ICON.badge}<div><h2>${t('tileVisTitle')}</h2><p>${t('tileVisSub')}</p></div></button>
    </div>`);
  const tick = () => {
    const d = new Date();
    document.getElementById('time').textContent = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    document.getElementById('date').textContent = d.toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' });
  };
  tick(); clockTimer = setInterval(tick, 10_000);
}

function renderEmployees() {
  const q = (view.q || '').toLowerCase();
  shell(`
    <div class="head">${backBtn}<h2>${t('whoAreYou')}</h2><input class="search" id="q" placeholder="${esc(t('search'))}" value="${esc(view.q || '')}" autocomplete="off"></div>
    <div class="people" id="people"></div>`);
  const list = document.getElementById('people');
  const draw = () => {
    const f = document.getElementById('q').value.toLowerCase();
    const rows = state.employees.filter((e) => e.name.toLowerCase().includes(f));
    list.innerHTML = rows.map((e) => `
      <button class="person" data-id="${e.id}">
        <span class="avatar" style="background:${colorFor(e.name)}">${esc(initials(e.name))}</span>
        <span class="name">${esc(e.name)}<small>${e.since ? t('since', { time: fmtTime(e.since) }) : t('notIn')}</small></span>
        ${e.since ? '<span class="dot"></span>' : ''}
      </button>`).join('') || `<div class="empty" style="grid-column:1/-1">${state.employees.length ? t('noMatch') : t('noEmployees')}</div>`;
    list.querySelectorAll('.person').forEach((b) => (b.onclick = () => go('confirm', { id: Number(b.dataset.id) })));
  };
  const input = document.getElementById('q');
  input.oninput = () => { view.q = input.value; draw(); };
  draw();
}

function renderConfirm() {
  const e = state.employees.find((x) => x.id === view.id);
  if (!e) return go('employee');
  const checkingOut = !!e.since;
  shell(`
    <div class="confirm">
      <span class="avatar" style="background:${colorFor(e.name)}">${esc(initials(e.name))}</span>
      <h2>${t('hello', { name: esc(e.name.split(' ')[0]) })}</h2>
      <p>${checkingOut ? t('since', { time: fmtTime(e.since) }) : t('tapToConfirm')}</p>
      <div id="err"></div>
      <button class="btn big ${checkingOut ? 'out' : 'in'}" id="act" style="width:100%">${checkingOut ? t('checkOut') : t('checkIn')}</button>
      <button class="btn" data-go="employee">${t('cancel')}</button>
    </div>`);
  const btn = document.getElementById('act');
  btn.onclick = async () => {
    btn.disabled = true;
    try { go('done', { result: await api('/api/kiosk/employee', 'POST', { id: e.id }), who: 'employee' }); }
    catch (err) { document.getElementById('err').innerHTML = `<div class="error">${esc(err.message)}</div>`; btn.disabled = false; }
  };
}

function renderVisitor() {
  const tab = view.tab || 'in';
  const body = tab === 'in' ? `
    <form class="form" id="vf" autocomplete="off">
      <label class="field"><span>${t('yourName')}</span><input name="name" required maxlength="80" autocapitalize="words"></label>
      <label class="field"><span>${t('company')}</span><input name="company" required maxlength="80" autocapitalize="words"></label>
      <label class="field"><span>${t('whoVisit')}</span><input name="host" required maxlength="80" autocapitalize="words"></label>
      <div id="err"></div>
      <button class="btn big in" type="submit">${t('signIn')}</button>
    </form>` : `
    <div class="people">${state.visitors.map((v) => `
      <button class="person" data-id="${v.id}">
        <span class="avatar" style="background:${colorFor(v.name)}">${esc(initials(v.name))}</span>
        <span class="name">${esc(v.name)}<small>${esc(v.company)} · ${fmtTime(v.since)}</small></span>
      </button>`).join('') || `<div class="empty" style="grid-column:1/-1">${t('noVisitors')}</div>`}</div>`;
  shell(`
    <div class="head">${backBtn}<h2>${t('visitor')}</h2></div>
    <div class="tabs"><button data-tab="in" class="${tab === 'in' ? 'on' : ''}">${t('signIn')}</button><button data-tab="out" class="${tab === 'out' ? 'on' : ''}">${t('visitorOut')} (${state.visitors.length})</button></div>
    ${body}`);
  app.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { view.tab = b.dataset.tab; renderVisitor(); bindNav(); armIdle(); }));
  const form = document.getElementById('vf');
  if (form) {
    form.querySelector('input').focus();
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const btn = form.querySelector('button'); btn.disabled = true;
      try { go('done', { result: await api('/api/kiosk/visitor/in', 'POST', Object.fromEntries(new FormData(form))), who: 'visitor', host: form.host.value }); }
      catch (err) { document.getElementById('err').innerHTML = `<div class="error">${esc(err.message)}</div>`; btn.disabled = false; }
    };
  }
  app.querySelectorAll('.person[data-id]').forEach((b) => (b.onclick = async () => {
    try { go('done', { result: await api('/api/kiosk/visitor/out', 'POST', { id: Number(b.dataset.id) }), who: 'visitor' }); }
    catch { go('visitor', { tab: 'out' }); }
  }));
}

function renderDone() {
  const r = view.result;
  const isIn = r.action === 'in';
  const first = r.name.split(' ')[0];
  const title = view.who === 'visitor' && isIn ? t('welcome', { name: esc(first) }) : isIn ? t('youAreIn') : t('youAreOut');
  const sub = isIn ? `${esc(r.name)} · ${fmtTime(r.at)}` : `${t(view.who === 'visitor' ? 'stayed' : 'worked', { dur: fmtDur(r.at - r.since) })} · ${fmtTime(r.at)}`;
  shell(`
    <div class="done">
      <div class="check ${isIn ? 'in' : 'out'}">${ICON.check}</div>
      <h2>${title}</h2>
      <p>${sub}</p>
      <p><strong>${isIn ? t('see') : t('goodbye')}</strong></p>
      <div class="row"><button class="btn" id="undo">${t('undo')}</button><button class="btn primary" data-go="home">OK</button></div>
    </div>`);
  document.getElementById('undo').onclick = async () => {
    try { await api('/api/kiosk/undo', 'POST', { id: r.id, action: r.action }); } catch { /* too late */ }
    go('home');
  };
  doneTimer = setTimeout(() => go('home'), 6000);
}

go('home');
