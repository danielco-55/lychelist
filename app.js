import { firebaseConfig } from './firebase-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/10.14.1/';
const $ = id => document.getElementById(id);
const app = $('app'), ttl = $('ttl'), back = $('back'), syncEl = $('sync');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const SIDE = ['כלה', 'חתן'];
const LAST = 'family-shots-last';
const USER_DOMAIN = 'lychlist.app';
const shownName = em => (em || '').endsWith('@' + USER_DOMAIN) ? em.slice(0, -USER_DOMAIN.length - 1) : em;
const mapUrl = q => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q || '');
const wazeUrl = q => 'https://waze.com/ul?q=' + encodeURIComponent(q || '') + '&navigate=yes';
const kidsTxt = n => n == 1 ? 'ילד אחד' : n + ' ילדים';
const fmtDate = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? m[3] + '.' + m[2] + '.' + m[1].slice(2) : 'ללא תאריך'; };
const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const mkNote = t => ({ id: uid(), text: t || '' });
const blankSide = n => ({ name: n || '', mom: '', dad: '', absent: false, pnote: '', grand: [], sibs: [], extras: [] });
const title = e => { const a = e.sides[0].name.trim(), b = e.sides[1].name.trim(); return a && b ? a + ' ו' + b : (a || b || 'אירוע חדש'); };

let selFolder = null, showArchive = false;
let A, F, auth, db, user = null, events = [], curId = null, tab = 'shoot', hideDone = false, unsub = null, loaded = false, restored = false, fromCache = false;
const pending = {}, timers = {}, busy = {}, again = {};
const cur = () => events.find(x => x.id === curId) || null;

function norm(e) {
  for (const k of ['date', 'venue', 'prep', 'famTime', 'recTime', 'phMain', 'phVideo', 'phFamily']) e[k] = typeof e[k] === 'string' ? e[k] : '';
  e.crewX = (Array.isArray(e.crewX) ? e.crewX : []).map(c => ({ id: c.id || uid(), role: c.role || '', name: c.name || '' }));
  for (const k of ['notes', 'locs']) e[k] = (Array.isArray(e[k]) ? e[k] : []).map(n => ({ id: n.id || uid(), text: n.text || '' }));
  const sides = Array.isArray(e.sides) ? e.sides : [];
  e.sides = [0, 1].map(i => { const s = sides[i] || {}; return Object.assign(blankSide(), s, { grand: s.grand || [], sibs: s.sibs || [], extras: s.extras || [] }); });
  e.custom = Array.isArray(e.custom) ? e.custom : [];
  e.done = e.done && typeof e.done === 'object' ? { ...e.done } : {};
  return e;
}
function newEvent() {
  return { id: F.doc(F.collection(db, 'events')).id, date: '', venue: '', prep: '', famTime: '', recTime: '', notes: [mkNote()], locs: [mkNote()], sides: [blankSide(), blankSide()], custom: [], done: {}, updated: Date.now() };
}
function sample() {
  const e = newEvent();
  Object.assign(e, { date: '2026-12-03', venue: 'לאונרדו אשדוד', prep: 'מתארגנות באותו חדר', famTime: '18:45', recTime: '19:30',
    notes: ['ההורים של תרצה לא מגיעים – ממש לא לתת לזה דגש', 'יש מלא שטויות ברחבה (בובות מתנפחות, קעקועים...)', 'שחר נעזרת במקל הליכה – לתת זמן למנוחה', 'מעדיפות צילומים ספונטניים, אבל מדי פעם כן לביים', 'להתמקד במהלך הערב באחיינים'].map(mkNote) });
  const s = (name, spouse, kids, note) => ({ id: uid(), name, spouse: spouse || '', kids: kids || 0, note: note || '' });
  e.sides[0] = Object.assign(blankSide('תרצה'), { absent: true, pnote: 'לא מגיעים – לא לתת לזה דגש',
    sibs: [s('אחיה', 'חן', 3), s('בניהו', 'ענבר', 2), s('אופק', 'חיים', 1), s('מלי', '', 0, 'רווקה'), s('דסי', 'אליוסף', 1), s('אלישע', '', 0, 'רווק')] });
  e.sides[1] = Object.assign(blankSide('שחר'), { mom: 'אילנה', dad: "אהרל'ה", sibs: [s('ליאור', 'עמית', 2), s('איתן', 'אור', 1)],
    extras: [{ id: uid(), name: 'שני', note: 'אח של אור (הגיס) – להתייחס כבן משפחה' }, { id: uid(), name: 'הדוד שמעון והבת שלו שיר', note: 'ייתכן שיצטרפו לצילומי המשפחות' }] });
  return e;
}

