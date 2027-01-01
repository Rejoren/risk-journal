// 帳號列、同步流程與衝突處理。資料本身由 index.html 的 window.App 管理。
import config from './firebase-config.js';

const App = window.App, $ = id => document.getElementById(id), USER = 'risklog.user';
const metaKey = u => 'risklog.sync:' + u, bakKey = u => 'risklog.bak:' + u, skipKey = u => 'risklog.skip:' + u;
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const el = (tag, text, cls) => { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n; };
const button = (text, f, cls) => { const b = el('button', text, cls); b.onclick = f; return b; };
const hash = s => { let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = a * 33 ^ c; b = b * 31 ^ c; } return s.length + '.' + (a >>> 0) + '.' + (b >>> 0); };
const current = () => JSON.stringify(App.payload());
// hash：整包資料；mine：使用者自己輸入的部分。只有 mine 變了才算修改，自動更新的收盤價不會造成衝突
const stamp = (rev, cur = current()) => ({rev, hash: hash(cur), mine: hash(App.mine())});

let G = null, user = read(USER), status = '', conflict = null, timer = 0, running = null, again = false, note = '';

function draw() {
  const box = $('acct');
  if (!config) { box.replaceChildren(); return; }
  if (user) {
    const who = el('div', '', 'who');
    who.append(el('b', user.name), el('span', status || ' '));
    box.replaceChildren(el('span', [...user.name][0].toUpperCase(), 'ava'), who, button('登出', logout, 'small'));
  }
  else { const b = button('使用 Google 登入', login, 'pri small'); b.disabled = !G; box.replaceChildren(b); }
  const out = [];
  if (note) out.push(el('div', note, 'note'));
  if (user && conflict) out.push(panel('這台和雲端都有新的修改，請選擇要保留哪一份。另一份會先保存，可從下方復原。',
    [['用雲端的（' + conflict.trades + ' 筆交易）', () => resolve(false)], ['用這台的（' + App.trades.length + ' 筆交易）', () => resolve(true)]]));
  else if (user) {
    const g = App.guest(), ready = read(metaKey(user.uid));
    if (g && ready && !read(skipKey(user.uid))) out.push(panel('這台有 ' + g.T.length + ' 筆未登入時的交易紀錄，要搬進「' + user.name + '」的帳號嗎？' + (App.trades.length ? '會加在帳號原有的紀錄後面。' : ''),
      [['搬進帳號', () => { App.absorb(g); localStorage.removeItem(App.keyFor('')); draw(); }], ['不要', () => { write(skipKey(user.uid), 1); draw(); }]]));
    if (read(bakKey(user.uid))) out.push(panel('已保留上次被取代的版本。',
      [['換回那一版', () => { const old = read(bakKey(user.uid)); write(bakKey(user.uid), App.payload()); App.replace(old); draw(); }], ['不需要了', () => { localStorage.removeItem(bakKey(user.uid)); draw(); }]]));
  }
  $('cloud').replaceChildren(...out);
}
function panel(text, buttons) {
  const d = el('div', text, 'note'), row = el('div', '', 'row');
  row.append(...buttons.map(([t, f]) => button(t, f)));
  d.append(row);
  return d;
}
const say = s => { status = s; draw(); };