/* ---------- checklist ---------- */
function shots(e) {
  const out = [], C3 = [['with', 'עם הזוג'], ['cpl', 'זוגית'], ['fam', 'משפחתי']];
  const bn = e.sides[0].name.trim() || 'הכלה', gn = e.sides[1].name.trim() || 'החתן';
  out.push({ head: 'החתן והכלה', rows: [
    { k: 'bride', title: bn, sub: 'כלה', ch: [['solo', 'לבד']] },
    { k: 'groom', title: gn, sub: 'חתן', ch: [['solo', 'לבד']] },
    { k: 'couple', title: bn + ' ו' + gn, sub: 'הזוג', ch: [['cpl', 'זוגית']] }] });
  e.sides.forEach((sd, si) => {
    const nm = sd.name.trim() || SIDE[si], rows = [];
    if (sd.absent) rows.push({ info: true, title: 'הורים', sub: sd.pnote || 'לא מגיעים' });
    else if (sd.mom || sd.dad) rows.push({ k: si + ':par', title: 'הורים', sub: [sd.mom, sd.dad].filter(Boolean).join(' ו'), note: sd.pnote, ch: C3 });
    sd.sibs.forEach(b => {
      const sub = [b.spouse ? '+ ' + b.spouse : '', b.kids > 0 ? kidsTxt(b.kids) : ''].filter(Boolean).join(' · ');
      rows.push({ k: si + ':s:' + b.id, title: b.name || 'אח/אחות', sub, note: b.note, ch: C3 });
    });
    if (sd.sibs.length > 1) rows.push({ k: si + ':allsib', title: 'כל האחים', sub: 'האחים של ' + nm, ch: [['t', 'עם הזוג'], ['sp', 'עם בני זוג']] });
    sd.extras.forEach(x => rows.push({ k: si + ':x:' + x.id, title: x.name || 'בן משפחה', note: x.note, ch: C3 }));
    sd.grand.forEach(g => rows.push({ k: si + ':g:' + g.id, title: g.name || 'סבא וסבתא', sub: 'סבים', note: g.note, ch: C3 }));
    if (rows.some(r => r.ch)) rows.push({ k: si + ':all', title: 'כל המשפחה', sub: 'משפחת ' + nm + ' המורחבת', ch: [['t', 'משפחתי']] });
    out.push({ head: 'משפחת ' + nm, rows });
  });
  const rows = [{ k: 'both', title: 'שתי המשפחות יחד', ch: [['t', 'משפחתי']] }];
  e.custom.forEach(c => rows.push({ k: 'c:' + c.id, title: c.name, ch: [['t', 'צולם']], custom: c.id }));
  out.push({ head: 'משותף ותוספות', rows });
  return out;
}
function prog(e, L) {
  L = L || shots(e); let tot = 0, dn = 0;
  L.forEach(g => g.rows.forEach(r => (r.ch || []).forEach(c => { tot++; if (e.done[r.k + '|' + c[0]]) dn++; })));
  return { tot, dn, pct: tot ? Math.round(dn / tot * 100) : 0 };
}