/* 一次只跑一個同步；進行中又有變動，結束後再跑一次 */
function sync() {
  if (running) { again = true; return running; }
  return running = once().finally(() => { running = null; if (again) { again = false; sync(); } else if (!conflict) App.prices(); });
}
async function once() {
  if (!G || !user || conflict) return;
  const id = user.uid;
  if (!navigator.onLine) return say('離線，連線後同步');
  say('同步中');
  try {
    const remote = await G.pull(id);
    if (user?.uid !== id) return;
    const cur = current(), meta = read(metaKey(id)), base = meta?.rev || 0;
    const dirty = meta ? hash(cur) !== meta.hash || (!remote && base > 0) : App.trades.length > 0;
    const touched = meta && 'mine' in meta ? hash(App.mine()) !== meta.mine : dirty;
    if (remote && remote.rev !== base && remote.data !== cur) {
      const data = JSON.parse(remote.data);
      if (!App.validData(data)) throw new Error('bad data');
      if (touched && App.mine(data) !== App.mine()) { conflict = {rev: remote.rev, data, trades: data.T.length}; return say('等你選擇'); }
      take(id, data, remote.rev);
    } else if (remote && remote.data === cur) write(metaKey(id), stamp(remote.rev, cur));
    else if (dirty) {
      if (new Blob([cur]).size > 1000000) return say('資料太大，無法同步');
      const mark = stamp(0, cur);
      mark.rev = await G.push(id, remote?.rev || 0, cur);
      write(metaKey(id), mark);
    } else if (!meta) write(metaKey(id), stamp(0, cur));
    if (user?.uid === id) say('已同步');
  } catch (e) {
    if (user?.uid !== id) return;
    if (e.conflict) { again = true; return; }
    console.error(e);
    clearTimeout(timer);
    timer = setTimeout(sync, 60000);
    say(!navigator.onLine || e.code === 'unavailable' ? '離線，連線後同步' : e.code === 'permission-denied' ? '沒有雲端權限，尚未同步' : '同步失敗，稍後重試');
  }
}
function take(id, data, rev) {
  App.replace(data);
  write(metaKey(id), stamp(rev));
}
function resolve(mine) {
  const c = conflict, id = user.uid;
  conflict = null;
  write(bakKey(id), mine ? c.data : App.payload());
  if (mine) write(metaKey(id), {rev: c.rev, hash: '', mine: ''});
  else take(id, c.data, c.rev);
  draw();
  sync();
}
const unsynced = () => !!user && (!!conflict || hash(current()) !== read(metaKey(user.uid))?.hash);

async function login() {
  note = '';
  if (/Line\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent)) { note = 'Google 不允許在 LINE、Facebook 等 App 內登入，請改用 Safari 或 Chrome 開啟本頁。'; return draw(); }
  try { await G.signIn(); }
  catch (e) {
    if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) return;
    console.error(e);
    note = {'auth/popup-blocked': '登入視窗被瀏覽器擋住，請允許彈出視窗後再試。', 'auth/network-request-failed': '連不上網路，請稍後再試。',
      'auth/unauthorized-domain': '這個網址還沒加進 Firebase 的授權網域。'}[e.code] || '登入失敗，請再試一次。（' + (e.code || e.message) + '）';
    draw();
  }
}
let sure = false;
async function logout() {
  clearTimeout(timer);
  await sync();
  if (unsynced() && !sure) {
    sure = true; note = '還有修改沒同步。登出後會留在這台，下次用同一個帳號登入時再同步。確定的話再按一次登出。';
    return draw();
  }
  const id = user.uid, keep = unsynced();
  sure = false; note = '';
  try { await G.signOut(); } catch (e) { note = '登出失敗，請再試一次。'; return draw(); }
  leave();
  // 已同步的帳號資料不留在這台
  if (!keep) for (const k of [App.keyFor(id), metaKey(id), bakKey(id)]) localStorage.removeItem(k);
}
function leave() {
  if (!user) return;
  user = null; conflict = null; status = '';
  localStorage.removeItem(USER);
  App.use('');
  App.prices();
  draw();
}
async function onUser(u) {
  if (!u) return leave();
  note = '';
  const changed = App.uid !== u.uid;
  user = u; write(USER, u);
  if (changed) { conflict = null; App.use(u.uid); App.openTab(2); }
  draw();
  await sync();
}

window.onAppSave = () => {
  if (!user || !G) return;
  sure = false;
  clearTimeout(timer);
  timer = setTimeout(() => { if (user && unsynced()) sync(); }, 1500);
};
addEventListener('online', sync);
addEventListener('offline', () => user && say('離線，連線後同步'));
document.addEventListener('visibilitychange', () => { if (user) { clearTimeout(timer); sync(); } });

draw();
if (config) {
  try { G = (await import('./google.js')).default(config); draw(); G.onUser(onUser); }
  catch (e) { console.error(e); if (user) { say('離線，連線後同步'); App.prices(); } else { note = '登入功能載入失敗，請確認網路後重新整理。'; draw(); } }
}