/* ---------- views ---------- */
function rLogin(msg) {
  ttl.textContent = 'צילומי משפחות'; back.hidden = true;
  app.innerHTML = `<form id="login" class="login"><h2>כניסה</h2>
  <label class="fld"><span>שם משתמש</span><input id="em" type="text" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required dir="ltr"></label>
  <label class="fld"><span>סיסמה</span><input id="pw" type="password" autocomplete="current-password" required dir="ltr"></label>
  ${msg ? `<p class="err">${esc(msg)}</p>` : ''}<button class="pri">כניסה</button></form><p class="credit">עיצוב ופיתוח: דניאל כהן</p>`;
}
function rHome() {
  ttl.textContent = 'ליצ׳ליסט-ניהול אירוע'; back.hidden = true;
  const foot = `<p class="who">מחובר: <span dir="ltr">${esc(shownName(user.email))}</span><button class="lnk" id="logout">יציאה</button></p><p class="credit">עיצוב ופיתוח: דניאל כהן</p>`;
  if (!loaded) return '<p class="muted">טוען אירועים…</p>' + foot;
  if (!events.length) return `<section class="emptyhome"><p>עוד אין אירועים. אפשר ליצור אירוע חדש, או לפתוח את הדוגמה של תרצה ושחר ולראות איך זה עובד.</p><button class="pri" id="new">+ אירוע חדש</button><button class="sec" id="demo">פתח את הדוגמה</button></section>` + foot;
  const t = todayStr();
  const up = events.filter(e => !e.date || e.date >= t).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  const past = events.filter(e => e.date && e.date < t).sort((a, b) => b.date.localeCompare(a.date));
  let n = 0;
  const folder = e => {
    const i = n++, p = prog(e), sel = selFolder === e.id;
    const crew = [['צלם ראשי', e.phMain], ['צלם וידיאו', e.phVideo], ['צלם משפחות', e.phFamily], ...e.crewX.map(c => [c.role || 'צלם נוסף', c.name])].filter(x => x[1] && x[1].trim());
    const notes = e.notes.filter(x => x.text.trim()).length, locs = e.locs.filter(x => x.text.trim()).length;
    const sibs = e.sides[0].sibs.length + e.sides[1].sibs.length;
    const facts = [e.recTime && 'קבלת פנים ' + e.recTime, e.famTime && 'צילומי משפחות ' + e.famTime].filter(Boolean);
    const places = [e.prep && 'התארגנות: ' + e.prep, e.venue && 'אולם: ' + e.venue].filter(Boolean);
    return `<div class="folder c${i % 5}${sel ? ' sel' : ''}" style="--tab:${(i % 3) * 26}%">
      <button class="ftab" data-fid="${esc(e.id)}" aria-expanded="${sel}"><span class="fdate">${esc(fmtDate(e.date))}</span>${e.date === t ? '<span class="badge">היום</span>' : ''}</button>
      <button class="fface" data-fid="${esc(e.id)}" aria-expanded="${sel}"><b>${esc(title(e))}</b><span class="fsub">${e.venue ? esc(e.venue) : 'אולם לא הוזן'}</span></button>
      <div class="fbody"><div class="finner">
        ${crew.length ? `<div class="fcrew"><span class="fch">צלמים</span>${crew.map(([r, n]) => `<p class="fline"><span class="fr">${esc(r)}:</span> ${esc(n)}</p>`).join('')}</div>` : ''}
        ${facts.length ? `<div class="ffacts">${facts.map(x => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
        ${places.map(x => `<p class="fline">${esc(x)}</p>`).join('')}
        <p class="fline">${sibs ? sibs + ' אחים ואחיות' : 'משפחות עוד לא הוזנו'}${notes ? ' · ' + notes + ' דגשים' : ''}${locs ? ' · ' + locs + ' לוקיישנים' : ''}</p>
        <div class="bar sm"><i style="width:${p.pct}%"></i></div><small class="fprog">${p.dn} מתוך ${p.tot} צולמו</small>
        <button class="fopen" data-open="${esc(e.id)}">פתח את התיאום ←</button>
      </div></div></div>`;
  };
  const fan = list => `<div class="fan">${list.map(folder).join('')}</div>`;
  const hint = '<p class="hint">לחיצה על תיקייה שולפת אותה, לחיצה נוספת פותחת אותה.</p>';
  if (showArchive) {
    ttl.textContent = 'ארכיון'; back.hidden = false;
    return (past.length ? fan(past) + hint : '<p class="muted">אין עדיין אירועים בארכיון.</p>') + foot;
  }
  const arch = past.length ? `<button class="archive" id="archive"><span class="atab">${past.length === 1 ? 'אירוע אחד' : past.length + ' אירועים'}</span><span class="aface"><b>ארכיון</b><span>תיאומים של אירועים שכבר עברו</span></span></button>` : '';
  return `<button class="pri" id="new">+ אירוע חדש</button>
  ${up.length ? fan(up) : '<p class="muted">אין אירועים קרובים.</p>'}
  ${up.length ? hint : ''}${arch}` + foot;
}
function rShoot(e) {
  const L = shots(e), p = prog(e, L);
  let h = `<section class="sum"><div class="bar"><i style="width:${p.pct}%"></i></div><div class="cnt"><b>${p.dn}/${p.tot}</b>צילומים · ${p.pct}%</div>
  <label class="tog"><input type="checkbox" id="hide" ${hideDone ? 'checked' : ''}> הסתר מה שכבר צולם</label></section>`;
  L.forEach(g => {
    const rs = g.rows.map(r => {
      if (r.info) return `<div class="row info"><div class="rt"><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></div></div>`;
      const all = r.ch.every(c => e.done[r.k + '|' + c[0]]); if (all && hideDone) return '';
      return `<div class="row${all ? ' ok' : ''}"><div class="rt"><b>${esc(r.title)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}${r.note ? `<em>${esc(r.note)}</em>` : ''}</div><div class="chips">${r.ch.map(c => { const on = !!e.done[r.k + '|' + c[0]]; return `<button class="chip${on ? ' on' : ''}" data-k="${esc(r.k + '|' + c[0])}" aria-pressed="${on}">${esc(c[1])}</button>`; }).join('')}${r.custom ? `<button class="x" data-delc="${esc(r.custom)}" aria-label="מחק צילום">×</button>` : ''}</div></div>`;
    }).join('');
    h += `<section class="grp"><h2>${esc(g.head)}</h2>${rs || '<p class="empty">הכל צולם ✓</p>'}</section>`;
  });
  h += `<form id="addc" class="addc"><input id="cname" placeholder="הוסף צילום, למשל: הזוג עם החברות" aria-label="צילום נוסף"><button>הוסף</button></form>`;
  const dotSec = (list, pre, head) => { const l = list.filter(n => n.text.trim()); if (!l.length) return ''; const d = l.filter(n => e.done[pre + n.id]).length; return `<section class="grp"><h2>${head} <small class="sm2">${d}/${l.length}</small></h2>${l.map(n => { const on = !!e.done[pre + n.id]; return `<button class="nchk${on ? ' on' : ''}" data-k="${esc(pre + n.id)}" aria-pressed="${on}"><i class="dot"></i><span>${esc(n.text)}</span></button>`; }).join('')}</section>`; };
  h += dotSec(e.locs, 'l|', 'לוקיישנים לצילומים') + dotSec(e.notes, 'n|', 'דגשים');
  return h;
}
function dotList(e, k, label, one) {
  return `<div class="fld"><span>${label}</span><div class="nl">${e[k].map(n => `<div class="nrow"><i class="dot"></i><input data-note="${esc(n.id)}" data-nk="${k}" value="${esc(n.text)}" enterkeyhint="next" aria-label="${one}"><button class="x" data-deln="${esc(n.id)}" data-nk="${k}" aria-label="מחק ${one}">×</button></div>`).join('')}</div>
  <button class="add" data-addnote="${k}">+ ${one}</button></div>`;
}
function rDet(e) {
  const f = (lab, key, type = 'text') => `<label class="fld"><span>${lab}</span><input type="${type}" data-f="${key}" value="${esc(e[key])}"></label>`;
  const mf = (lab, key) => `<div class="fld"><label class="fld0"><span>${lab}</span><input data-f="${key}" value="${esc(e[key])}"></label><a class="map" data-map="${key}" href="${esc(mapUrl(e[key]))}" target="_blank" rel="noopener"${e[key].trim() ? '' : ' hidden'}>📍 פתח בגוגל מפות</a></div>`;
  const nm = si => `<label class="fld"><span>${SIDE[si]}</span><input data-side="${si}" data-sf="name" value="${esc(e.sides[si].name)}"></label>`;
  const crewX = e.crewX.map(c => `<div class="crow"><input data-cx="${esc(c.id)}" data-cf="role" value="${esc(c.role)}" placeholder="תפקיד, למשל: וידיאו משפחות" aria-label="תפקיד"><input data-cx="${esc(c.id)}" data-cf="name" value="${esc(c.name)}" placeholder="שם" aria-label="שם הצלם"><button class="x" data-delcx="${esc(c.id)}" aria-label="מחק צלם">×</button></div>`).join('');
  return `<section class="form"><div class="two">${nm(0)}${nm(1)}</div>
  <h3 class="crewh">צלמים</h3>${f('צלם ראשי', 'phMain')}${f('צלם וידיאו', 'phVideo')}${f('צלם משפחות', 'phFamily')}
  ${crewX}<button class="add" data-addcx="1">+ צלם נוסף</button>
  <h3 class="crewh">האירוע</h3>${f('תאריך', 'date', 'date')}${mf('התארגנות', 'prep')}${mf('אולם', 'venue')}<a class="map" id="wz" href="${esc(wazeUrl(e.venue))}" target="_blank" rel="noopener"${e.prep.trim() && e.venue.trim() ? '' : ' hidden'}>🚗 נווט מההתארגנות לאולם ב־Waze</a>
  <div class="two">${f('קבלת פנים', 'recTime', 'time')}${f('צילומי משפחות', 'famTime', 'time')}</div>
  ${dotList(e, 'notes', 'דגשים כלליים (לדוגמה: לצלם מיתוג, לצלם כלה עם המלוות...)', 'דגש')}
  ${dotList(e, 'locs', 'לוקיישנים לצילומים', 'לוקיישן')}
  <button class="del" id="delev">מחק אירוע</button></section>`;
}
function rSide(e, si) {
  const sd = e.sides[si];
  const f = (lab, key) => `<label class="fld"><span>${lab}</span><input data-side="${si}" data-sf="${key}" value="${esc(sd[key])}"></label>`;
  const li = (list, it, fields) => `<div class="item">${fields.map(([k, lab, num]) => `<label class="fld${num ? ' n' : ''}"><span>${lab}</span><input ${num ? 'type="number" inputmode="numeric" min="0"' : ''} data-side="${si}" data-list="${list}" data-id="${esc(it.id)}" data-lf="${k}" value="${esc(it[k])}"></label>`).join('')}<button class="x" data-del="${list}" data-side="${si}" data-id="${esc(it.id)}" aria-label="מחק">×</button></div>`;
  const nm = sd.name.trim();
  return `<section class="form"><h2 class="sh"><small>צד ${SIDE[si]}</small>${nm ? esc(nm) : `<span class="muted">עוד לא הוזן שם – אפשר להזין בלשונית "פרטים"</span>`}</h2>
  <h3>הורים</h3><label class="chk"><input type="checkbox" data-side="${si}" data-sf="absent" ${sd.absent ? 'checked' : ''}> ההורים לא מגיעים</label>
  <div class="two">${f('אמא', 'mom')}${f('אבא', 'dad')}</div>${f('הערה על ההורים', 'pnote')}
  <h3>אחים ואחיות</h3>${sd.sibs.map(b => li('sibs', b, [['name', 'שם'], ['spouse', 'נשוי/אה ל־'], ['kids', 'ילדים', 1], ['note', 'הערה']])).join('')}<button class="add" data-add="sibs" data-side="${si}">+ אח / אחות</button>
  <h3>סבים וסבתות</h3>${sd.grand.map(g => li('grand', g, [['name', 'שמות'], ['note', 'הערה']])).join('')}<button class="add" data-add="grand" data-side="${si}">+ סבא / סבתא</button>
  <h3>נוספים</h3>${sd.extras.map(x => li('extras', x, [['name', 'שם'], ['note', 'הערה']])).join('')}<button class="add" data-add="extras" data-side="${si}">+ בן משפחה נוסף</button></section>`;
}
function render(keep) {
  if (!user) return;
  const y = window.scrollY, e = cur();
  if (!e) { curId = null; app.innerHTML = rHome(); }
  else {
    ttl.textContent = title(e); back.hidden = false;
    const tabs = [['det', 'פרטים'], ['shoot', 'צ׳ק ליסט צילומי משפחות'], ['s0', 'צד ' + SIDE[0]], ['s1', 'צד ' + SIDE[1]]];
    const body = tab === 'shoot' ? rShoot(e) : tab === 'det' ? rDet(e) : rSide(e, tab === 's0' ? 0 : 1);
    app.innerHTML = `<nav class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</nav>` + body;
  }
  if (keep) window.scrollTo(0, y);
}
function open(id, t) { curId = id; tab = t || 'shoot'; try { localStorage.setItem(LAST, id || ''); } catch (x) {} window.scrollTo(0, 0); render(); famAlert(cur()); }

/* ---------- family-photo time alert ---------- */
const STD_FAM = '18:45';
const famOdd = e => !!(e && e.famTime && e.famTime !== STD_FAM);
const dayKey = e => 'famday:' + e.id + ':' + e.date + ':' + e.famTime;
const seen = k => { try { return !!localStorage.getItem(k); } catch (x) { return false; } };
let alertQ = [], alertOn = null;
function famAlert(e, isDay) {
  if (!famOdd(e) || (alertOn && alertOn.id === e.id) || alertQ.some(q => q.id === e.id)) return;
  alertQ.push({ id: e.id, isDay: !!isDay }); nextAlert();
}
function dayCheck() {
  const t = todayStr();
  events.filter(e => e.date === t && famOdd(e) && !seen(dayKey(e))).forEach(e => famAlert(e, true));
}
function nextAlert() {
  if (alertOn) return;
  const q = alertQ.shift(); if (!q) return;
  const e = events.find(x => x.id === q.id); if (!famOdd(e)) { nextAlert(); return; }
  alertOn = q;
  const d = $('famdlg'), today = e.date === todayStr();
  d.innerHTML = `<div class="dlgbox"><div class="dlgic" aria-hidden="true">⏰</div>
    <h2 id="famh">${today ? 'היום! ' : ''}שעת צילומי משפחות שונה</h2>
    <p class="dlgev">${esc(title(e))}${e.date ? ' · ' + esc(fmtDate(e.date)) : ''}</p>
    <p class="dlgtime"><b dir="ltr">${esc(e.famTime)}</b></p>
    <p class="dlgtx">צילומי המשפחות באירוע הזה בשעה <b dir="ltr">${esc(e.famTime)}</b> ולא בשעה הרגילה <span dir="ltr">${STD_FAM}</span>.</p>
    <button class="pri" id="famok">הבנתי</button></div>`;
  d.hidden = false; document.body.classList.add('locked'); app.inert = true; document.querySelector('.top').inert = true;
  $('famok').focus();
}
function famAck() {
  const q = alertOn; if (!q) return;
  const e = events.find(x => x.id === q.id);
  if (e && e.date === todayStr()) { try { localStorage.setItem(dayKey(e), '1'); } catch (x) {} }
  alertOn = null; closeAlert(); nextAlert();
}
function closeAlert() {
  const d = $('famdlg'); d.hidden = true; d.innerHTML = '';
  document.body.classList.remove('locked'); app.inert = false; document.querySelector('.top').inert = false;
}
$('famdlg').addEventListener('click', ev => { if (ev.target.closest('#famok')) famAck(); });
$('famdlg').addEventListener('keydown', ev => { if (ev.key === 'Escape' || ev.key === 'Tab') ev.preventDefault(); });
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 6000); }
function setSync() {
  const st = !user ? '' : !navigator.onLine ? 'off' : fromCache ? 'wait' : 'on';
  const label = { on: 'מחובר ומסונכרן', wait: 'מתחבר…', off: 'אין חיבור – הסימונים נשמרים בטלפון' }[st] || '';
  syncEl.textContent = ''; syncEl.className = 'sync ' + st; syncEl.title = label;
  if (label) syncEl.setAttribute('aria-label', label); else syncEl.removeAttribute('aria-label');
  syncEl.setAttribute('role', 'status');
}
function fail(err) {
  const code = err && err.code;
  if (code === 'permission-denied') toast('לחשבון הזה אין הרשאה. צריך להוסיף את האימייל שלו לכללי האבטחה ב־Firebase.');
  else toast('שגיאה בשמירה' + (code ? ' (' + code + ')' : ''));
  console.error(err);
}

/* ---------- saving ---------- */
const ref = id => F.doc(db, 'events', id);
function payload(e) { const { id, done, custom, ...rest } = e; return JSON.parse(JSON.stringify(rest)); }
function touch(e) { e.updated = Date.now(); pending[e.id] = true; clearTimeout(timers[e.id]); timers[e.id] = setTimeout(() => flush(e.id), 600); }
async function flush(id) {
  if (busy[id]) { again[id] = 1; return; }
  const e = events.find(x => x.id === id); if (!e) { pending[id] = false; return; }
  busy[id] = 1;
  try { await F.setDoc(ref(id), payload(e), { merge: true }); } catch (err) { fail(err); }
  busy[id] = 0;
  if (again[id]) { again[id] = 0; flush(id); } else pending[id] = false;
}
async function create(e, t) {
  events.unshift(e); open(e.id, t);
  try { await F.setDoc(ref(e.id), { ...payload(e), done: {}, custom: [], createdBy: user.email, created: Date.now() }); } catch (err) { fail(err); }
}
async function mark(e, k) {
  const on = !e.done[k]; if (on) e.done[k] = Date.now(); else delete e.done[k];
  render(true);
  try { await F.updateDoc(ref(e.id), new F.FieldPath('done', k), on ? Date.now() : F.deleteField()); } catch (err) { fail(err); }
}
async function addCustom(e, name) {
  const c = { id: uid(), name }; e.custom.push(c); render(true);
  const n = $('cname'); if (n) n.focus();
  try { await F.updateDoc(ref(e.id), { custom: F.arrayUnion(c) }); } catch (err) { fail(err); }
}
async function delCustom(e, id) {
  const c = e.custom.find(x => x.id === id); if (!c) return;
  e.custom = e.custom.filter(x => x !== c); render(true);
  try { await F.updateDoc(ref(e.id), { custom: F.arrayRemove(c) }); } catch (err) { fail(err); }
}
async function delEvent(e) {
  events = events.filter(x => x !== e); curId = null; try { localStorage.setItem(LAST, ''); } catch (x) {} render();
  try { await F.deleteDoc(ref(e.id)); } catch (err) { fail(err); }
}
function listen() {
  unsub = F.onSnapshot(F.collection(db, 'events'), { includeMetadataChanges: true }, snap => {
    const a = document.activeElement, focused = !!(a && a.matches && a.matches('#app input:not([type=checkbox]), #app textarea'));
    const old = Object.fromEntries(events.map(e => [e.id, e]));
    events = snap.docs.map(d => {
      const data = norm({ ...d.data(), id: d.id }), loc = old[d.id];
      if (loc && (pending[d.id] || (focused && d.id === curId))) { loc.done = data.done; loc.custom = data.custom; return loc; }
      return data;
    });
    fromCache = snap.metadata.fromCache; loaded = true; setSync();
    if (!restored) { restored = true; let last = ''; try { last = localStorage.getItem(LAST) || ''; } catch (x) {} if (!curId && last && events.some(x => x.id === last)) { curId = last; tab = 'shoot'; famAlert(cur()); } }
    dayCheck();
    if (focused) return;
    render(true);
  }, err => { fail(err); loaded = true; render(); });
}

/* ---------- events ---------- */
function focusNote(id, atEnd) { const i = app.querySelector(`[data-note="${id}"]`); if (i) { i.focus(); if (atEnd) { const l = i.value.length; i.setSelectionRange(l, l); } } }
app.addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b || !user) return;
  if (b.id === 'archive') { showArchive = true; selFolder = null; render(); window.scrollTo(0, 0); return; }
  if (b.dataset.fid) {
    const id = b.dataset.fid;
    if (selFolder === id) { selFolder = null; open(id); return; }
    selFolder = id;
    app.querySelectorAll('.folder').forEach(f => {
      const on = f.querySelector('[data-fid]').dataset.fid === id;
      f.classList.toggle('sel', on);
      f.querySelectorAll('[data-fid]').forEach(x => x.setAttribute('aria-expanded', on));
    });
    return;
  }
  if (b.dataset.open) { selFolder = null; open(b.dataset.open); return; }
  if (b.id === 'new') { create(newEvent(), 'det'); return; }
  if (b.id === 'demo') { create(sample(), 'shoot'); return; }
  if (b.id === 'logout') { A.signOut(auth); return; }
  if (b.dataset.tab) { tab = b.dataset.tab; render(); return; }
  const e = cur(); if (!e) return;
  if (b.dataset.k) { mark(e, b.dataset.k); return; }
  if (b.dataset.delc) { delCustom(e, b.dataset.delc); return; }
  if (b.dataset.add) { const sd = e.sides[+b.dataset.side]; const it = { id: uid(), name: '', note: '' }; if (b.dataset.add === 'sibs') { it.spouse = ''; it.kids = 0; } sd[b.dataset.add].push(it); touch(e); render(true); const inp = app.querySelector(`[data-id="${it.id}"]`); if (inp) inp.focus(); return; }
  if (b.dataset.del) { const sd = e.sides[+b.dataset.side]; sd[b.dataset.del] = sd[b.dataset.del].filter(x => x.id !== b.dataset.id); touch(e); render(true); return; }
  if (b.dataset.addcx) { const c = { id: uid(), role: '', name: '' }; e.crewX.push(c); touch(e); render(true); const i = app.querySelector(`[data-cx="${c.id}"]`); if (i) i.focus(); return; }
  if (b.dataset.delcx) { e.crewX = e.crewX.filter(c => c.id !== b.dataset.delcx); touch(e); render(true); return; }
  if (b.dataset.deln) { const k = b.dataset.nk || 'notes'; e[k] = e[k].filter(x => x.id !== b.dataset.deln); touch(e); render(true); return; }
  if (b.dataset.addnote) { const k = b.dataset.addnote === 'locs' ? 'locs' : 'notes'; const n = mkNote(); e[k].push(n); touch(e); render(true); focusNote(n.id); return; }
  if (b.id === 'delev') { if (b.dataset.arm) { delEvent(e); return; } b.dataset.arm = '1'; b.textContent = 'לחץ שוב לאישור המחיקה'; return; }
});
app.addEventListener('input', ev => {
  const t = ev.target, e = cur(); if (!e) return;
  if (t.dataset.f) {
    e[t.dataset.f] = t.value;
    const a = app.querySelector(`[data-map="${t.dataset.f}"]`); if (a) { a.href = mapUrl(t.value); a.hidden = !t.value.trim(); }
    const w = $('wz'); if (w) { w.href = wazeUrl(e.venue); w.hidden = !(e.prep.trim() && e.venue.trim()); }
  } else if (t.dataset.cx) { const c = e.crewX.find(x => x.id === t.dataset.cx); if (c) c[t.dataset.cf] = t.value;
  } else if (t.dataset.note) { const n = e[t.dataset.nk || 'notes'].find(x => x.id === t.dataset.note); if (n) n.text = t.value; }
  else if (t.dataset.sf) { e.sides[+t.dataset.side][t.dataset.sf] = t.type === 'checkbox' ? t.checked : t.value; if (t.dataset.sf === 'name') ttl.textContent = title(e); }
  else if (t.dataset.lf) { const it = e.sides[+t.dataset.side][t.dataset.list].find(x => x.id === t.dataset.id); if (it) it[t.dataset.lf] = t.dataset.lf === 'kids' ? Math.max(0, parseInt(t.value, 10) || 0) : t.value; }
  else return;
  touch(e);
});
app.addEventListener('keydown', ev => {
  const t = ev.target, e = cur(); if (!e || !t.dataset || !t.dataset.note || ev.isComposing) return;
  const L = e[t.dataset.nk || 'notes']; const i = L.findIndex(x => x.id === t.dataset.note); if (i < 0) return;
  if (ev.key === 'Enter') { ev.preventDefault(); const n = mkNote(); L.splice(i + 1, 0, n); touch(e); render(true); focusNote(n.id); }
  else if (ev.key === 'Backspace' && t.value === '' && L.length > 1) { ev.preventDefault(); const prev = L[i - 1] || L[i + 1]; L.splice(i, 1); touch(e); render(true); focusNote(prev.id, true); }
});
app.addEventListener('change', ev => { if (ev.target.id === 'hide') { hideDone = ev.target.checked; render(true); } });
app.addEventListener('submit', ev => {
  ev.preventDefault();
  if (ev.target.id === 'login') {
    const em = $('em').value.trim(), pw = $('pw').value;
    const login = em.includes('@') ? em : em.toLowerCase() + '@' + USER_DOMAIN;
    const btn = ev.target.querySelector('button'); btn.disabled = true; btn.textContent = 'מתחבר…';
    A.signInWithEmailAndPassword(auth, login, pw).catch(err => {
      const c = err && err.code;
      rLogin(c === 'auth/too-many-requests' ? 'יותר מדי ניסיונות. נסה שוב בעוד כמה דקות.' : c === 'auth/network-request-failed' ? 'אין חיבור לאינטרנט.' : 'שם משתמש או סיסמה שגויים.');
      const i = $('em'); if (i) i.value = em;
    });
    return;
  }
  if (ev.target.id === 'addc') { const e = cur(), v = ($('cname').value || '').trim(); if (e && v) addCustom(e, v); }
});
back.addEventListener('click', () => { if (!curId) { showArchive = false; selFolder = null; render(); window.scrollTo(0, 0); return; } curId = null; try { localStorage.setItem(LAST, ''); } catch (x) {} render(); window.scrollTo(0, 0); });
window.addEventListener('online', setSync);
window.addEventListener('offline', setSync);

/* ---------- start ---------- */
const configured = firebaseConfig && firebaseConfig.apiKey && !/PASTE/.test(firebaseConfig.apiKey);
if (!configured) {
  app.innerHTML = `<section class="setup"><h2>כמעט מוכן</h2><p>צריך להדביק את הגדרות Firebase בקובץ <b dir="ltr">firebase-config.js</b> (שלב 4 במדריך), ואז לרענן.</p></section>`;
} else {
  try {
    const [appMod, authMod, fsMod] = await Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')]);
    A = authMod; F = fsMod;
    const fa = appMod.initializeApp(firebaseConfig);
    auth = A.getAuth(fa);
    try { db = F.initializeFirestore(fa, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
    catch (x) { db = F.getFirestore(fa); }
    A.onAuthStateChanged(auth, u => {
      user = u; if (unsub) { unsub(); unsub = null; }
      events = []; loaded = false; restored = false; curId = null; alertQ = []; if (alertOn) { alertOn = null; closeAlert(); } setSync();
      if (!u) { rLogin(); return; }
      render(); listen();
    });
  } catch (err) {
    console.error(err);
    app.innerHTML = '<p class="err">לא הצלחתי להתחבר לשרת. בדוק חיבור לאינטרנט ורענן.</p>';
  }
}
