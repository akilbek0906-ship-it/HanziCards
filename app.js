'use strict';
window.__app = 18;   // номер версии; index.html сверяет его, чтобы заметить устаревший кэш
const KEYS = { cards: 'hanzi-cards-v1', stats: 'hanzi-stats-v1', set: 'hanzi-settings-v1', lessons: 'hanzi-lessons-v1', udecks: 'hanzi-userdecks-v1' };
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const writeHooks = [];                              // auth.js подписывается, чтобы отправлять изменения в аккаунт
const write = (k, v) => { localStorage.setItem(k, JSON.stringify(v)); writeHooks.forEach(f => { try { f(k); } catch {} }); };
const dayKey = (off = 0) => { const d = new Date(); d.setDate(d.getDate() - off); return d.toLocaleDateString('sv-SE'); };

/* ---------- Пиньинь по тонам (цвет) ---------- */
const PV = 'aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ';
const SYL = new RegExp(`(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?[${PV}]+(?:ng(?![${PV}])|n(?![${PV}]))?(?:r(?![${PV}]))?`, 'giu');   // fàn|guǎn, а не fàng|uǎn   // r в конце — эрхуа, но «rén» остаётся отдельным слогом
const toneOf = s => /[āēīōūǖ]/i.test(s) ? 1 : /[áéíóúǘ]/i.test(s) ? 2 : /[ǎěǐǒǔǚ]/i.test(s) ? 3 : /[àèìòùǜ]/i.test(s) ? 4 : 5;
function py(p) {
  const out = [];
  if (/\s/.test(String(p).trim())) return String(p).trim().split(/\s+/).map(py).join(' ');   // «bù hǎoyìsi»
  for (const seg of String(p).split("'")) {
    const m = seg.match(SYL);
    if (!m || m.join('') !== seg) return esc(p);          // не смогли разобрать — показываем как есть
    out.push(m.map(x => `<span class="t${toneOf(x)}">${esc(x)}</span>`).join(''));
  }
  return out.join("'");
}

/* ---------- Линия тонов: мелодия слова, нарисованная по слогам ---------- */
const TONE_PATH = { 1: 'M4 8H40', 2: 'M4 26C16 25 30 18 40 6', 3: 'M4 14C10 27 20 31 26 26S36 14 40 8', 4: 'M4 6C14 9 28 18 40 29', 5: 'M22 18h.01' };
function toneLine(p) {
  const ss = (String(p).replace(/['’\s-]/g, '').match(SYL) || []).slice(0, 5); if (!ss.length) return '';
  return `<svg class="tone-line" viewBox="0 0 ${ss.length * 44} 34" style="width:${ss.length * 44}px" aria-hidden="true">${ss.map((x, i) => `<path class="tl${toneOf(x)}" pathLength="1" style="animation-delay:${.25 + i * .22}s" transform="translate(${i * 44} 0)" d="${TONE_PATH[toneOf(x)]}"/>`).join('')}</svg>`;
}

/* ---------- Иероглифы в клетках 田字格 (как в прописях) ---------- */
const isHan = ch => /\p{Script=Han}/u.test(ch);
function grid(text, cls = '') {
  const cs = [...String(text)], n = cs.filter(isHan).length;
  if (!n) return `<span class="hz-plain ${cls}">${esc(text)}</span>`;
  return `<span class="tzg-row ${cls}" style="--n:${Math.min(n, 5)}">${cs.map(ch => isHan(ch) ? `<span class="tzg">${esc(ch)}</span>` : `<span class="tzg-x">${esc(ch)}</span>`).join('')}</span>`;
}

/* ---------- Языки ---------- */
const LANGS = { ru: 'Русский', kk: 'Қазақша', fr: 'Français', en: 'English' };
const navLang = (navigator.language || '').slice(0, 2).toLowerCase();   // новый язык: словарь в i18n.js + переводы в decks.js
const I18N = window.I18N || {};
const DECKS = window.DECKS || [];
const PREMIUM = window.DECKS_PREMIUM || [];
const isPremiumDeck = id => PREMIUM.some(d => d.id === id);
const anyDeck = id => DECKS.find(d => d.id === id) || PREMIUM.find(d => d.id === id);
const deckIdx = new Map();                          // переводы слов колоды: «колода|иероглиф|пиньинь» → {ru, fr, ...}
const wordIdx = new Map();                          // «иероглиф|пиньинь» → { id колоды, переводы } — чтобы найти слово, переехавшее в другую колоду
for (const d of DECKS) for (const [h, p, tr] of d.cards) { deckIdx.set(`${d.id}|${h}|${p}`, tr); if (!wordIdx.has(`${h}|${p}`)) wordIdx.set(`${h}|${p}`, { id: d.id, tr }); }
const deckTr = (id, h, p) => deckIdx.get(`${id}|${h}|${p}`) || null;

/* ---------- Данные и миграция ---------- */
// known — «узнаю» (иероглиф → смысл), knownRev — «вспоминаю» (пиньинь → иероглиф)
function norm(c) {
  let deck = c.deck || '', dt = deck ? deckTr(deck, c.hanzi, c.pinyin) : null;   // переводы колоды всегда берём из актуального decks.js
  if (deck && !dt && !isPremiumDeck(deck)) { const w = wordIdx.get(`${c.hanzi}|${c.pinyin}`); if (w) { deck = w.id; dt = w.tr; } }   // слово теперь в другой колоде (например, после обновления HSK 1)
  let pinyin = String(c.pinyin);
  if (deck && !dt && !isPremiumDeck(deck)) {          // в колоде исправили пиньинь (например, zhōngguó → Zhōngguó) — подтянем исправление
    const d = DECKS.find(x => x.id === deck), same = d ? d.cards.filter(x => x[0] === c.hanzi) : [];
    if (same.length === 1) { pinyin = same[0][1]; dt = same[0][2]; }
  }
  return { id: c.id || uid(), hanzi: String(c.hanzi), pinyin, ru: String(c.ru ?? (dt && dt.ru) ?? ''),
    tr: dt || c.tr || undefined, trUser: c.trUser || undefined,
    example: c.example ? String(c.example) : '', deck, created: c.created || Date.now(),
    udecks: Array.isArray(c.udecks) && c.udecks.length ? c.udecks : undefined,   // принадлежность к своим колодам
    known: !!(c.known ?? c.reps > 0), knownRev: !!c.knownRev, srs: normSrs(c),
    lapses: c.lapses && (c.lapses.f || c.lapses.r) ? { f: +c.lapses.f || 0, r: +c.lapses.r || 0 } : undefined };
}
// Интервальные повторения: для каждого направления (f — иероглиф→смысл, r — пиньинь→иероглиф) уровень l и дата d следующего показа
const IVL = [1, 3, 7, 16, 35, 80, 180];               // через сколько дней показать снова после 1-го, 2-го… правильного ответа
function normSrs(c) {
  const s = {};
  for (const [k, f] of [['f', 'known'], ['r', 'knownRev']]) {
    const x = c.srs && c.srs[k];
    if (x && typeof x.d === 'string' && Number.isInteger(x.l)) { s[k] = { l: Math.max(0, Math.min(x.l, IVL.length - 1)), d: x.d.slice(0, 10) }; if (x.i > 0) s[k].i = Math.min(365, Math.round(x.i)); }
    else if (c[f] ?? (f === 'known' && c.reps > 0)) {   // выученное до появления повторений — разносим по ближайшей неделе
      const h = [...String(c.id || c.hanzi)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
      s[k] = { l: 1, d: dayKey(-(h % 7)) };
    }
  }
  return Object.keys(s).length ? s : undefined;
}
let cards = read(KEYS.cards, []).map(norm);
let stats = read(KEYS.stats, { days: {} }); if (!stats.days) stats.days = {};
const settings = Object.assign({ autoSpeak: true, mode: 'fwd', deck: 'all', batch: 20, theme: 'auto', goal: 20,
  lang: LANGS[navLang] ? navLang : 'ru' }, read(KEYS.set, {}));
if (!LANGS[settings.lang]) settings.lang = 'ru';
const saveCards = () => write(KEYS.cards, cards);
const saveSettings = () => write(KEYS.set, settings);
saveCards();

// tt — перевод строки интерфейса (русский текст = ключ); L — выбор языка из {ru, fr, ...}; tx — перевод слова на карточке
const tt = (s, v) => {
  let r = (settings.lang !== 'ru' && I18N[settings.lang] && I18N[settings.lang][s]) || s;
  if (v) for (const k in v) r = r.split('{' + k + '}').join(v[k]);
  return r;
};
const L = o => typeof o === 'string' ? o : (o && (o[settings.lang] || o.ru || Object.values(o)[0])) || '';
function tx(c) {
  const l = settings.lang;
  return (c.trUser && c.trUser[l]) || (c.tr && c.tr[l]) || c.ru || (c.tr && (c.tr.ru || Object.values(c.tr)[0])) || '';
}

/* ---------- Свои колоды: данные ---------- */
let userDecks = read(KEYS.udecks, []);              // [{ id: 'u_…', name, created }]; у карточки — c.udecks = [id, …]
if (!Array.isArray(userDecks)) userDecks = [];
const saveUserDecks = () => write(KEYS.udecks, userDecks);
const udeckName = id => (userDecks.find(d => d.id === id) || {}).name || '';
const UDECK_ID = /^u_[a-z0-9]{4,24}$/;             // id своей колоды; всё остальное при импорте и синхронизации отбрасываем
const isUDeck = k => typeof k === 'string' && k.startsWith('u_');
const deckMatch = (c, key) => key === 'all' || (key === 'own' ? !c.deck : isUDeck(key) ? (c.udecks || []).includes(key) : c.deck === key);

function log(f, n = 1) {
  const d = (stats.days[dayKey()] ??= { reviews: 0, again: 0, newCount: 0, writes: 0, mistakes: 0 });
  d[f] = (d[f] || 0) + n; write(KEYS.stats, stats);
}
const todayStat = () => stats.days[dayKey()] || {};

// Всплывающее сообщение; action = { label, fn } добавляет кнопку (например, «Отменить»)
function toast(msg, v, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(tt(msg, v))}</span>` + (action ? `<button class="toast-btn">${esc(tt(action.label))}</button>` : '');
  t.classList.toggle('has-action', !!action); t.classList.add('show');
  if (action) t.querySelector('.toast-btn').onclick = () => { t.classList.remove('show'); action.fn(); };
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2400);
}
const updateCount = () => $('#count').textContent = cards.length;

/* ---------- Озвучка ---------- */
let voice = null;
function pickVoice() {
  const v = speechSynthesis.getVoices();
  voice = v.find(x => /zh[-_]CN/i.test(x.lang)) || v.find(x => /^zh/i.test(x.lang)) || null;
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
// Записанная озвучка: audio/index.json — «иероглиф|пиньинь» → [пачка, смещение, длина]. Пачка — склеенные mp3 (так меньше файлов на GitHub).
// Для своих карточек без записи — голос браузера.
let audioIdx = null; const audioByHanzi = new Map(), packs = new Map(), urls = new Map();
const pyKey = p => String(p || '').toLowerCase().replace(/[\s'’-]/g, '');
fetch('audio/index.json?v=' + window.__app).then(r => r.ok ? r.json() : null).then(j => {
  if (!j) return; audioIdx = j;
  for (const k in j) if (!k.startsWith('s|')) { const h = k.slice(0, k.indexOf('|')); if (!audioByHanzi.has(h)) audioByHanzi.set(h, k); }
  if (currentView === 'study' && queue.length) prefetchAudio(cur().hanzi, cur().pinyin);
}).catch(() => {});
function audioKey(text, pinyin) {
  if (!audioIdx) return null;
  const k1 = pinyin && text + '|' + pyKey(pinyin), k3 = 's|' + String(text).replace(/[。？！?!.，,\s]+$/u, '');
  return (k1 && audioIdx[k1] && k1) || audioByHanzi.get(text) || (audioIdx[k3] && k3) || null;
}
function prefetchAudio(text, pinyin) {          // заранее готовим звук, чтобы на телефоне он играл сразу по нажатию
  const k = audioKey(text, pinyin); if (!k) return Promise.resolve(null);
  if (urls.has(k)) return urls.get(k);
  const [p, o, l] = audioIdx[k];
  if (!packs.has(p)) packs.set(p, fetch('audio/' + p + '.bin?v=' + window.__app).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }));
  const u = packs.get(p).then(b => URL.createObjectURL(new Blob([b.slice(o, o + l)], { type: 'audio/mpeg' }))).catch(() => { packs.delete(p); urls.delete(k); return null; });
  urls.set(k, u); u.then(v => { u.ready = v; }); return u;
}
const player = new Audio();
let lastSpoken = { t: '', at: 0 };
// auto — звук сам по себе (после переворота, в игре): при выключенном звуке молчим; если человек нажал сам — предлагаем включить
function speak(text, pinyin, auto) {
  if (settings.mute) { if (!auto) toast('Звук выключен', null, { label: 'Включить', fn: () => { setMute(false); speak(text, pinyin); } }); return; }
  const k = audioKey(text, pinyin);
  if (!k) return speakTTS(text);
  const again = !auto && lastSpoken.t === k && Date.now() - lastSpoken.at < 5000;     // нажали ещё раз — повторяем медленнее
  lastSpoken = { t: again ? '' : k, at: Date.now() };
  const play = url => { if (settings.mute) return; if (!url) return speakTTS(text); player.pause(); player.src = url; player.currentTime = 0; player.playbackRate = again ? .65 : 1; player.play().catch(e => { if (e && e.name !== 'AbortError') speakTTS(text); }); };
  const u = prefetchAudio(text, pinyin);
  if (u.ready) play(u.ready); else u.then(play);
}
function setMute(m) {
  settings.mute = !!m; saveSettings();
  if (m) { player.pause(); if ('speechSynthesis' in window) speechSynthesis.cancel(); }
  updateSoundUI();
}
function updateSoundUI() {
  const b = $('#soundBtn'); b.setAttribute('aria-pressed', !!settings.mute); b.classList.toggle('muted-on', !!settings.mute);
  b.title = tt(settings.mute ? 'Включить звук' : 'Выключить звук'); b.setAttribute('aria-label', b.title);
  $('#setSound').checked = !settings.mute;
}
$('#soundBtn').onclick = () => { setMute(!settings.mute); toast(settings.mute ? 'Звук выключен' : 'Звук включён'); };
function speakTTS(text) {
  if (!('speechSynthesis' in window)) return toast('Браузер не поддерживает озвучку');
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'zh-CN'; u.rate = 0.8;
  if (voice) u.voice = voice;
  else if (speechSynthesis.getVoices().length) toast('В системе нет китайского голоса');
  speechSynthesis.speak(u);
}

/* ---------- Вкладки ---------- */
const VIEWS = ['home', 'study', 'write', 'list', 'decks', 'stats', 'learned', 'lessons', 'lesson'];
const TITLES = { home: 'Главная', study: 'Учить', write: 'Писать', list: 'Слова', decks: 'Колоды', stats: 'Прогресс', learned: 'Выученные слова', lessons: 'Уроки', lesson: 'Уроки' };
const PARENT = { learned: 'study', lesson: 'lessons', write: 'study', decks: 'list' };   // какая вкладка подсвечена на телефоне, где их меньше
let currentView = 'home';
function showView(name) {
  currentView = name;
  document.querySelectorAll('.tab').forEach(b => {
    b.classList.toggle('active', b.dataset.view === (name === 'learned' || name === 'lesson' ? PARENT[name] : name));
    b.classList.toggle('parent', b.dataset.view === PARENT[name]);
    b.classList.contains('active') ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  });
  $('#pageTitle').textContent = tt(TITLES[name]);
  document.body.dataset.page = name;
  VIEWS.forEach(v => $('#view-' + v).hidden = v !== name);
  closeTip();
  if (name === 'home') renderHome();
  if (name === 'study') buildQueue();
  if (name === 'write') nextWrite();
  if (name === 'list') renderList();
  if (name === 'learned') renderLearned();
  if (name === 'lessons') renderLessons();
  if (name === 'decks') renderDecks();
  if (name === 'stats') renderStats();
  if (['lessons', 'list', 'decks', 'write'].includes(name)) tipSoon(name, 500);
  if (name !== 'lesson') scrollTo(0, 0);
  dispatchEvent(new CustomEvent('hc:view', { detail: name }));
}
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) { practiceLearned = false; practiceSel = null; showView(g.dataset.go); } });
document.querySelectorAll('.tab').forEach(b => b.onclick = () => { practiceLearned = false; practiceSel = null; showView(b.dataset.view); });

/* ---------- Режим изучения ---------- */
let sess = { n: 0, ok: 0, learned: 0, t0: 0 };           // текущее занятие — для экрана итогов
let queue = [], undoStack = [], flipped = false, revealed = false, includeKnown = false, practiceLearned = false, practiceSel = null;
const inPractice = () => practiceLearned || !!practiceSel;   // тренировка выученных или выбранных слов
const rev = () => settings.mode === 'rev';
const kf = () => rev() ? 'knownRev' : 'known';
const cur = () => cards.find(c => c.id === queue[0]);
const sk = () => rev() ? 'r' : 'f';
const dueOf = (c, k = sk()) => (c.srs && c.srs[k] && c.srs[k].d) || dayKey();
const dueCount = () => { const t = dayKey(); return cards.filter(c => inDeck(c) && c[kf()] && dueOf(c) <= t).length; };
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const inDeck = c => deckMatch(c, settings.deck);
function fillDeckFilter() {
  const opts = [['all', tt('Все карточки')], ['own', tt('Мои карточки')],
    ...[...DECKS, ...PREMIUM].filter(d => cards.some(c => c.deck === d.id)).map(d => [d.id, L(d.title)]), ...userDecks.map(d => [d.id, d.name])];
  if (!opts.some(o => o[0] === settings.deck)) settings.deck = 'all';
  $('#deckFilter').innerHTML = opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
  $('#deckFilter').value = settings.deck;
  $('#batchSel').value = String(settings.batch);
  $('#goalSel').value = String(goal());
  const dn = (opts.find(o => o[0] === settings.deck) || [, ''])[1];
  $('#studySum').textContent = dn;
  $('#studySettings').title = `${dn} · ${tt('новых за раз: {n}', { n: settings.batch || tt('все') })}`;
  document.querySelectorAll('#modeSeg button').forEach(b => { b.title = tt(b.dataset.mode === 'rev' ? 'Пиньинь → иероглиф' : 'Иероглиф → смысл'); });
}
function buildQueue(keepSession) {
  fillDeckFilter();
  if (!keepSession) sess = { n: 0, ok: 0, learned: 0, t0: 0 };
  if (practiceSel) queue = shuffle(practiceSel.filter(id => cards.some(c => c.id === id)));   // набор, выбранный на вкладке «Карточки»
  else if (practiceLearned) queue = shuffle(cards.filter(c => c[kf()]).map(c => c.id));
  else {                                                  // сначала повторения, срок которых настал, потом новые слова порцией
    const t = dayKey(), mine = cards.filter(inDeck);
    const due = shuffle(mine.filter(c => c[kf()] && (includeKnown || dueOf(c) <= t)).map(c => c.id));
    const fresh = shuffle(mine.filter(c => !c[kf()]).map(c => c.id));
    queue = [...due, ...(settings.batch ? fresh.slice(0, settings.batch) : fresh)];
  }
  undoStack = []; flipped = revealed = false;
  renderStudy();
}
$('#deckFilter').onchange = e => { settings.deck = e.target.value; saveSettings(); buildQueue(); };
$('#batchSel').onchange = e => { settings.batch = +e.target.value; saveSettings(); buildQueue(); };
const wide = matchMedia('(min-width:1080px)');
const syncWide = () => { $('#studySettings').open = wide.matches; };
wide.addEventListener('change', syncWide); syncWide();
$('#studySettings summary').addEventListener('click', e => { if (wide.matches) e.preventDefault(); });
document.addEventListener('click', e => { const d = $('#studySettings'); if (!wide.matches && d.open && !d.contains(e.target)) d.open = false; });
$('#goalSel').onchange = e => { settings.goal = +e.target.value; saveSettings(); renderToday(); };
// Полоса «Сегодня»: цель на день, серия, сколько слов ждут повторения
const nextDue = () => { const t = dayKey(); return cards.filter(c => inDeck(c) && c[kf()]).map(c => dueOf(c)).filter(d => d > t).sort()[0]; };
function fmtDay(d) {
  const diff = Math.round((new Date(d) - new Date(dayKey())) / 864e5);
  if (diff === 1) return tt('завтра');
  const dt = new Date(d + 'T12:00');
  if (settings.lang === 'kk') return dt.getDate() + ' ' + ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'][dt.getMonth()];
  return dt.toLocaleDateString(settings.lang === 'ru' ? 'ru-RU' : settings.lang, { day: 'numeric', month: 'long' });
}
function renderToday() {
  const done = todayStat().reviews || 0, g = goal(), due = dueCount(), st = streak();
  $('#goalRing').style.setProperty('--p', Math.min(1, done / g));
  $('#goalRing').classList.toggle('done', done >= g);
  $('#goalNum').textContent = done >= g ? '✓' : done;
  $('#goalTxt').innerHTML = `<span class="long">${esc(tt('{a} из {b} за сегодня', { a: done, b: g }))}</span><span class="short">${done} / ${g}</span>`;
  $('#streakTxt').textContent = st ? tt('Серия: {n} дн.', { n: st }) : tt('Начните серию сегодня');
  $('#streakNum').textContent = st; $('#streakChip').classList.toggle('on', st > 0);
  $('#streakChip').title = st ? tt('Серия: {n} дн.', { n: st }) : tt('Начните серию сегодня');
  $('#dueChip').innerHTML = `<span class="long">${esc(tt('Повторить: {n}', { n: due }))}</span><span class="short"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4"/></svg>${due}</span>`;
  $('#dueChip').title = tt('Повторить: {n}', { n: due });
  $('#dueChip').classList.toggle('zero', !due);
  $('#undo').title = tt('← Назад'); $('#undo').setAttribute('aria-label', tt('← Назад'));
}
// Экран конца порции: если занимались — показываем итог занятия
function endScreen(title, text, buttons) {
  if (!sess.n) return `<div class="empty"><strong>${title}</strong>${text}<br>${buttons}</div>`;
  const acc = Math.round(sess.ok / sess.n * 100), secs = Math.max(1, Math.round((Date.now() - sess.t0) / 1000));
  const done = todayStat().reviews || 0, g = goal(), st = streak();
  const goalLine = done >= g ? tt('Цель дня выполнена! Серия: {n} дн.', { n: st }) : tt('До цели дня осталось: {n}', { n: g - done });
  return `<div class="summary">
      <div class="sum-ring${done >= g ? ' done' : ''}" style="--p:${Math.min(1, done / g)}"><span>${done >= g ? '✓' : done + '/' + g}</span></div>
      <h3>${title}</h3>
      <div class="sum-grid">
        <div><b>${sess.n}</b><span>${tt('ответов')}</span></div>
        <div><b>${acc}%</b><span>${tt('Точность')}</span></div>
        <div><b>${sess.learned}</b><span>${tt('новых слов')}</span></div>
        <div><b>${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}</b><span>${tt('Время')}</span></div>
      </div>
      <p class="sum-goal">${goalLine}</p>
      <p class="muted">${text}</p>
      <div class="row center">${buttons}</div>
    </div>`;
}
function renderStudy() {
  const area = $('#studyArea');
  renderToday();
  $('#undo').disabled = !undoStack.length;
  $('#practiceBar').hidden = !inPractice();
  $('#practiceLabel').textContent = tt(practiceSel ? 'Учу выбранные слова' : 'Тренировка выученных');
  $('#includeKnown').disabled = $('#deckFilter').disabled = inPractice();
  $('#learnedBadge').textContent = cards.filter(c => c[kf()]).length;
  document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('active', b.dataset.mode === (rev() ? 'rev' : 'fwd')));
  $('#view-study').classList.toggle('is-welcome', !cards.length);
  if (!cards.length) { renderWelcome(area); return; }
  if (!queue.length && practiceSel) {
    area.innerHTML = endScreen(tt('Выбранные слова пройдены'), tt('Слов в наборе: {n}.', { n: practiceSel.length }),
      `<button class="btn primary" id="sAgain">${tt('Ещё раз')}</button> <button class="btn" id="sBack">${tt('К карточкам')}</button>`);
    $('#sAgain').onclick = () => buildQueue();
    $('#sBack').onclick = () => { practiceSel = null; showView('list'); };
    return;
  }
  if (!queue.length && practiceLearned) {
    const n = cards.filter(c => c[kf()]).length;
    area.innerHTML = n
      ? endScreen(tt('Тренировка завершена'), tt('Выученных слов: {n}.', { n }),
          `<button class="btn primary" id="pAgain">${tt('Ещё раз')}</button> <button class="btn" id="pToLearned">${tt('К выученным')}</button>`)
      : `<div class="empty"><strong>${tt('Выученных слов не осталось')}</strong>${tt('Все слова вернулись в изучение.')}<br>
          <button class="btn primary" id="pExit">${tt('К изучению')}</button></div>`;
    if (n) { $('#pAgain').onclick = () => buildQueue(); $('#pToLearned').onclick = () => { practiceLearned = false; showView('learned'); }; }
    else $('#pExit').onclick = () => { practiceLearned = false; buildQueue(); };
    return;
  }
  if (!queue.length) {
    const total = cards.filter(inDeck).length, left = cards.filter(c => inDeck(c) && !c[kf()]).length;
    if (!total) {
      area.innerHTML = `<div class="empty"><strong>${tt('Здесь пока пусто')}</strong>${tt('В выбранной колоде нет карточек.')}<br><button class="btn primary" id="goDecks">${tt('К колодам')}</button></div>`;
      $('#goDecks').onclick = () => showView('decks'); return;
    }
    const next = nextDue();
    const when = next ? tt('Следующее повторение: {d}.', { d: fmtDay(next) }) : '';
    if (left) {
      area.innerHTML = endScreen(tt('Порция закончена'), tt('Ещё не выучено: {n}.', { n: left }) + ' ' + when, `<button class="btn primary" id="nextBatch">${tt('Следующая порция')}</button>`);
      $('#nextBatch').onclick = () => buildQueue(); return;
    }
    area.innerHTML = endScreen(tt('На сегодня всё'), tt('Все слова выучены, повторений сейчас нет.') + ' ' + when, `<button class="btn" id="again">${tt('Повторить все досрочно')}</button>`);
    $('#again').onclick = () => { includeKnown = true; $('#includeKnown').checked = true; buildQueue(); }; return;
  }
  const c = cur();
  const isRev = c[kf()] && !inPractice();
  const tag = `<div class="card-top"><span class="card-tag ${isRev ? 'rev' : 'new'}">${tt(isRev ? 'Повторение' : inPractice() ? 'Тренировка' : 'Новое слово')}</span><span class="card-left">${tt('осталось {n}', { n: queue.length })}</span></div>`;
  const front = rev()
    ? `<div class="pinyin big-pinyin">${py(c.pinyin)}</div><div class="ru">${esc(tx(c))}</div><span class="hint">${tt('Вспомните иероглиф, затем переверните')}</span>`
    : `${grid(c.hanzi, 'big')}<span class="hint">${tt('Нажмите, чтобы перевернуть')}</span>`;
  const back = `${grid(c.hanzi, 'small')}${toneLine(c.pinyin)}<div class="pinyin">${py(c.pinyin)}</div><div class="ru">${esc(tx(c))}</div>`
    + (c.example ? `<div class="ex">${esc(c.example)}</div>` : '');
  area.innerHTML = `
    <div class="scene" data-tone="${toneOf((c.pinyin.match(SYL) || [''])[0])}">
      <button class="card" id="card" aria-label="${tt('Перевернуть карточку')}">
        <div class="face front">${tag}${front}</div>
        <div class="face back">${tag}${back}</div>
      </button>
      <button class="card-menu-btn" id="cardMenuBtn" aria-label="${tt('Действия с карточкой')}" title="${tt('Действия с карточкой')}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg></button>
    </div>
    <div class="tools" id="tools" ${rev() ? 'hidden' : ''}>
      <button class="btn small" id="say">${tt('Озвучить')}</button>
      <button class="btn small" id="strokes">${tt('Порядок черт')}</button>
      <button class="btn small" id="decomp">${tt('Разбор')}</button>
    </div>
    ${settings.typeMode ? `<form id="typeRow" class="type-row" autocomplete="off"><input id="typeIn" autocapitalize="off" autocorrect="off" spellcheck="false" lang="${rev() ? 'zh' : ''}"
        placeholder="${tt(rev() ? 'Напишите иероглиф' : 'Пиньинь (ni3 hao3) или перевод')}"><button class="btn primary">${tt('Проверить')}</button></form>` : ''}
    <div id="typeFb" class="type-fb" hidden></div>
    <div id="showRow"${settings.typeMode ? ' class="show-quiet"' : ''}><button class="btn ${settings.typeMode ? '' : 'primary '}wide" id="show">${tt(settings.typeMode ? 'Не помню — показать ответ' : 'Показать ответ')}</button></div>
    <div class="grades two" id="gradeRow" hidden>
      <button class="btn g0" data-k="0"><span>${tt('Не знаю')}</span><kbd>←</kbd></button>
      <button class="btn g2" data-k="1"><span>${tt('Знаю')}</span><kbd>→</kbd></button>
    </div>
    <p class="kbd-hint">${tt('Пробел — перевернуть · ← не знаю · → знаю')}</p>
    <p class="legend-tones">${tt('Тоны:')} <b class="t1">1</b><b class="t2">2</b><b class="t3">3</b><b class="t4">4</b><b class="t5">${tt('лёгкий')}</b></p>`;
  $('#card').onclick = () => { if (swipedAt && Date.now() - swipedAt < 400) return; flip(); };
  $('#show').onclick = flip;
  bindSwipe($('#card'));
  if (settings.typeMode) {
    $('#typeRow').onsubmit = e => { e.preventDefault(); checkTyped(c); };
    if (!matchMedia('(pointer:coarse)').matches) setTimeout(() => { const i = $('#typeIn'); if (i) i.focus(); }, 60);
  }
  $('#say').onclick = () => speak(c.hanzi, c.pinyin);
  prefetchAudio(c.hanzi, c.pinyin); const nx = cards.find(x => x.id === queue[1]); if (nx) prefetchAudio(nx.hanzi, nx.pinyin);
  $('#strokes').onclick = () => openStrokes(c.hanzi);
  $('#decomp').onclick = () => window.Extras && window.Extras.openDecomp(c.hanzi);
  $('#gradeRow').onclick = e => { const b = e.target.closest('[data-k]'); if (b) answer(b.dataset.k === '1'); };
  $('#cardMenuBtn').onclick = e => { e.stopPropagation(); closeTip(); openCardMenu(c, $('#cardMenuBtn')); };
  if (currentView === 'study') {
    const done = todayStat().reviews || 0, t = settings.tips || {};
    if (!t.card) tipSoon('card'); else if (done >= 1 && !t.today) tipSoon('today'); else if (done >= 2 && !t.sound) tipSoon('sound'); else if (done >= 4 && !t.menu) tipSoon('menu');
  }
}
// Свайп после переворота: вправо — «Знаю», влево — «Не знаю»
let swipedAt = 0;
function bindSwipe(card) {
  let st = null;
  const scene = card.parentElement;
  const reset = () => { card.style.transition = ''; card.style.transform = ''; scene.style.setProperty('--sw', 0); scene.dataset.sw = ''; };
  card.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' || !revealed) return; st = { x: e.clientX, y: e.clientY, dx: 0, on: false }; });
  card.addEventListener('pointermove', e => {
    if (!st) return;
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    if (!st.on && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) { st.on = true; card.setPointerCapture(e.pointerId); card.style.transition = 'none'; }
    if (!st.on) return;
    st.dx = dx;
    card.style.transform = `translateX(${dx}px) rotate(${dx / 22}deg)${flipped ? ' rotateY(180deg)' : ''}`;
    scene.style.setProperty('--sw', Math.min(1, Math.abs(dx) / 110)); scene.dataset.sw = dx > 0 ? 'yes' : 'no';
  });
  const end = () => {
    if (!st) return; const { on, dx } = st; st = null;
    if (!on) return;
    swipedAt = Date.now();
    if (Math.abs(dx) > 95) {
      card.style.transition = 'transform .2s ease-in'; card.style.transform = `translateX(${dx > 0 ? 130 : -130}vw) rotate(${dx > 0 ? 18 : -18}deg)${flipped ? ' rotateY(180deg)' : ''}`;
      setTimeout(() => answer(dx > 0), 170);
    } else reset();
  };
  card.addEventListener('pointerup', end); card.addEventListener('pointercancel', () => { st = null; reset(); });
}
// Ответ вводом: пиньинь (с тонами знаками или цифрами), перевод или иероглиф
function typedVerdict(c, raw) {
  const v = raw.trim().toLowerCase(); if (!v) return 'bad';
  if ([...v].some(isHan)) return v.replace(/\s/g, '') === c.hanzi ? 'ok' : 'bad';
  if (rev()) return 'bad';
  const want = sylls(c.pinyin).map(x => [plain(x), toneOf(x)]);
  const flat = s => s.replace(/[^a-zü]/g, '');
  const u = v.replace(/v/g, 'ü').replace(/u:/g, 'ü');
  if (/[1-5]/.test(u) || /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/.test(u)) {        // пиньинь с тонами
    const got = /[1-5]/.test(u) ? [...u.matchAll(/([a-zü]+)([1-5])?/g)].map(m => [m[1], m[2] ? +m[2] : 5]) : sylls(u).map(x => [plain(x), toneOf(x)]);
    if (flat(got.map(g => g[0]).join('')) === flat(want.map(w => w[0]).join(''))) {
      const sameSplit = got.length === want.length;
      return sameSplit && got.every((g, i) => g[1] === want[i][1]) ? 'ok' : 'tones';
    }
  } else if (flat(u) && flat(u) === flat(want.map(w => w[0]).join(''))) return 'notone';  // пиньинь без тонов — слово помните, тоны не указаны
  const variants = new Set();
  for (const t of [tx(c), c.ru, ...Object.values(c.tr || {}), ...Object.values(c.trUser || {})])
    for (const x of String(t || '').toLowerCase().replace(/\([^)]*\)/g, '').split(/[;,/]|\s—\s/)) { const y = x.trim(); if (y) variants.add(y); }
  for (const y of variants) if (y === v || (v.length >= 4 && (y.startsWith(v) || y.split(/\s+/).includes(v)))) return 'ok';
  return 'bad';
}
function checkTyped(c) {
  const val = $('#typeIn').value, r = typedVerdict(c, val);
  $('#typeIn').disabled = true; $('#typeRow').querySelector('button').disabled = true;
  const fb = $('#typeFb'); fb.hidden = false; fb.className = 'type-fb ' + (r === 'bad' ? 'bad' : 'ok');
  fb.innerHTML = r === 'ok' ? tt('Верно!') : r === 'tones' ? tt('Почти: проверьте тоны — {p}', { p: py(c.pinyin) })
    : r === 'notone' ? tt('Верно! С тонами: {p}', { p: py(c.pinyin) }) : tt('Неверно. Правильный ответ на обороте.');
  if (r === 'notone') fb.className = 'type-fb ok';
  if (!flipped) flip();
  const sug = r === 'ok' || r === 'notone' ? '.g2' : '.g0';
  document.querySelectorAll('#gradeRow .btn').forEach(b => b.classList.remove('suggest'));
  const b = $('#gradeRow ' + sug); b.classList.add('suggest'); b.focus();
}
function flip() {
  if (!$('#card')) return;
  flipped = !flipped;
  $('#card').classList.toggle('flipped', flipped);
  if (flipped && !revealed) {
    revealed = true; $('#showRow').hidden = true; $('#gradeRow').hidden = false; $('#tools').hidden = false;
    const tr = $('#typeRow'); if (tr) tr.hidden = true;
    closeTip(); tipSoon('grade', 550);
    if (settings.autoSpeak) speak(cur().hanzi, cur().pinyin, true);
  }
}
function answer(known) {
  closeTip();
  const id = queue.shift(), c = cards.find(x => x.id === id), f = kf(), k = sk();
  undoStack.push({ id, prev: c[f], prevS: c.srs && c.srs[k] ? { ...c.srs[k] } : null, prevL: c.lapses ? { ...c.lapses } : undefined, requeued: !known, known, wasNew: !c[f] });
  const s = c.srs || (c.srs = {});
  if (known) {
    if (!c[f]) { s[k] = { l: 0, d: dayKey(-IVL[0]), i: IVL[0] }; log('learned'); sess.learned++; }   // новое слово — завтра первое повторение
    else if (!inPractice()) {
      // «сила памяти»: чем чаще слово забывали, тем медленнее растёт интервал
      const p = s[k] || { l: 0 }, lap = (c.lapses && c.lapses[k]) || 0, ease = Math.max(1.3, 2.5 - 0.3 * lap);
      const l = Math.min(p.l + 1, IVL.length - 1), prevI = p.i || IVL[p.l] || 1;
      const i = l <= 1 ? IVL[l] : Math.min(365, Math.max(l + 1, Math.round(Math.min(IVL[l] * 1.4, Math.max(IVL[l] * 0.5, prevI * ease)))));
      s[k] = { l, d: dayKey(-i), i };
    }
    c[f] = true;
  } else {
    if (c[f] && !inPractice()) c.lapses = { f: 0, r: 0, ...(c.lapses || {}), [k]: ((c.lapses && c.lapses[k]) || 0) + 1 };
    c[f] = false; delete s[k];                                                    // забыл — слово снова учим с нуля
  }
  if (!sess.t0) sess.t0 = Date.now();
  sess.n++; if (known) sess.ok++;
  if (!Object.keys(s).length) delete c.srs;
  saveCards();
  const before = todayStat().reviews || 0;
  log('reviews'); if (!known) { log('again'); queue.push(id); }   // «не знаю» вернётся в конец очереди
  if (before < goal() && before + 1 >= goal()) toast('Цель на сегодня выполнена! Серия: {n}', { n: streak() });
  flipped = revealed = false;
  renderStudy(); updateCount();
}
// Назад: отменяет последний ответ и снова показывает ту карточку
function undo() {
  const h = undoStack.pop(); if (!h) return;
  const c = cards.find(x => x.id === h.id); if (!c) return renderStudy();
  c[kf()] = h.prev; c.lapses = h.prevL;
  sess.n = Math.max(0, sess.n - 1); if (h.known) sess.ok = Math.max(0, sess.ok - 1); if (h.known && h.wasNew) sess.learned = Math.max(0, sess.learned - 1);
  if (h.prevS) (c.srs || (c.srs = {}))[sk()] = h.prevS; else if (c.srs) { delete c.srs[sk()]; if (!Object.keys(c.srs).length) delete c.srs; }
  saveCards();
  if (h.requeued) { const i = queue.lastIndexOf(h.id); if (i > -1) queue.splice(i, 1); log('again', -1); }
  log('reviews', -1);
  queue.unshift(h.id);
  flipped = revealed = false;
  renderStudy(); updateCount();
}
$('#undo').onclick = undo;
$('#modeSeg').onclick = e => {
  const b = e.target.closest('[data-mode]'); if (!b) return;
  settings.mode = b.dataset.mode; saveSettings(); buildQueue();
};
document.addEventListener('keydown', e => {
  if ($('#view-study').hidden || !queue.length || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]') || !menu.hidden) return;
  if (e.code === 'Space') { e.preventDefault(); flip(); }
  else if (revealed && (e.key === 'ArrowRight' || e.key === '2')) answer(true);
  else if (revealed && (e.key === 'ArrowLeft' || e.key === '1')) answer(false);
});
$('#autoSpeak').checked = settings.autoSpeak;
$('#autoSpeak').onchange = e => { settings.autoSpeak = e.target.checked; saveSettings(); };
$('#includeKnown').onchange = e => { includeKnown = e.target.checked; buildQueue(); };
$('#typeMode').checked = !!settings.typeMode;
$('#typeMode').onchange = e => { settings.typeMode = e.target.checked; saveSettings(); flipped = revealed = false; renderStudy(); };

/* ---------- Первое знакомство: приветствие и подсказки ---------- */
function renderWelcome(area) {
  area.innerHTML = `<div class="welcome">
      <div class="welcome-seal" aria-hidden="true"><b>汉</b><b>字</b></div>
      <h2>${tt('Добро пожаловать в HanziCards')}</h2>
      <p class="muted">${tt('Учите китайские иероглифы по карточкам. Слова, которые вы знаете, возвращаются всё реже — через 1, 3, 7 дней и дальше, поэтому запоминаются надолго.')}</p>
      <button class="btn primary wide" data-start="hsk">${tt('Начать с HSK 1 — 300 первых слов')}</button>
      <div class="w-alt"><button class="btn" data-start="lesson">${tt('Сначала урок «Знакомство»')}</button><button class="btn" data-start="own">${tt('Добавить свои слова')}</button></div>
      <div class="w-how">${tt('Как это работает')}</div>
      <ol class="w-steps">
        <li><span>1</span>${tt('Посмотрите на иероглиф и вспомните, что он значит')}</li>
        <li><span>2</span>${tt('Нажмите на карточку — увидите перевод, пиньинь и услышите произношение')}</li>
        <li><span>3</span>${tt('Отметьте «Знаю» или «Не знаю» — остальное приложение запомнит само')}</li>
      </ol>
    </div>`;
  area.onclick = e => {
    const b = e.target.closest('[data-start]'); if (!b) return;
    area.onclick = null;
    if (b.dataset.start === 'hsk') { addDeck('hsk3-1', true); settings.deck = 'all'; saveSettings(); showView('study'); }
    else if (b.dataset.start === 'lesson') startLesson(LESSONS[0] && LESSONS[0].id);
    else { showView('list'); $('#addBox').open = true; setTimeout(() => { const q = $('#dictQ'); if (q) q.focus(); }, 50); }
  };
}
// Подсказки: показываются один раз, привязаны к элементу. Кнопка «?» в шапке показывает их заново.
const TIPS = {
  card: ['#card', 'Вспомните значение и нажмите на карточку — она перевернётся.'],
  grade: ['#gradeRow', 'Отметьте честно. «Знаю» — слово вернётся завтра, потом через 3, 7 дней и реже. «Не знаю» — повторим ещё раз сегодня.'],
  sound: ['#soundBtn', 'Здесь можно выключить весь звук. Нажмите «Озвучить» дважды подряд — слово прозвучит медленнее.'],
  today: ['#today', 'Кружок — ваша цель на день. Выполняйте её каждый день, чтобы росла серия. Цель и колоду можно поменять рядом, в настройках учёбы.'],
  menu: ['#cardMenuBtn', 'Здесь можно изменить карточку, удалить её или убрать из своей колоды — прямо во время учёбы.'],
  lessons: ['#lessonsBody .lesson-card:not(.tone-card) .btn', 'Уроки — короткие игры на 5 минут: найди пару, собери предложение, пропущенное слово. Начните с первого.'],
  list: ['#addBox > summary', 'Добавляйте слова из словаря: откройте этот блок и введите слово по-русски, пиньинь или иероглиф.'],
  decks: ['#newDeckForm', 'Создайте свою колоду: например, «Слова из учебника». Добавляйте в неё слова через «Выбрать» на вкладке «Слова» и делитесь ссылкой.'],
  write: ['#hwBox', 'Рисуйте черты по порядку пальцем или мышью. Ошиблись три раза — появится подсказка.']
};
let tipEl = null;
function closeTip() { if (tipEl) { tipEl.remove(); tipEl = null; } }
function tip(key) {
  const tips = settings.tips || {};
  if (tips[key] || tipEl || document.querySelector('dialog[open]') || !TIPS[key]) return;
  const [sel, text] = TIPS[key], target = document.querySelector(sel);
  if (!target || !target.offsetParent) return;
  settings.tips = { ...tips, [key]: 1 }; saveSettings();
  tipEl = document.createElement('div'); tipEl.className = 'coach'; tipEl.setAttribute('role', 'dialog');
  tipEl.innerHTML = `<p>${esc(tt(text))}</p><div class="coach-row"><button class="linkbtn" data-off>${tt('Больше не показывать')}</button><button class="btn small primary" data-ok>${tt('Понятно')}</button></div><i class="coach-arrow"></i>`;
  document.body.appendChild(tipEl);
  const place = () => {
    if (!tipEl) return;
    const r = target.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    const below = r.bottom + h + 16 < innerHeight - (innerWidth <= 640 ? 70 : 0) || r.top < h + 16;
    const top = below ? r.bottom + 12 : r.top - h - 12;
    const left = Math.max(10, Math.min(innerWidth - w - 10, r.left + r.width / 2 - w / 2));
    tipEl.style.top = (top + scrollY) + 'px'; tipEl.style.left = left + 'px';
    tipEl.classList.toggle('above', !below);
    tipEl.querySelector('.coach-arrow').style.left = Math.max(16, Math.min(w - 16, r.left + r.width / 2 - left)) + 'px';
  };
  const rr = target.getBoundingClientRect();
  if (rr.top < 0 || rr.bottom > innerHeight) target.scrollIntoView({ block: 'center' });
  place(); requestAnimationFrame(place);
  tipEl.onclick = e => {
    if (e.target.closest('[data-off]')) { settings.tips = Object.fromEntries(Object.keys(TIPS).map(k => [k, 1])); saveSettings(); }
    if (e.target.closest('[data-ok],[data-off]')) closeTip();
  };
}
addEventListener('resize', closeTip);
const tipSoon = (key, ms = 350) => setTimeout(() => tip(key), ms);

// Кнопка «?»: справка и повтор подсказок
const guideDlg = document.createElement('dialog'); guideDlg.id = 'guideDlg'; document.body.appendChild(guideDlg);
function openGuide() {
  const rows = [['Учить', 'Карточки с интервальными повторениями. Кружок сверху — цель на день, «Повторить» — сколько слов ждут повторения.'],
    ['Уроки', 'Короткие игры по темам и тренировка тонов на слух.'], ['Писать', 'Прописи: рисуете иероглиф по чертам, приложение проверяет порядок.'],
    ['Слова', 'Все ваши слова, словарь для добавления новых и разбор иероглифа — нажмите на знак.'],
    ['Колоды', 'Готовые наборы HSK и ваши собственные колоды, которыми можно поделиться по ссылке.'], ['Прогресс', 'Сколько вы занимались и сколько слов выучили.']];
  guideDlg.innerHTML = `<h2 class="dlg-h">${tt('Как пользоваться')}</h2>
    <ol class="w-steps">
      <li><span>1</span>${tt('Посмотрите на иероглиф и вспомните, что он значит')}</li>
      <li><span>2</span>${tt('Нажмите на карточку — увидите перевод, пиньинь и услышите произношение')}</li>
      <li><span>3</span>${tt('Отметьте «Знаю» или «Не знаю» — остальное приложение запомнит само')}</li>
    </ol>
    <dl class="guide-list">${rows.map(([a, b]) => `<dt>${tt(a)}</dt><dd>${tt(b)}</dd>`).join('')}</dl>
    <p class="muted small">${tt('Клавиши на компьютере: пробел — перевернуть, ← — не знаю, → — знаю.')}</p>
    <div class="row end"><button class="btn primary" type="button" data-close>${tt('Понятно')}</button></div>`;
  guideDlg.onclick = e => { if (e.target === guideDlg || e.target.closest('[data-close]')) guideDlg.close(); };
  guideDlg.showModal();
}
/* ---------- Настройки ---------- */
function renderSettings() {
  updateSoundUI(); $('#setAuto').checked = settings.autoSpeak; $('#setBig').checked = !!settings.big;
  $('#setLang').innerHTML = Object.entries(LANGS).map(([k, n]) => `<button type="button" class="set-opt${k === settings.lang ? ' active' : ''}" data-lang="${k}" lang="${k}" aria-pressed="${k === settings.lang}">${esc(n)}</button>`).join('');
  document.querySelectorAll('#setTheme button').forEach(b => { const on = b.dataset.themeV === settings.theme; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
}
$('#helpBtn').onclick = () => { closeTip(); renderSettings(); $('#setDlg').showModal(); };
$('#setClose').onclick = () => $('#setDlg').close();
$('#setDlg').addEventListener('click', e => { if (e.target.id === 'setDlg') $('#setDlg').close(); });
$('#setSound').onchange = e => setMute(!e.target.checked);
$('#setAuto').onchange = e => { settings.autoSpeak = $('#autoSpeak').checked = e.target.checked; saveSettings(); };
$('#setBig').onchange = e => { settings.big = e.target.checked; saveSettings(); applyBig(); };
$('#setLang').onclick = e => { const b = e.target.closest('[data-lang]'); if (b) { setLang(b.dataset.lang); renderSettings(); } };
$('#setTheme').onclick = e => {
  const b = e.target.closest('[data-theme-v]'); if (!b) return;
  settings.theme = b.dataset.themeV; saveSettings(); applyTheme(); renderSettings();
  if (currentView === 'write') nextWrite();                    // перекрасить прописи под новую тему
};
$('#guideBtn').onclick = () => { $('#setDlg').close(); openGuide(); };
$('#tipsBtn').onclick = () => { $('#setDlg').close(); settings.tips = {}; saveSettings(); toast('Подсказки снова включены'); showView(currentView === 'lesson' ? 'lessons' : currentView); };

/* ---------- Меню карточки: убрать из колоды, изменить, удалить — не уходя со страницы ---------- */
const menu = document.createElement('div'); menu.className = 'pop-menu'; menu.hidden = true; menu.setAttribute('role', 'menu');
document.body.appendChild(menu);
const ICON = {
  out: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20l4-1L19 8a2.1 2.1 0 0 0-3-3L5 16z"/></svg>',
  skip: '<svg viewBox="0 0 24 24"><path d="M5 5l8 7-8 7zM15 5v14"/></svg>',
  know: '<svg viewBox="0 0 24 24"><path d="M5 12l4 4 10-10"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>'
};
function openMenu(anchor, items) {
  menu.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : `<button role="menuitem" data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.icon || ''}<span>${esc(it.label)}</span></button>`).join('');
  menu._items = items; menu.hidden = false;
  const r = anchor.getBoundingClientRect(), mw = menu.offsetWidth, mh = menu.offsetHeight;
  let top = r.bottom + 6 + scrollY; if (r.bottom + mh + 12 > innerHeight) top = r.top - mh - 6 + scrollY;
  menu.style.top = Math.max(8 + scrollY, top) + 'px';
  menu.style.left = Math.max(8, Math.min(innerWidth - mw - 8, r.right - mw)) + 'px';
  menu.querySelector('button').focus();
}
const closeMenu = () => { menu.hidden = true; };
menu.onclick = e => { const b = e.target.closest('button[data-i]'); if (!b) return; const it = menu._items[+b.dataset.i]; closeMenu(); it.fn(); };
document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) closeMenu(); });
addEventListener('resize', closeMenu);

function openCardMenu(c, anchor, ctx = 'study') {
  const items = [];
  for (const id of c.udecks || []) { const n = udeckName(id); if (n) items.push({ icon: ICON.out, label: tt('Убрать из колоды «{name}»', { name: n }), fn: () => removeFromUDeck(c, id, ctx) }); }
  items.push({ icon: ICON.edit, label: tt('Изменить'), fn: () => openEdit(c) });
  if (ctx === 'study') {
    if (!inPractice() && !c[kf()]) items.push({ icon: ICON.know, label: tt('Уже знаю — показать через неделю'), fn: () => knowLong(c) });
    if (queue.length > 1) items.push({ icon: ICON.skip, label: tt('Пропустить'), fn: () => { queue.push(queue.shift()); flipped = revealed = false; renderStudy(); } });
  }
  items.push('-', { icon: ICON.del, label: tt('Удалить карточку'), danger: true, fn: () => deleteCard(c, ctx) });
  openMenu(anchor, items);
}
function rerenderAfterEdit(ctx) {
  if (ctx === 'study') { flipped = revealed = false; renderStudy(); } else renderList();
  updateCount();
}
function removeFromUDeck(c, id, ctx) {
  const prev = c.udecks ? [...c.udecks] : undefined, qi = queue.indexOf(c.id);
  c.udecks = (c.udecks || []).filter(x => x !== id); if (!c.udecks.length) delete c.udecks;
  const leaves = ctx === 'study' && settings.deck === id && qi > -1;           // учим именно эту колоду — слово уходит из очереди
  if (leaves) queue = queue.filter(x => x !== c.id);
  saveCards(); rerenderAfterEdit(ctx);
  toast('Убрано из «{name}»', { name: udeckName(id) }, { label: 'Отменить', fn: () => {
    c.udecks = prev; saveCards(); if (leaves) queue.splice(Math.min(qi, queue.length), 0, c.id); rerenderAfterEdit(ctx);
  } });
}
function deleteCard(c, ctx) {
  const ci = cards.indexOf(c), qi = queue.indexOf(c.id);
  cards = cards.filter(x => x !== c); queue = queue.filter(x => x !== c.id); selected.delete(c.id);
  if (editingId === c.id) resetForm();
  saveCards(); rerenderAfterEdit(ctx);
  toast('Карточка удалена', null, { label: 'Отменить', fn: () => {
    cards.splice(Math.min(ci, cards.length), 0, c); if (qi > -1) queue.splice(Math.min(qi, queue.length), 0, c.id);
    saveCards(); rerenderAfterEdit(ctx);
  } });
}
function knowLong(c) {
  const f = kf(), k = sk(), prev = { k: c[f], s: c.srs && c.srs[k] ? { ...c.srs[k] } : null }, qi = queue.indexOf(c.id);
  c[f] = true; (c.srs || (c.srs = {}))[k] = { l: 2, d: dayKey(-IVL[2]) };
  queue = queue.filter(x => x !== c.id); saveCards(); rerenderAfterEdit('study');
  toast('Покажем снова через {n} дней', { n: IVL[2] }, { label: 'Отменить', fn: () => {
    c[f] = prev.k; if (prev.s) c.srs[k] = prev.s; else { delete c.srs[k]; if (!Object.keys(c.srs).length) delete c.srs; }
    if (qi > -1) queue.splice(Math.min(qi, queue.length), 0, c.id); saveCards(); rerenderAfterEdit('study');
  } });
}
// Окно «Изменить карточку» — правка прямо поверх текущего экрана
const editDlg = document.createElement('dialog'); editDlg.id = 'editDlg'; document.body.appendChild(editDlg);
function openEdit(c) {
  editDlg.innerHTML = `<form method="dialog" class="edit-form" autocomplete="off">
      <h2 class="dlg-h">${tt('Изменить карточку')}</h2>
      <div class="fields">
        <label><span>${tt('Иероглиф')}</span><input name="h" class="hanzi-input" required value="${esc(c.hanzi)}"></label>
        <label><span>${tt('Пиньинь')}</span><input name="p" required value="${esc(c.pinyin)}"></label>
        <label><span>${tt('Перевод')}</span><input name="t" required value="${esc(tx(c))}"></label>
      </div>
      <label class="ex-field"><span>${tt('Пример предложения (необязательно)')}</span><textarea name="e" rows="2">${esc(c.example || '')}</textarea></label>
      <div class="row end"><button class="btn" value="cancel" formnovalidate>${tt('Отмена')}</button><button class="btn primary" value="ok">${tt('Сохранить')}</button></div>
    </form>`;
  const ctx = currentView === 'study' ? 'study' : 'list';
  editDlg.onclose = () => {
    if (editDlg.returnValue !== 'ok') return;
    const f = editDlg.querySelector('form'), v = n => f.elements[n].value.trim();
    if (!v('h') || !v('p') || !v('t')) return;
    c.hanzi = v('h'); c.pinyin = v('p'); c.example = v('e');
    if (c.deck) c.trUser = { ...(c.trUser || {}), [settings.lang]: v('t') }; else c.ru = v('t');
    saveCards(); rerenderAfterEdit(ctx); toast('Сохранено');
  };
  editDlg.returnValue = ''; editDlg.showModal();
}

/* ---------- Выученные слова ---------- */
function renderLearned() {
  const f = kf(), q = $('#learnedSearch').value.trim().toLowerCase();
  const all = cards.filter(c => c[f]);
  document.querySelectorAll('#learnedSeg button').forEach(b => b.classList.toggle('active', b.dataset.mode === (rev() ? 'rev' : 'fwd')));
  $('#learnedCount').textContent = all.length;
  $('#practiceBtn').disabled = !all.length;
  const items = all.filter(c => !q || [c.hanzi, c.pinyin, tx(c), c.ru].some(v => (v || '').toLowerCase().includes(q)));
  $('#learnedList').innerHTML = items.length ? items.map(c => `
    <li class="item ${rev() ? 'r' : 'k'}">
      <div class="h">${esc(c.hanzi)}</div>
      <div><div class="p">${py(c.pinyin)}</div><div class="t">${esc(tx(c))}</div>${c.example ? `<div class="ex">${esc(c.example)}</div>` : ''}
        <div class="s"><span class="chip">${dueOf(c) <= dayKey() ? tt('повторить сегодня') : tt('повтор: {d}', { d: fmtDay(dueOf(c)) })}</span></div></div>
      <div class="actions">
        <button class="btn small" data-say="${c.id}">${tt('Звук')}</button>
        <button class="btn small" data-unlearn="${c.id}">${tt('В изучение')}</button>
      </div>
    </li>`).join('')
    : `<li class="empty">${all.length ? tt('Ничего не найдено') : tt('Пока нет выученных слов. Нажимайте «Знаю» во время изучения.')}</li>`;
}
$('#learnedSearch').oninput = renderLearned;
$('#learnedSeg').onclick = e => {
  const b = e.target.closest('[data-mode]'); if (!b) return;
  settings.mode = b.dataset.mode; saveSettings(); renderLearned();
};
$('#learnedList').onclick = e => {
  const { say, unlearn } = e.target.dataset;
  if (say) { const c = cards.find(x => x.id === say); speak(c.hanzi, c.pinyin); }
  if (unlearn) { const c = cards.find(x => x.id === unlearn); c[kf()] = false; if (c.srs) { delete c.srs[sk()]; if (!Object.keys(c.srs).length) delete c.srs; } saveCards(); renderLearned(); toast('Возвращено в изучение'); }
};
$('#openLearned').onclick = () => { practiceLearned = false; practiceSel = null; showView('learned'); };
$('#learnedBack').onclick = () => { practiceLearned = false; practiceSel = null; showView('study'); };
$('#practiceBtn').onclick = () => { practiceLearned = true; practiceSel = null; showView('study'); };   // тренировка только выученных
$('#exitPractice').onclick = () => { practiceLearned = false; practiceSel = null; buildQueue(); };

/* ---------- Hanzi Writer: порядок черт и письмо ---------- */
const chars = s => [...s].filter(ch => /\p{Script=Han}/u.test(ch));
function hwReady() {
  if (typeof HanziWriter !== 'undefined') return true;
  toast('Библиотека черт не загрузилась — нужен интернет'); return false;
}
const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function mount(el, text) {
  el.innerHTML = '';
  const cs = chars(text), size = Math.min(cs.length > 1 ? 150 : 240, Math.floor((Math.min(innerWidth, 760) - 48) / Math.min(cs.length, 2)) - 12);
  return cs.map(ch => {
    const d = document.createElement('div'); d.className = 'hw'; el.appendChild(d);
    return HanziWriter.create(d, ch, { width: size, height: size, padding: 8,
      strokeColor: cssv('--ink'), outlineColor: cssv('--outline'), radicalColor: cssv('--seal'),
      highlightColor: cssv('--accent'), drawingColor: cssv('--draw'), strokeAnimationSpeed: 1.2, delayBetweenStrokes: 250,
      onLoadCharDataError: () => toast('Нет данных черт для «{ch}»', { ch }) });
  });
}

// Окно с анимацией порядка черт
let dlgWriters = [];
function openStrokes(text) {
  if (!hwReady()) return;
  if (!chars(text).length) return toast('В карточке нет иероглифов');
  $('#strokeTitle').textContent = text;
  dlgWriters = mount($('#strokeBox'), text);
  dlgWriters.forEach(w => w.loopCharacterAnimation());
  $('#strokeDlg').showModal();
}
$('#strokeClose').onclick = () => $('#strokeDlg').close();
$('#strokeDlg').onclose = () => {
  dlgWriters.forEach(w => { try { w.pauseAnimation(); } catch {} });
  $('#strokeBox').innerHTML = '';
};
$('#strokeDlg').onclick = e => { if (e.target.id === 'strokeDlg') e.target.close(); };

// Вкладка «Писать»
let wq = { id: null, ws: [], cur: 0, err: 0, hints: 0 };
function nextWrite() {
  const area = $('#writeArea');
  const pool = cards.filter(c => inDeck(c) && chars(c.hanzi).length);
  if (!pool.length) {
    area.innerHTML = `<div class="empty"><strong>${tt('Нет карточек для письма')}</strong>${tt('Добавьте карточки с иероглифами.')}</div>`; return;
  }
  if (!hwReady()) { area.innerHTML = `<div class="empty"><strong>${tt('Нужен интернет')}</strong>${tt('Библиотека черт не загрузилась.')}</div>`; return; }
  const choices = pool.length > 1 ? pool.filter(c => c.id !== wq.id) : pool;
  // сначала слова, которые пора повторить, затем уже выученные, затем любые
  const t = dayKey(), due = choices.filter(c => c.known && dueOf(c, 'f') <= t), known = choices.filter(c => c.known);
  const from = due.length && Math.random() < .75 ? due : known.length && Math.random() < .6 ? known : choices;
  const c = from[Math.floor(Math.random() * from.length)];
  wq = { id: c.id, ws: [], cur: 0, err: 0, hints: 0 };
  area.innerHTML = `
    <div class="prompt"><div class="pinyin">${py(c.pinyin)}</div><div class="ru">${esc(tx(c))}</div></div>
    <div class="hwrow" id="hwBox"></div>
    <p class="status" id="wStatus">${tt('Рисуйте черты по порядку · ошибок:')} <span id="wErr">0</span></p>
    <div class="row center">
      <button class="btn small" id="wSay">${tt('Озвучить')}</button>
      <button class="btn small" id="wHint">${tt('Подсказка')}</button>
      <button class="btn small" id="wSkip">${tt('Пропустить')}</button>
      <button class="btn primary" id="wNext" hidden>${tt('Дальше')}</button>
    </div>`;
  wq.ws = mount($('#hwBox'), c.hanzi);
  startQuiz(0);
  $('#wSay').onclick = () => speak(c.hanzi, c.pinyin);
  $('#wHint').onclick = () => {
    const w = wq.ws[wq.cur]; wq.hints++;
    w.cancelQuiz(); w.animateCharacter({ onComplete: () => startQuiz(wq.cur) });
  };
  $('#wSkip').onclick = nextWrite;
  $('#wNext').onclick = nextWrite;
}
function startQuiz(i) {
  const w = wq.ws[i]; wq.cur = i;
  w.quiz({
    onMistake: () => { wq.err++; $('#wErr').textContent = wq.err; },
    onComplete: () => { i + 1 < wq.ws.length ? startQuiz(i + 1) : finishWrite(); }
  });
}
function finishWrite() {
  const st = $('#wStatus');
  st.className = 'status ok';
  st.textContent = tt('Верно! Ошибок: {e}, подсказок: {h}', { e: wq.err, h: wq.hints });
  $('#wHint').hidden = $('#wSkip').hidden = true; $('#wNext').hidden = false;
  log('writes'); log('mistakes', wq.err);
  if (settings.autoSpeak) { const c = cards.find(x => x.id === wq.id); speak(c.hanzi, c.pinyin, true); }
}

/* ---------- Список ---------- */
let editingId = null;
const deckShort = id => (anyDeck(id) || {}).short || '';
const statusOf = c => (c.known ? `<span class="chip on">${tt('Узнаю')}</span>` : '') + (c.knownRev ? `<span class="chip rev on">${tt('Вспоминаю')}</span>` : '')
  + (c.deck ? `<span class="chip deck">${esc(deckShort(c.deck))}</span>` : '')
  + (c.udecks || []).map(id => udeckName(id)).filter(Boolean).map(n => `<span class="chip udeck">${esc(n)}</span>`).join('');
function renderList() {
  updateCount();
  const q = $('#search').value.trim().toLowerCase();
  if (!cards.length) $('#addBox').open = true;
  fillListDeck();
  const items = cards.filter(c => deckMatch(c, listDeck) && (!q || [c.hanzi, c.pinyin, tx(c), c.ru, c.example].some(v => (v || '').toLowerCase().includes(q))));
  $('#list').innerHTML = items.length ? items.map(c => `
    <li class="item${c.known ? ' k' : ''}${c.knownRev ? ' r' : ''}${selectMode ? ' pickable' : ''}${selected.has(c.id) ? ' picked' : ''}" data-id="${c.id}">
      ${selectMode ? `<span class="pick"><input type="checkbox" tabindex="-1" ${selected.has(c.id) ? 'checked' : ''}></span>` : ''}
      <div class="h">${esc(c.hanzi)}</div>
      <div><div class="p">${py(c.pinyin)}</div><div class="t">${esc(tx(c))}</div>
        ${c.example ? `<div class="ex">${esc(c.example)}</div>` : ''}<div class="s">${statusOf(c)}</div></div>
      <div class="actions">
        <button class="icon-btn small" data-say="${c.id}" aria-label="${tt('Звук')}" title="${tt('Звук')}"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6"/></svg></button>
        <button class="icon-btn small" data-menu="${c.id}" aria-label="${tt('Действия с карточкой')}" title="${tt('Действия с карточкой')}"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg></button>
      </div>
    </li>`).join('')
    : `<li class="empty">${cards.length ? tt('Ничего не найдено') : tt('Список пуст — добавьте первую карточку выше')}</li>`;
  updateSelectUI();
}
$('#search').oninput = renderList;
$('#list').onclick = e => {
  if (selectMode) {                                   // в режиме выбора нажатие на карточку отмечает её
    const li = e.target.closest('.item'); if (!li) return;
    const id = li.dataset.id;
    selected.has(id) ? selected.delete(id) : selected.add(id);
    li.classList.toggle('picked', selected.has(id)); li.querySelector('input').checked = selected.has(id);
    updateSelectUI(); return;
  }
  const mb = e.target.closest('[data-menu]'); if (mb) return openCardMenu(cards.find(x => x.id === mb.dataset.menu), mb, 'list');
  const sb = e.target.closest('[data-say]'); if (sb) { const c = cards.find(x => x.id === sb.dataset.say); return speak(c.hanzi, c.pinyin); }
  const { say, edit, del } = e.target.dataset;
  const hz = e.target.closest('.item .h'); if (hz && window.Extras) return window.Extras.openDecomp(hz.textContent);
  if (say) { const c = cards.find(x => x.id === say); speak(c.hanzi, c.pinyin); }
  if (edit) startEdit(edit);
  if (del && confirm(tt('Удалить карточку?'))) {
    cards = cards.filter(c => c.id !== del); saveCards();
    if (editingId === del) resetForm();
    renderList(); toast('Удалено');
  }
};
/* ---------- Выбор карточек для отдельного изучения ---------- */
let selectMode = false;
const selected = new Set();
const visibleIds = () => [...document.querySelectorAll('#list .item')].map(li => li.dataset.id);
function updateSelectUI() {
  $('#selectBtn').textContent = tt(selectMode ? 'Готово' : 'Выбрать');
  $('#selectBtn').classList.toggle('on', selectMode);
  $('#selectBar').hidden = !selectMode;
  $('#selCount').textContent = tt('Выбрано: {n}', { n: selected.size });
  $('#selStudy').disabled = !selected.size;
  $('#selToDeck').disabled = !selected.size;
  $('#selFromDeck').hidden = !isUDeck(listDeck); $('#selFromDeck').disabled = !selected.size;
}
$('#selectBtn').onclick = () => { selectMode = !selectMode; if (!selectMode) selected.clear(); renderList(); };
$('#selAll').onclick = () => { visibleIds().forEach(id => selected.add(id)); renderList(); };   // все найденные поиском
$('#selNone').onclick = () => { selected.clear(); renderList(); };
$('#selStudy').onclick = () => {
  const ids = [...selected].filter(id => cards.some(c => c.id === id));
  if (!ids.length) return toast('Сначала выберите слова');
  practiceSel = ids; practiceLearned = false; showView('study');
};

function startEdit(id) {
  const c = cards.find(x => x.id === id); if (!c) return;
  editingId = id; $('#addBox').open = true;
  $('#fHanzi').value = c.hanzi; $('#fPinyin').value = c.pinyin; $('#fRu').value = tx(c); $('#fExample').value = c.example || '';
  $('#formTitle').textContent = tt('Редактирование');
  $('#fSubmit').textContent = tt('Сохранить');
  $('#fCancel').hidden = false;
  $('#addBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('#fHanzi').focus();
}
function resetForm() {
  editingId = null; $('#cardForm').reset();
  $('#formTitle').textContent = tt('Новая карточка');
  $('#fSubmit').textContent = tt('Добавить');
  $('#fCancel').hidden = true;
}
$('#fCancel').onclick = resetForm;
$('#cardForm').onsubmit = e => {
  e.preventDefault();
  const data = { hanzi: $('#fHanzi').value.trim(), pinyin: $('#fPinyin').value.trim(), ru: $('#fRu').value.trim(), example: $('#fExample').value.trim() };
  if (!data.hanzi || !data.pinyin || !data.ru) return;
  if (editingId) {
    const c = cards.find(x => x.id === editingId), { ru, ...rest } = data;
    Object.assign(c, rest);
    if (c.deck) c.trUser = { ...(c.trUser || {}), [settings.lang]: ru };   // правка перевода слова колоды — только для текущего языка
    else c.ru = ru;
    toast('Сохранено');
  } else { cards.unshift(norm(data)); toast('Добавлено'); }
  saveCards(); resetForm(); renderList(); $('#fHanzi').focus();
};

/* ---------- Экспорт / импорт ---------- */
$('#exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify({ version: 2, cards, stats, lessons: lessonProgress, userDecks }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `hanzi-cards-${dayKey()}.json`;
  a.click(); URL.revokeObjectURL(a.href);
  settings.lastBackup = Date.now(); saveSettings();
};
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data) ? data : data.cards;   // понимает и старый формат (массив)
    if (!Array.isArray(list)) throw 0;
    const have = new Set(cards.map(c => c.hanzi + '|' + c.pinyin));
    let added = 0;
    for (const d of list) {
      if (!d || !d.hanzi || !d.pinyin || (!d.ru && !d.tr)) continue;
      const n = norm({ ...d, id: undefined, udecks: Array.isArray(d.udecks) ? d.udecks.filter(x => UDECK_ID.test(x)) : undefined });
      if (have.has(n.hanzi + '|' + n.pinyin)) {          // карточка уже есть — только добавим её принадлежность к своим колодам
        const ex = cards.find(c => c.hanzi === n.hanzi && c.pinyin === n.pinyin);
        if (ex && n.udecks) ex.udecks = [...new Set([...(ex.udecks || []), ...n.udecks])];
        continue;
      }
      cards.push(n); have.add(n.hanzi + '|' + n.pinyin); added++;
    }
    if (data.stats && data.stats.days && !Object.keys(stats.days).length) { stats = data.stats; write(KEYS.stats, stats); }
    if (data.lessons && !Object.keys(lessonProgress).length) { lessonProgress = data.lessons; saveLessons(); }
    if (Array.isArray(data.userDecks)) {
      data.userDecks.forEach(d => { if (d && UDECK_ID.test(d.id) && d.name && !userDecks.some(x => x.id === d.id)) userDecks.push({ id: d.id, name: String(d.name).slice(0, 40), created: d.created || Date.now() }); });
      saveUserDecks();
    }
    saveCards(); renderList(); toast('Импортировано: {n}', { n: added });
  } catch { toast('Не удалось прочитать файл'); }
  e.target.value = '';
};

/* ---------- Статистика ---------- */
const goal = () => settings.goal || 20;
// день засчитывается в серию, если выполнена цель или пройден урок
const active = i => { const d = stats.days[dayKey(i)]; return d && ((d.reviews || 0) >= goal() || d.lessons > 0); };
function streak() { let n = 0, i = active(0) ? 0 : 1; while (active(i)) { n++; i++; } return n; }
function bestStreak() {
  const ds = Object.keys(stats.days).sort(); let best = 0, run = 0, prev = null;
  for (const d of ds) {
    const x = stats.days[d]; if (!((x.reviews || 0) >= goal() || x.lessons > 0)) { run = 0; prev = d; continue; }
    run = prev && (new Date(d) - new Date(prev)) / 864e5 === 1 && run ? run + 1 : 1; best = Math.max(best, run); prev = d;
  }
  return Math.max(best, streak());
}
// Достижения: [ключ, иконка, название, текущее значение, цель]
function achievements() {
  const known = cards.filter(c => c.known).length, bs = bestStreak();
  const lessonsDone = LESSONS.filter(l => lessonProgress[l.id]).length, lessons3 = LESSONS.filter(l => (lessonProgress[l.id] || {}).stars === 3).length;
  const writes = Object.values(stats.days).reduce((a, d) => a + (d.writes || 0), 0), tones = (lessonProgress.__tones || {}).best || 0;
  return [
    ['w10', '十', 'Первые 10 слов', known, 10], ['w50', '五十', '50 слов', known, 50], ['w100', '百', '100 слов', known, 100],
    ['w300', '三百', '300 слов — весь HSK 1', known, 300], ['w1000', '千', '1000 слов', known, 1000],
    ['s3', '3', 'Серия 3 дня', bs, 3], ['s7', '7', 'Неделя без пропусков', bs, 7], ['s30', '30', 'Месяц без пропусков', bs, 30],
    ['l1', '课', 'Первый урок', lessonsDone, 1], ['l3', '★', 'Все уроки на три звезды', lessons3, LESSONS.length || 1],
    ['t90', 'ˇ', 'Тоны на 90%', tones, 90], ['wr50', '写', '50 прописей', writes, 50],
    ['ud', '★', 'Своя колода', userDecks.length, 1]
  ];
}
// Прогноз по колодам: когда будут выучены все слова при нынешнем темпе
function forecasts() {
  const pace7 = Array.from({ length: 7 }, (_, i) => (stats.days[dayKey(i)] || {}).learned || 0).reduce((a, b) => a + b, 0) / 7;
  return [...DECKS, ...PREMIUM].map(d => {
    const mine = cards.filter(c => c.deck === d.id); if (!mine.length) return null;
    const left = mine.filter(c => !c.known).length;
    const pace = pace7 >= 0.5 ? pace7 : 0, perDay = pace || Math.max(1, settings.batch || 10);
    const date = dayKey(-Math.ceil(left / perDay));
    return { d, total: mine.length, left, pace, date };
  }).filter(Boolean);
}
function renderStats() {
  const t = todayStat(), n = cards.length;
  const known = cards.filter(c => c.known).length, knownRev = cards.filter(c => c.knownRev).length;
  const acc = t.reviews ? Math.round((t.reviews - (t.again || 0)) / t.reviews * 100) + '%' : '—';
  const days = Array.from({ length: 14 }, (_, k) => 13 - k).map(i => {
    const d = stats.days[dayKey(i)] || {};
    return { v: (d.reviews || 0) + (d.writes || 0) + (d.lessons || 0), label: dayKey(i).slice(8) };
  });
  const max = Math.max(1, ...days.map(d => d.v));
  const bar = (k, g) => `<div class="stack"><i style="width:${k / Math.max(1, n) * 100}%;background:${g}"></i></div>`;
  const st = streak(), ach = achievements(), got = ach.filter(a => a[3] >= a[4]).length;
  const fc = forecasts();
  $('#statsBody').innerHTML = `
    <div class="stat-hero">
      <div class="hero-main"><div class="hero-flame${st ? ' on' : ''}"><svg viewBox="0 0 24 24"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.5 1 2.5 2 3 0-3 0-5.5 1-8.5z"/></svg></div>
        <div><b>${st}</b><span>${tt('дней подряд')}</span></div></div>
      <div class="hero-side"><div><b>${known}</b><span>${tt('слов выучено')}</span></div><div><b>${t.reviews || 0}</b><span>${tt('ответов сегодня')}</span></div></div>
      <button class="btn small" id="shareStats"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M5 13v6h14v-6"/></svg>${tt('Поделиться успехами')}</button>
    </div>
    ${fc.length ? `<div class="panel-title">${tt('Прогноз')}</div><div class="forecast">${fc.map(f => `<div class="fc-row">
        <div class="fc-top"><b>${esc(f.d.short || L(f.d.title))}</b><span class="muted">${tt('выучено {a} из {b}', { a: f.total - f.left, b: f.total })}</span></div>
        <div class="meter"><i style="width:${(f.total - f.left) / f.total * 100}%"></i></div>
        <p class="muted">${!f.left ? tt('Все слова выучены — отлично!') : f.pace ? tt('В вашем темпе ({p} новых в день) — примерно к {d}.', { p: Math.round(f.pace * 10) / 10, d: fmtDay(f.date) }) : tt('Если учить по {p} новых слов в день — примерно к {d}.', { p: Math.max(1, settings.batch || 10), d: fmtDay(f.date) })}</p></div>`).join('')}</div>` : ''}
    <div class="panel-title">${tt('Достижения')} <span class="muted">${got} / ${ach.length}</span></div>
    <div class="ach">${ach.map(([k, ic, name, v, goalV]) => { const ok = v >= goalV; return `<div class="ach-i${ok ? ' ok' : ''}" title="${esc(tt(name))}">
        <div class="ach-b">${esc(ic)}</div><div class="ach-n">${esc(tt(name))}</div>${ok ? '' : `<div class="ach-p"><i style="width:${Math.min(100, v / goalV * 100)}%"></i></div><div class="ach-v">${Math.min(v, goalV)} / ${goalV}</div>`}</div>`; }).join('')}</div>
    <div class="panel-title">${tt('Сегодня')}</div>
    <div class="tiles">
      <div class="tile"><b>${acc}</b><span>${tt('точность сегодня')}</span></div>
      <div class="tile"><b>${dueCount()}</b><span>${tt('повторить сегодня')}</span></div>
      <div class="tile"><b>${t.writes || 0}</b><span>${tt('написано сегодня')}</span></div>
      <div class="tile"><b>${Object.entries(lessonProgress).reduce((a, [k, p]) => a + (k.startsWith('__') ? 0 : p.runs || 0), 0)}</b><span>${tt('уроков пройдено')}</span></div>
    </div>
    <div class="panel-title">${tt('Прогресс колоды (всего {n})', { n })}</div>
    <div class="legend"><span>${tt('Иероглиф → смысл:')} ${known}</span></div>${bar(known, 'var(--accent)')}
    <div class="legend"><span>${tt('Пиньинь → иероглиф:')} ${knownRev}</span></div>${bar(knownRev, 'var(--t4)')}
    <div class="panel-title">${tt('Активность за 14 дней')}</div>
    <div class="bars">${days.map(d => `<div class="bar" title="${d.v}"><i class="${d.v ? '' : 'zero'}" style="height:${d.v / max * 80}%"></i>${d.label}</div>`).join('')}</div>`;
  $('#shareStats').onclick = shareProgress;
}
// Картинка «Мои успехи» 1080×1080 для соцсетей
async function shareProgress() {
  try { await document.fonts.ready; } catch {}
  const S = 1080, cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d');
  const known = cards.filter(c => c.known).length, st = streak();
  const sample = cards.filter(c => c.known && [...c.hanzi].length === 1).slice(-6).map(c => c.hanzi);
  x.fillStyle = '#1E42C8'; x.fillRect(0, 0, S, S);
  x.fillStyle = '#FFFFFF'; roundRect(x, 60, 60, S - 120, S - 120, 56); x.fill();
  // печать
  x.save(); x.translate(150, 170); x.rotate(-0.06); x.fillStyle = '#C23B2E'; roundRect(x, -50, -64, 100, 128, 16); x.fill();
  x.fillStyle = '#fff'; x.font = '700 46px "LXGW WenKai GB Screen", "Kaiti SC", serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('汉', 0, -28); x.fillText('字', 0, 30); x.restore();
  x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillStyle = '#0E1B3D'; x.font = '600 44px Onest, system-ui, sans-serif'; x.fillText('HanziCards', 230, 186);
  x.textAlign = 'center'; x.fillStyle = '#1E42C8'; x.font = '700 260px Geologica, system-ui, sans-serif'; x.fillText(String(known), S / 2, 560);
  x.fillStyle = '#0E1B3D'; x.font = '500 52px Onest, system-ui, sans-serif'; x.fillText(tt('иероглифов уже знаю'), S / 2, 650);
  if (st) { x.fillStyle = '#B4530A'; x.font = '600 44px Onest, system-ui, sans-serif'; x.fillText(tt('Серия: {n} дн.', { n: st }), S / 2, 730); }
  if (sample.length) { x.fillStyle = '#5B6785'; x.font = '400 72px "LXGW WenKai GB Screen", "Kaiti SC", serif'; x.fillText(sample.join('  '), S / 2, 850); }
  x.fillStyle = '#5B6785'; x.font = '400 34px Onest, system-ui, sans-serif'; x.fillText(location.host + location.pathname.replace(/\/$/, ''), S / 2, 950);
  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  const file = new File([blob], 'hanzicards.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], text: tt('Учу китайский в HanziCards') }); return; } catch {} }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'hanzicards.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function roundRect(x, l, t, w, h, r) { x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r); x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath(); }

/* ---------- Колоды ---------- */
function renderDecks() {
  renderMyDecks();
  if (!Array.isArray(window.DECKS)) {
    $('#decksBody').innerHTML = '<div class="empty"><strong>' + tt('Файл decks.js не загрузился') + '</strong>' + tt('Он должен лежать рядом с index.html. Загрузите его в репозиторий и обновите страницу.') + '</div>';
    return;
  }
  $('#decksBody').innerHTML = DECKS.length ? DECKS.map(d => {
    const mine = cards.filter(c => c.deck === d.id), have = mine.length, known = mine.filter(c => c.known).length;
    return `<div class="form deck">
      <div class="deck-top"><div class="deck-badge">${esc(d.short || tt('Колода'))}</div>
        <div><h2>${esc(L(d.title))}</h2><p class="muted">${esc(L(d.desc))}</p></div></div>
      <div><div class="meter"><i style="width:${have ? known / d.cards.length * 100 : 0}%"></i></div>
        <div class="deck-meta">${tt('В колоде слов: {a} · добавлено: {b} · выучено: {c}', { a: d.cards.length, b: have, c: known })}</div></div>
      <div class="row">
        <button class="btn primary" data-add="${d.id}" ${have >= d.cards.length ? 'disabled' : ''}>${have >= d.cards.length ? tt('Все слова добавлены') : have ? tt('Добавить недостающие') : tt('Добавить в мои карточки')}</button>
        ${have ? `<button class="btn danger" data-rm="${d.id}">${tt('Убрать колоду')}</button>` : ''}
      </div></div>`;
  }).join('') : `<div class="empty">${tt('Готовых колод пока нет')}</div>`;
  renderPremium();
}
// Платные колоды HSK 2–3
function renderPremium() {
  const A = window.Auth, logged = !!(A && A.user), prem = !!(A && A.premium);
  $('#premiumBody').innerHTML = PREMIUM.map(d => {
    const mine = cards.filter(c => c.deck === d.id), have = mine.length, known = mine.filter(c => c.known).length;
    const btn = !A ? '' : !logged ? `<button class="btn primary" data-plogin>${tt('Войти, чтобы открыть')}</button>`
      : !prem ? `<button class="btn primary" data-pbuy="${d.id}">${tt('Открыть доступ')}</button>`
      : have && (settings.premDone || {})[d.id] ? `<button class="btn primary" disabled>${tt('Все слова добавлены')}</button>`
      : `<button class="btn primary" data-padd="${d.id}">${have ? tt('Добавить недостающие') : tt('Добавить в мои карточки')}</button>`;
    return `<div class="form deck premium-deck">
      <div class="deck-top"><div class="deck-badge prem">${esc(d.short)}</div>
        <div><h2>${esc(L(d.title))} ${prem ? '' : '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>'}</h2><p class="muted">${esc(L(d.desc))}</p></div></div>
      <div><div class="meter"><i style="width:${have ? known / d.count * 100 : 0}%"></i></div>
        <div class="deck-meta">${tt('В колоде слов: {a} · добавлено: {b} · выучено: {c}', { a: d.count, b: have, c: known })}</div></div>
      <div class="row">${btn}${have ? `<button class="btn danger" data-rm="${d.id}">${tt('Убрать колоду')}</button>` : ''}</div></div>`;
  }).join('');
}
$('#premiumBody').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.rm) return removeDeck(b.dataset.rm);
  if ('plogin' in b.dataset) return $('#acctBtn').click();
  if (b.dataset.pbuy) return openPremium();
  if (b.dataset.padd) {
    b.disabled = true;
    try {
      const { data, error } = await window.Auth.sb.from('premium_decks').select('cards').eq('id', b.dataset.padd).single();
      if (error || !data) throw error;
      const have = new Set(cards.map(c => c.hanzi + '|' + c.pinyin)); let added = 0;
      for (const [hanzi, pinyin, tr] of data.cards) {
        if (have.has(hanzi + '|' + pinyin)) continue;
        cards.push(norm({ hanzi, pinyin, ru: tr.ru, tr, deck: b.dataset.padd })); added++;
      }
      settings.premDone = { ...(settings.premDone || {}), [b.dataset.padd]: true }; saveSettings();
      saveCards(); updateCount(); renderDecks(); toast('Добавлено карточек: {n}', { n: added });
    } catch (err) { console.warn(err); toast('Не удалось загрузить колоду'); b.disabled = false; }
  }
};
function openPremium() {
  const C = window.SUPABASE_CONFIG || {}, P = C.premium || {};
  $('#premiumInfo').innerHTML = `
    <p>${tt('Премиум открывает колоды HSK 2 и HSK 3 — 700 слов с переводом, озвучкой и интервальными повторениями.')}</p>
    ${P.price ? `<p class="prem-price">${esc(P.price)}</p>` : ''}
    <p class="muted">${tt('Онлайн-оплата скоро появится. Чтобы получить доступ сейчас, напишите нам — укажите email, с которым вы входите.')}</p>
    ${P.contact ? `<a class="btn primary wide" href="${esc(P.contact)}" target="_blank" rel="noopener">${tt('Написать')}</a>` : ''}`;
  $('#premiumDlg').showModal();
}
$('#decksBody').onclick = e => {
  const { add, rm } = e.target.dataset;
  if (add) addDeck(add);
  if (rm) removeDeck(rm);
};
function addDeck(id, quiet) {
  const d = DECKS.find(x => x.id === id); if (!d) return;
  const have = new Set(cards.map(c => c.hanzi + '|' + c.pinyin));
  let added = 0;
  for (const [hanzi, pinyin, tr, example] of d.cards) {
    if (have.has(hanzi + '|' + pinyin)) continue;      // уже есть — не дублируем
    cards.push(norm({ hanzi, pinyin, ru: tr.ru, tr, example: example || '', deck: id })); added++;
  }
  saveCards(); updateCount(); if (currentView === 'decks') renderDecks();
  if (quiet) return toast('Добавлено карточек: {n}', { n: added });
  added ? toast('Добавлено карточек: {n}', { n: added }) : toast('Все слова уже есть в ваших карточках');
}
function removeDeck(id) {
  const n = cards.filter(c => c.deck === id).length;
  if (!confirm(tt('Удалить {n} карточек этой колоды вместе с их прогрессом? Ваши собственные карточки не тронутся.', { n }))) return;
  cards = cards.filter(c => c.deck !== id); saveCards(); updateCount(); renderDecks(); toast('Колода убрана');
}

/* ---------- Свои колоды: интерфейс ---------- */
let listDeck = 'all';                                  // фильтр списка на вкладке «Карточки»
function fillListDeck() {
  const opts = [['all', tt('Все карточки')], ['own', tt('Мои карточки')],
    ...[...DECKS, ...PREMIUM].filter(d => cards.some(c => c.deck === d.id)).map(d => [d.id, L(d.title)]), ...userDecks.map(d => [d.id, d.name])];
  if (!opts.some(o => o[0] === listDeck)) listDeck = 'all';
  $('#listDeck').innerHTML = opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
  $('#listDeck').value = listDeck;
}
$('#listDeck').onchange = e => { listDeck = e.target.value; renderList(); };

function createDeck(name) {
  name = String(name || '').trim().slice(0, 40);
  if (!name) { toast('Введите название колоды'); return null; }
  const d = { id: 'u_' + uid(), name, created: Date.now() };
  userDecks.push(d); saveUserDecks();
  return d;
}
function renderMyDecks() {
  $('#myDecks').innerHTML = userDecks.length ? userDecks.map(d => {
    const mine = cards.filter(c => (c.udecks || []).includes(d.id)), known = mine.filter(c => c.known).length;
    return `<div class="form deck">
      <div class="deck-top"><div class="deck-badge mine">★</div>
        <div><h2>${esc(d.name)}</h2><p class="muted">${tt('Слов: {n} · выучено: {k}', { n: mine.length, k: known })}</p></div></div>
      <div class="meter"><i style="width:${mine.length ? known / mine.length * 100 : 0}%"></i></div>
      <div class="row">
        <button class="btn primary" data-ud-study="${esc(d.id)}" ${mine.length ? '' : 'disabled'}>${tt('Учить')}</button>
        <button class="btn small" data-ud-open="${esc(d.id)}">${tt('Открыть в карточках')}</button>
        <button class="btn small" data-ud-share="${esc(d.id)}" ${mine.length ? '' : 'disabled'}>${tt('Поделиться')}</button>
        <button class="btn small" data-ud-rename="${esc(d.id)}">${tt('Переименовать')}</button>
        <button class="btn small danger" data-ud-del="${esc(d.id)}">${tt('Удалить колоду')}</button>
      </div></div>`;
  }).join('') : `<p class="muted">${tt('У вас пока нет своих колод. Создайте первую и добавляйте в неё слова через «Выбрать» на вкладке «Слова».')}</p>`;
}
$('#newDeckForm').onsubmit = e => {
  e.preventDefault();
  if (!createDeck($('#newDeckName').value)) return;
  $('#newDeckName').value = ''; renderMyDecks(); toast('Колода создана');
};
$('#myDecks').onclick = e => {
  const hit = k => e.target.closest(`[data-${k}]`);
  let b;
  if ((b = hit('ud-study'))) {                         // изучать только слова этой колоды
    settings.deck = b.dataset.udStudy; saveSettings(); practiceLearned = false; practiceSel = null; showView('study');
  } else if ((b = hit('ud-open'))) {
    listDeck = b.dataset.udOpen; showView('list');
  } else if ((b = hit('ud-share'))) {
    window.Extras && window.Extras.shareDeck(b.dataset.udShare);
  } else if ((b = hit('ud-rename'))) {
    const d = userDecks.find(x => x.id === b.dataset.udRename);
    const nn = prompt(tt('Новое название колоды'), d.name);
    if (nn !== null && nn.trim()) { d.name = nn.trim().slice(0, 40); saveUserDecks(); renderMyDecks(); toast('Колода переименована'); }
  } else if ((b = hit('ud-del'))) {
    const id = b.dataset.udDel, d = userDecks.find(x => x.id === id);
    if (!confirm(tt('Удалить колоду «{name}»? Сами карточки останутся.', { name: d.name }))) return;
    userDecks = userDecks.filter(x => x.id !== id); saveUserDecks();
    cards.forEach(c => { if (c.udecks) { c.udecks = c.udecks.filter(x => x !== id); if (!c.udecks.length) delete c.udecks; } });
    saveCards();
    if (settings.deck === id) { settings.deck = 'all'; saveSettings(); }
    if (listDeck === id) listDeck = 'all';
    renderMyDecks(); toast('Колода удалена');
  }
};

// добавление выбранных на вкладке «Карточки» слов в свою колоду
function openDeckPicker() {
  if (!selected.size) return toast('Сначала выберите слова');
  $('#deckPickInfo').textContent = tt('Выбрано слов: {n}', { n: selected.size });
  $('#deckPickList').innerHTML = userDecks.length
    ? userDecks.map(d => `<button class="btn wide" data-addto="${esc(d.id)}">${esc(d.name)} <span class="muted">(${cards.filter(c => (c.udecks || []).includes(d.id)).length})</span></button>`).join('')
    : `<p class="muted">${tt('Колод пока нет — создайте первую ниже.')}</p>`;
  $('#deckPickName').value = '';
  $('#deckPickDlg').showModal();
}
function addSelectedToDeck(id) {
  const name = udeckName(id); let n = 0;
  selected.forEach(cid => {
    const c = cards.find(x => x.id === cid);
    if (c && !(c.udecks || []).includes(id)) { c.udecks = [...(c.udecks || []), id]; n++; }
  });
  saveCards(); selected.clear(); $('#deckPickDlg').close(); renderList();
  toast('Добавлено в «{name}»: {n}', { name, n });
}
$('#selToDeck').onclick = openDeckPicker;
$('#deckPickList').onclick = e => { const b = e.target.closest('[data-addto]'); if (b) addSelectedToDeck(b.dataset.addto); };
$('#deckPickNew').onsubmit = e => { e.preventDefault(); const d = createDeck($('#deckPickName').value); if (d) addSelectedToDeck(d.id); };
$('#deckPickClose').onclick = () => $('#deckPickDlg').close();
$('#deckPickDlg').onclick = e => { if (e.target.id === 'deckPickDlg') e.target.close(); };
$('#selFromDeck').onclick = () => {                    // убрать выбранные слова из открытой своей колоды
  let n = 0;
  selected.forEach(cid => {
    const c = cards.find(x => x.id === cid);
    if (c && (c.udecks || []).includes(listDeck)) { c.udecks = c.udecks.filter(x => x !== listDeck); if (!c.udecks.length) delete c.udecks; n++; }
  });
  saveCards(); selected.clear(); renderList(); toast('Убрано из колоды: {n}', { n });
};

/* ---------- Уроки и мини-игры ---------- */
const LESSONS = window.LESSONS || [];
let lessonProgress = read(KEYS.lessons, {});
const saveLessons = () => write(KEYS.lessons, lessonProgress);
const hsk = new Map();                                   // слова колоды HSK: иероглиф → { hanzi, pinyin, tr, deck }
for (const d of DECKS) for (const [h, p, tr] of d.cards) if (!hsk.has(h)) hsk.set(h, { hanzi: h, pinyin: p, tr, deck: d.id });
const wtx = w => w.tr[settings.lang] || w.tr.ru;
const pys = str => String(str).split(/(\s+|[.?!,，。？])/).map(p => /^[\s.?!,，。？]*$/.test(p) ? esc(p) : py(p)).join('');
let ls = null;                                           // текущее прохождение урока
function audioOK() {
  if (settings.mute) return false;
  if (audioIdx) return true;
  if (!('speechSynthesis' in window)) return false;
  const v = speechSynthesis.getVoices();
  return !v.length || v.some(x => /^zh/i.test(x.lang));
}

const LESSON_SIGN = { l1: '名', l2: '家', l3: '茶', l4: '日', l5: '车', l6: '早' };
function renderLessons() {
  const box = $('#lessonsBody');
  if (!Array.isArray(window.LESSONS)) {
    box.innerHTML = `<div class="empty"><strong>${tt('Файл lessons.js не загрузился')}</strong>${tt('Он должен лежать рядом с index.html. Загрузите его в репозиторий и обновите страницу.')}</div>`;
    return;
  }
  const tb = lessonProgress.__tones;
  const toneCard = `<div class="form deck lesson-card tone-card">
      <div class="deck-top"><div class="deck-badge tone-badge" aria-hidden="true"><b class="t1">ā</b><b class="t2">á</b><b class="t3">ǎ</b><b class="t4">à</b></div>
        <div><h2>${tt('Тренировка тонов')}</h2><p class="muted">${tt('Слушайте слово и отмечайте тон каждого слога')}</p></div></div>
      <div class="lesson-meta"><span class="muted">${tb ? tt('Лучший результат: {n}%', { n: tb.best }) : tt('10 слов за раунд')}</span></div>
      <div class="row"><button class="btn primary" id="startTones">${tt('Начать')}</button></div></div>`;
  box.innerHTML = toneCard + (LESSONS.length ? LESSONS.map((l, i) => {
    const pr = lessonProgress[l.id], stars = pr ? pr.stars : 0;
    return `<div class="form deck lesson-card">
      <div class="deck-top"><div class="deck-badge" aria-hidden="true">${esc(LESSON_SIGN[l.id] || [...l.words[0]][0])}</div>
        <div><h2>${esc(L(l.title))}</h2><p class="muted">${esc(L(l.desc))}</p></div></div>
      <div class="lesson-meta"><span class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>
        <span class="muted">${tt('Слов: {n}', { n: l.words.length })} · ${tt('Предложений: {n}', { n: l.sentences.length })}</span></div>
      <div class="row"><button class="btn primary" data-lesson="${l.id}">${pr ? tt('Пройти снова') : tt('Начать')}</button></div>
    </div>`;
  }).join('') : `<div class="empty">${tt('Пока нет уроков')}</div>`);
}
$('#lessonsBody').onclick = e => {
  if (e.target.closest('#startTones')) return startTones();
  const b = e.target.closest('[data-lesson]'); if (b) startLesson(b.dataset.lesson);
};

/* ---------- Тренировка тонов ---------- */
const BASE = { 'ā': 'a', 'á': 'a', 'ǎ': 'a', 'à': 'a', 'ē': 'e', 'é': 'e', 'ě': 'e', 'è': 'e', 'ī': 'i', 'í': 'i', 'ǐ': 'i', 'ì': 'i', 'ō': 'o', 'ó': 'o', 'ǒ': 'o', 'ò': 'o',
  'ū': 'u', 'ú': 'u', 'ǔ': 'u', 'ù': 'u', 'ǖ': 'ü', 'ǘ': 'ü', 'ǚ': 'ü', 'ǜ': 'ü' };
const plain = s => [...s].map(ch => BASE[ch.toLowerCase()] || ch.toLowerCase()).join('');
const sylls = p => String(p).replace(/['’\s]/g, '').match(SYL) || [];
let tq = null;
function startTones() {
  if (settings.mute) return toast('Для этой тренировки нужен звук', null, { label: 'Включить', fn: () => { setMute(false); startTones(); } });
  const ok = w => { const ss = sylls(w.pinyin); if (!ss.length || ss.length > 3 || ss.join('').length !== w.pinyin.replace(/['’\s]/g, '').length) return false;
    const t = ss.map(toneOf); return !t.some((x, i) => x === 3 && t[i + 1] === 3) && !/[一不]/.test(w.hanzi) && (!audioIdx || audioKey(w.hanzi, w.pinyin)); };
  const mine = cards.filter(c => c.known && ok(c));
  const base = [...hsk.values()].filter(ok);
  const pick = shuffle(mine.slice()).slice(0, 6);
  const rest = shuffle(base.filter(w => !pick.some(c => c.hanzi === w.hanzi))).slice(0, 10 - pick.length);
  tq = { list: shuffle([...pick, ...rest]).map(w => ({ hanzi: w.hanzi, pinyin: w.pinyin, tr: w.tr, ru: w.ru, trUser: w.trUser })), i: 0, ok: 0, total: 0, missed: [] };
  tq.list.forEach(w => prefetchAudio(w.hanzi, w.pinyin));
  showView('lesson'); toneQ();
}
function toneQ() {
  const w = tq.list[tq.i], ss = sylls(w.pinyin);
  tq.sel = ss.map(() => 0); tq.done = false;
  $('#lessonTitle').textContent = tt('Тренировка тонов');
  $('#lessonStage').textContent = tt('Вопрос {a} из {b}', { a: tq.i + 1, b: tq.list.length });
  $('#lessonBar').style.width = (tq.i / tq.list.length * 100) + '%';
  $('#lessonArea').innerHTML = `
    <div class="prompt-box tone-box">
      ${grid(w.hanzi, 'small')}
      <div class="muted">${esc(tx(w))}</div>
      <button class="btn" id="tPlay">▶ ${tt('Послушать ещё раз')}</button>
    </div>
    <div class="tone-rows">${ss.map((x, i) => `<div class="tone-row" data-i="${i}"><span class="tone-syl" id="ts${i}">${esc(plain(x))}</span>
      <div class="tone-btns">${[1, 2, 3, 4, 5].map(t => `<button class="tone-b" data-t="${t}" aria-label="${t === 5 ? tt('лёгкий') : t}"><span class="tmark">${['', 'ˉ', 'ˊ', 'ˇ', 'ˋ', '·'][t]}</span>${t === 5 ? '0' : t}</button>`).join('')}</div></div>`).join('')}</div>
    <div class="build-fb" id="tFb"></div>
    <div class="row center"><button class="btn primary wide" id="tCheck" disabled>${tt('Проверить')}</button></div>`;
  setTimeout(() => speak(w.hanzi, w.pinyin, true), 250);
  $('#lessonArea').onclick = toneClick;
}
function toneClick(e) {
  const w = tq.list[tq.i], ss = sylls(w.pinyin);
  if (e.target.closest('#tPlay')) return speak(w.hanzi, w.pinyin);
  if (e.target.closest('#tNext')) { tq.i++; return tq.i < tq.list.length ? toneQ() : toneResult(); }
  if (tq.done) return;
  const b = e.target.closest('.tone-b');
  if (b) {
    const row = b.closest('.tone-row'), i = +row.dataset.i;
    tq.sel[i] = +b.dataset.t;
    row.querySelectorAll('.tone-b').forEach(x => x.classList.toggle('sel', x === b));
    $('#tCheck').disabled = tq.sel.some(x => !x);
    return;
  }
  if (e.target.closest('#tCheck')) {
    tq.done = true;
    const right = ss.map(toneOf), allOk = right.every((t, i) => t === tq.sel[i]);
    tq.total += ss.length; tq.ok += right.filter((t, i) => t === tq.sel[i]).length;
    if (!allOk) tq.missed.push(w);
    log('reviews'); if (!allOk) log('again');
    document.querySelectorAll('.tone-row').forEach((row, i) => {
      row.querySelectorAll('.tone-b').forEach(x => { const t = +x.dataset.t; x.disabled = true;
        x.classList.toggle('ok', t === right[i]); x.classList.toggle('bad', t === tq.sel[i] && t !== right[i]); });
      $('#ts' + i).innerHTML = py(ss[i]);
    });
    $('#tFb').className = 'build-fb ' + (allOk ? 'ok' : 'bad');
    $('#tFb').innerHTML = `<div class="pinyin">${py(w.pinyin)}</div>${allOk ? tt('Верно!') : tt('Правильно так')}`;
    $('#tCheck').outerHTML = `<button class="btn primary wide" id="tNext">${tt('Дальше')}</button>`;
    speak(w.hanzi, w.pinyin, true);
  }
}
function toneResult() {
  const acc = tq.total ? Math.round(tq.ok / tq.total * 100) : 0, prev = lessonProgress.__tones;
  lessonProgress.__tones = { best: Math.max(acc, prev ? prev.best : 0), runs: (prev ? prev.runs : 0) + 1 }; saveLessons();
  $('#lessonBar').style.width = '100%';
  $('#lessonStage').textContent = '';
  $('#lessonArea').innerHTML = `
    <div class="big-stars">${acc}%</div>
    <h3 class="game-title" style="text-align:center">${tt('Тоны угаданы верно')}</h3>
    ${tq.missed.length ? `<div class="panel-title">${tt('Слова с ошибками')}</div><div class="row">${tq.missed.map(w => `<button class="chip miss" data-say="${esc(w.hanzi)}" data-py="${esc(w.pinyin)}">${esc(w.hanzi)} · ${py(w.pinyin)}</button>`).join('')}</div>` : `<p class="build-fb ok">${tt('Без ошибок — отлично!')}</p>`}
    <div class="row center"><button class="btn primary" id="tAgain">${tt('Ещё раунд')}</button><button class="btn" id="tBack">${tt('К урокам')}</button></div>`;
  $('#lessonArea').onclick = e => {
    const sp = e.target.closest('[data-say]'); if (sp) return speak(sp.dataset.say, sp.dataset.py);
    if (e.target.closest('#tAgain')) startTones();
    if (e.target.closest('#tBack')) { tq = null; showView('lessons'); }
  };
}

function startLesson(id) {
  const l = LESSONS.find(x => x.id === id); if (!l) return;
  const words = l.words.map(h => hsk.get(h)).filter(Boolean);
  const audio = audioOK();
  const gm = () => ({ ok: 0, total: 0, mistakes: 0 });
  ls = { id, l, words, wordSet: new Set(words.map(w => w.hanzi)), audio, t0: Date.now(), missed: new Set(), hints: 0, saved: false,
    stages: ['intro', 'match', ...(audio ? ['listen'] : []), 'gap', 'build', 'result'], stage: 0,
    g: { match: gm(), listen: gm(), gap: gm(), build: gm() } };
  showView('lesson'); renderLesson();
  words.forEach(w => prefetchAudio(w.hanzi, w.pinyin)); l.sentences.forEach(s => prefetchAudio(s.zh.join('')));
}
function renderLesson() {
  const st = ls.stages[ls.stage];
  $('#lessonTitle').textContent = L(ls.l.title);
  $('#lessonStage').textContent = tt('Этап {a} из {b}', { a: ls.stage + 1, b: ls.stages.length });
  $('#lessonBar').style.width = (ls.stage / (ls.stages.length - 1) * 100) + '%';
  ({ intro: stageIntro, match: stageMatch, listen: stageListen, gap: stageGap, build: stageBuild, result: stageResult })[st]();
  window.scrollTo({ top: 0 });
}
const lessonNext = () => { ls.stage++; renderLesson(); };
$('#lessonExit').onclick = () => {
  if (ls && ls.stages[ls.stage] !== 'result' && !confirm(tt('Выйти из урока? Прогресс не сохранится.'))) return;
  ls = null; tq = null; showView('lessons');
};

/* 0. Ключевые слова */
function stageIntro() {
  const a = $('#lessonArea');
  a.innerHTML = `<h3 class="game-title">${tt('Ключевые слова')}</h3>
    ${ls.audio ? '' : `<p class="muted">${tt(settings.mute ? 'Звук выключен — игры на слух пропущены.' : 'Озвучка недоступна на этом устройстве — игры со звуком пропущены.')}</p>`}
    <ul class="list">${ls.words.map(w => `<li class="item"><div class="h">${esc(w.hanzi)}</div>
      <div><div class="p">${py(w.pinyin)}</div><div class="t">${esc(wtx(w))}</div></div>
      <div class="actions"><button class="btn small" data-say="${esc(w.hanzi)}">${tt('Звук')}</button></div></li>`).join('')}</ul>
    <div class="row center"><button class="btn primary wide" id="lStart">${tt('Начать игры')}</button></div>`;
  a.onclick = e => {
    const sp = e.target.closest('[data-say]'); if (sp) speak(sp.dataset.say);
    if (e.target.closest('#lStart')) lessonNext();
  };
}

/* 1. Найди пару: иероглиф ↔ перевод / пиньинь / звук */
function stageMatch() {
  ls.m = { round: 0, modes: ls.audio ? ['tr', 'py', 'audio'] : ['tr', 'py', 'tr'] };
  matchRound();
}
function matchRound() {
  const m = ls.m, mode = m.modes[m.round];
  const pairs = shuffle(ls.words.slice()).slice(0, Math.min(5, ls.words.length));
  Object.assign(m, { mode, pairs, matched: 0, fails: new Set(), sel: { L: null, R: null }, lock: false });
  const left = shuffle(pairs.slice()), right = shuffle(pairs.slice());
  const cell = (w, i) => mode === 'tr' ? esc(wtx(w)) : mode === 'py' ? py(w.pinyin) : `▶ ${i + 1}`;
  const hint = mode === 'tr' ? tt('Соедините иероглифы с переводом') : mode === 'py' ? tt('Соедините иероглифы с пиньинем') : tt('Нажмите на звук и найдите нужный иероглиф');
  $('#lessonArea').innerHTML = `
    <h3 class="game-title">${tt('Найди пару')} <span class="muted">· ${tt('Раунд {a} из {b}', { a: m.round + 1, b: m.modes.length })}</span></h3>
    <p class="muted">${hint}</p>
    <div class="match">
      <div class="col">${left.map(w => `<button class="tile-btn hz" data-side="L" data-k="${esc(w.hanzi)}">${esc(w.hanzi)}</button>`).join('')}</div>
      <div class="col">${right.map((w, i) => `<button class="tile-btn ${mode}" data-side="R" data-k="${esc(w.hanzi)}">${cell(w, i)}</button>`).join('')}</div>
    </div>`;
  $('#lessonArea').onclick = matchClick;
}
function matchClick(e) {
  const m = ls.m, b = e.target.closest('.tile-btn');
  if (!b || m.lock || b.classList.contains('done')) return;
  const side = b.dataset.side, k = b.dataset.k;
  if ((side === 'R' && m.mode === 'audio') || (side === 'L' && m.mode !== 'audio')) speak(k, null, side === 'L');
  if (m.sel[side]) m.sel[side].classList.remove('sel');
  m.sel[side] = b; b.classList.add('sel');
  const a = m.sel.L, c = m.sel.R; if (!a || !c) return;
  m.sel = { L: null, R: null };
  const g = ls.g.match;
  if (a.dataset.k === c.dataset.k) {
    [a, c].forEach(x => { x.classList.remove('sel'); x.classList.add('done'); });
    g.total++; if (!m.fails.has(a.dataset.k)) g.ok++;
    if (++m.matched === m.pairs.length) {
      m.lock = true;
      setTimeout(() => { m.round++; m.round < m.modes.length ? matchRound() : lessonNext(); }, 650);
    }
  } else {
    g.mistakes++; m.fails.add(a.dataset.k); ls.missed.add(a.dataset.k);
    m.lock = true;
    [a, c].forEach(x => x.classList.add('wrong'));
    setTimeout(() => { [a, c].forEach(x => x.classList.remove('wrong', 'sel')); m.lock = false; }, 450);
  }
}

/* общий вопрос с выбором ответа (аудирование и пропущенное слово) */
function askChoice({ head, prompt, options, answer, game, word, after, onOk }) {
  const a = $('#lessonArea');
  a.innerHTML = `${head}<div class="prompt-box">${prompt}</div>
    <div class="opts-grid">${options.map(o => `<button class="opt" data-k="${esc(o.k)}">${o.html}</button>`).join('')}</div>`;
  let failed = false;
  a.onclick = e => {
    const r = e.target.closest('[data-replay]'); if (r) return speak(r.dataset.replay);
    const b = e.target.closest('.opt'); if (!b || b.disabled) return;
    const g = ls.g[game];
    if (b.dataset.k === answer) {
      b.classList.add('ok'); a.querySelectorAll('.opt').forEach(x => x.disabled = true);
      g.total++; if (!failed) g.ok++;
      if (onOk) onOk();
      setTimeout(after, 800);
    } else { b.classList.add('bad'); b.disabled = true; failed = true; g.mistakes++; ls.missed.add(word); }
  };
}
const hzOpt = t => ({ k: t, html: `<span class="hz">${esc(t)}</span>` });

/* 2. Услышь и выбери */
function stageListen() {
  ls.q = { list: shuffle(ls.words.slice()).slice(0, Math.min(5, ls.words.length)), i: 0 };
  listenQ();
}
function listenQ() {
  const q = ls.q, w = q.list[q.i];
  const options = shuffle([w, ...shuffle(ls.words.filter(x => x !== w)).slice(0, 3)]).map(x => hzOpt(x.hanzi));
  askChoice({
    head: `<h3 class="game-title">${tt('Услышь и выбери')} <span class="muted">· ${tt('Вопрос {a} из {b}', { a: q.i + 1, b: q.list.length })}</span></h3>`,
    prompt: `<p class="muted">${tt('Какое слово вы слышите?')}</p><button class="btn" data-replay="${esc(w.hanzi)}">▶ ${tt('Послушать ещё раз')}</button>`,
    options, answer: w.hanzi, game: 'listen', word: w.hanzi,
    after: () => { q.i++; q.i < q.list.length ? listenQ() : lessonNext(); }
  });
  setTimeout(() => speak(w.hanzi, null, true), 300);
}

/* 3. Пропущенное слово */
function stageGap() {
  ls.q = { list: shuffle(ls.l.sentences.slice()), i: 0 };
  gapQ();
}
function gapQ() {
  const q = ls.q, s = q.list[q.i], ans = s.zh[s.gap];
  const options = shuffle([ans, ...s.bad]).map(hzOpt);
  const sent = s.zh.map((t, i) => i === s.gap ? '<span class="blank" id="gapBlank">＿＿</span>' : esc(t)).join('') + esc(s.p || '');
  askChoice({
    head: `<h3 class="game-title">${tt('Пропущенное слово')} <span class="muted">· ${tt('Вопрос {a} из {b}', { a: q.i + 1, b: q.list.length })}</span></h3>`,
    prompt: `<p class="muted">${tt('Выберите слово, которого не хватает')}</p><div class="sentence-zh">${sent}</div><div class="ru">${esc(L(s.tr))}</div>`,
    options, answer: ans, game: 'gap', word: ans,
    onOk: () => { const bl = $('#gapBlank'); bl.textContent = ans; bl.classList.add('filled'); if (ls.audio) speak(s.zh.join(''), null, true); },
    after: () => { q.i++; q.i < q.list.length ? gapQ() : lessonNext(); }
  });
}

/* 4. Собери предложение */
function stageBuild() { ls.b = { list: shuffle(ls.l.sentences.slice()), i: 0 }; buildQ(); }
function buildQ() {
  const b = ls.b, s = b.list[b.i];
  const tokens = s.zh.map((t, id) => ({ id, t }));
  let bank = shuffle(tokens.slice());
  if (tokens.length > 1) for (let n = 0; n < 8 && bank.every((x, k) => x.t === s.zh[k]); n++) bank = shuffle(tokens.slice());
  Object.assign(b, { s, bank, ans: [], failed: false, hinted: false, solved: false, msg: '' });
  renderBuild();
}
function renderBuild() {
  const b = ls.b, s = b.s;
  $('#lessonArea').innerHTML = `
    <h3 class="game-title">${tt('Собери предложение')} <span class="muted">· ${tt('Предложение {a} из {b}', { a: b.i + 1, b: b.list.length })}</span></h3>
    <p class="muted">${tt('Составьте предложение из слов')}</p>
    <div class="prompt-box"><div class="ru">${esc(L(s.tr))}</div></div>
    <div class="ans-line${b.solved ? ' ok' : ''}">${b.ans.map(t => `<button class="chip-w placed" data-id="${t.id}">${esc(t.t)}</button>`).join('')}${b.solved ? `<span class="sentence-zh">${esc(s.p || '')}</span>` : ''}</div>
    <div class="bank">${b.bank.map(t => `<button class="chip-w" data-id="${t.id}">${esc(t.t)}</button>`).join('')}</div>
    <div class="build-fb ${b.solved ? 'ok' : b.msg === 'bad' ? 'bad' : ''}">${b.solved ? `<div class="pinyin">${pys(s.py)}</div>${tt('Верно!')}` : b.msg === 'bad' ? tt('Не совсем — попробуйте ещё раз') : ''}</div>
    <div class="row center">${b.solved ? `<button class="btn primary" id="bNext">${tt('Дальше')}</button>` : `<button class="btn small" id="bHint">${tt('Подсказка')}</button>`}</div>`;
  $('#lessonArea').onclick = buildClick;
}
function buildClick(e) {
  const b = ls.b;
  if (e.target.closest('#bNext')) { b.i++; return b.i < b.list.length ? buildQ() : lessonNext(); }
  if (b.solved) return;
  if (e.target.closest('#bHint')) return buildHint();
  const chip = e.target.closest('.chip-w'); if (!chip) return;
  const id = +chip.dataset.id;
  const from = chip.classList.contains('placed') ? b.ans : b.bank, to = from === b.ans ? b.bank : b.ans;
  const k = from.findIndex(t => t.id === id); if (k < 0) return;
  to.push(from.splice(k, 1)[0]);
  b.msg = '';
  buildCheck();
}
function buildCheck() {
  const b = ls.b, s = b.s;
  if (b.bank.length) return renderBuild();
  if (b.ans.every((t, k) => t.t === s.zh[k])) {
    b.solved = true;
    const g = ls.g.build; g.total++; if (!b.failed && !b.hinted) g.ok++;
    if (ls.audio) speak(s.zh.join(''), null, true);
  } else {
    b.failed = true; b.msg = 'bad'; ls.g.build.mistakes++;
    s.zh.forEach(t => { if (ls.wordSet.has(t)) ls.missed.add(t); });
  }
  renderBuild();
}
function buildHint() {
  const b = ls.b, s = b.s;
  if (!b.ans.every((t, k) => t.t === s.zh[k])) b.bank.push(...b.ans.splice(0));      // убираем неверное начало
  const k = b.bank.findIndex(t => t.t === s.zh[b.ans.length]);
  b.ans.push(b.bank.splice(k, 1)[0]);
  b.hinted = true; ls.hints++; b.msg = '';
  buildCheck();
}

/* Итоги урока */
function ensureCards(hanzis) {                            // слова урока → карточки пользователя (добавляем недостающие)
  let added = 0; const ids = [];
  for (const h of hanzis) {
    const w = hsk.get(h); if (!w) continue;
    let c = cards.find(x => x.hanzi === w.hanzi && x.pinyin === w.pinyin);
    if (!c) { c = norm({ hanzi: w.hanzi, pinyin: w.pinyin, ru: w.tr.ru, tr: w.tr, deck: w.deck }); cards.push(c); added++; }
    ids.push(c.id);
  }
  if (added) { saveCards(); updateCount(); toast('Добавлено карточек: {n}', { n: added }); }
  return ids;
}
function stageResult() {
  const g = ls.g;
  let ok = 0, total = 0, mistakes = 0;
  ['match', 'listen', 'gap', 'build'].forEach(k => { ok += g[k].ok; total += g[k].total; mistakes += g[k].mistakes; });
  const acc = total ? Math.round(ok / total * 100) : 100;
  const stars = acc >= 90 ? 3 : acc >= 70 ? 2 : 1;
  if (!ls.saved) {
    const prev = lessonProgress[ls.id];
    ls.secs = Math.round((Date.now() - ls.t0) / 1000);
    ls.record = !!prev && acc > prev.acc;
    lessonProgress[ls.id] = { stars: Math.max(stars, prev ? prev.stars : 0), acc: Math.max(acc, prev ? prev.acc : 0),
      runs: (prev ? prev.runs : 0) + 1, last: { acc, secs: ls.secs, at: Date.now() } };
    saveLessons(); log('lessons'); ls.saved = true;
  }
  const time = `${Math.floor(ls.secs / 60)}:${String(ls.secs % 60).padStart(2, '0')}`;
  const names = { match: tt('Найди пару'), listen: tt('Услышь и выбери'), gap: tt('Пропущенное слово'), build: tt('Собери предложение') };
  const missed = [...ls.missed].map(h => hsk.get(h)).filter(Boolean);
  const idx = LESSONS.findIndex(l => l.id === ls.id), next = LESSONS[idx + 1];
  $('#lessonArea').innerHTML = `
    <div class="big-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
    <h3 class="game-title" style="text-align:center">${tt('Урок пройден!')} ${ls.record ? `<span class="chip on">${tt('Новый рекорд!')}</span>` : ''}</h3>
    <div class="tiles">
      <div class="tile"><b>${acc}%</b><span>${tt('Точность')}</span></div>
      <div class="tile"><b>${time}</b><span>${tt('Время')}</span></div>
      <div class="tile"><b>${mistakes}</b><span>${tt('Ошибок')}</span></div>
      <div class="tile"><b>${ls.hints}</b><span>${tt('Подсказок')}</span></div>
    </div>
    <div class="panel-title">${tt('Результат по играм')}</div>
    ${['match', 'listen', 'gap', 'build'].filter(k => g[k].total).map(k => `<div class="res-row"><span>${names[k]}</span><b>${g[k].ok}/${g[k].total}</b></div>`).join('')}
    ${missed.length
      ? `<div class="panel-title">${tt('Слова с ошибками')}</div><div class="row">${missed.map(w => `<span class="chip miss">${esc(w.hanzi)} · ${esc(wtx(w))}</span>`).join('')}</div>`
      : `<p class="build-fb ok">${tt('Без ошибок — отлично!')}</p>`}
    <div class="row center">
      ${missed.length ? `<button class="btn primary" id="rMissed">${tt('Повторить ошибки')}</button>` : ''}
      ${next ? `<button class="btn ${missed.length ? '' : 'primary'}" id="rNext">${tt('Следующий урок')}</button>` : ''}
      <button class="btn" id="rAgain">${tt('Пройти ещё раз')}</button>
      <button class="btn" id="rBack">${tt('К урокам')}</button>
    </div>`;
  $('#lessonArea').onclick = e => {
    if (e.target.closest('#rMissed')) { const ids = ensureCards([...ls.missed]); if (ids.length) { practiceSel = ids; practiceLearned = false; ls = null; showView('study'); } }
    else if (e.target.closest('#rNext')) startLesson(next.id);
    else if (e.target.closest('#rAgain')) startLesson(ls.id);
    else if (e.target.closest('#rBack')) { ls = null; showView('lessons'); }
  };
}

const applyBig = () => document.documentElement.classList.toggle('big', !!settings.big);

/* ---------- Тема: авто / светлая / тёмная ---------- */
const THEMES = ['auto', 'light', 'dark'];
function applyTheme() {
  if (!THEMES.includes(settings.theme)) settings.theme = 'auto';
  if (settings.theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = settings.theme;
  const h = $('#helpBtn'); h.title = tt('Настройки'); h.setAttribute('aria-label', h.title); $('#setClose').setAttribute('aria-label', tt('Закрыть'));
}

/* ---------- Переключатель языка ---------- */
function applyStatic() {
  document.documentElement.lang = settings.lang;
  document.title = tt('Иероглифы — карточки');
  document.querySelectorAll('[data-i18n]').forEach(el => { el.dataset.src ??= el.textContent.trim(); el.textContent = tt(el.dataset.src); });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.dataset.srcph ??= el.getAttribute('placeholder'); el.setAttribute('placeholder', tt(el.dataset.srcph)); });
  applyTheme(); applyBig(); updateSoundUI(); $('#pageTitle').textContent = tt(TITLES[currentView]);
  $('#formTitle').textContent = tt(editingId ? 'Редактирование' : 'Новая карточка');
  $('#fSubmit').textContent = tt(editingId ? 'Сохранить' : 'Добавить');
  fillDeckFilter(); fillListDeck();
}
function setLang(l) {
  if (!LANGS[l]) return;
  settings.lang = l; saveSettings(); applyStatic();
  if (currentView === 'study') { flipped = revealed = false; renderStudy(); }
  else if (currentView === 'home') renderHome();
  else if (currentView === 'list') renderList();
  else if (currentView === 'decks') renderDecks();
  else if (currentView === 'stats') renderStats();
  else if (currentView === 'learned') renderLearned();
  else if (currentView === 'lessons') renderLessons();
  else if (currentView === 'lesson' && ls && ['intro', 'result'].includes(ls.stages[ls.stage])) renderLesson();
  else if (currentView === 'write') nextWrite();
}
/* ---------- Связь с auth.js: снимок данных и применение данных из аккаунта ---------- */
function snapshot() {
  return {
    v: 1,
    cards: cards.map(c => { const o = { ...c }; if (o.deck && DECKS.some(d => d.id === o.deck)) delete o.tr; return o; }),   // переводы бесплатных колод восстановятся из decks.js
    stats, lessons: lessonProgress, userDecks,
    settings: { autoSpeak: settings.autoSpeak, mode: settings.mode, deck: settings.deck, batch: settings.batch, lang: settings.lang, theme: settings.theme, goal: settings.goal, tips: settings.tips, typeMode: settings.typeMode, big: settings.big }
  };
}
function applyData(d) {
  d = d || {};
  userDecks = Array.isArray(d.userDecks) ? d.userDecks.filter(x => x && UDECK_ID.test(x.id) && x.name).map(x => ({ id: x.id, name: String(x.name).slice(0, 40), created: x.created || Date.now() })) : [];
  cards = (Array.isArray(d.cards) ? d.cards : []).filter(c => c && c.hanzi && c.pinyin)
    .map(c => norm({ ...c, udecks: Array.isArray(c.udecks) ? c.udecks.filter(x => UDECK_ID.test(x)) : undefined }));
  stats = d.stats && d.stats.days ? d.stats : { days: {} };
  lessonProgress = d.lessons && typeof d.lessons === 'object' ? d.lessons : {};
  if (d.settings) { Object.assign(settings, d.settings); if (!LANGS[settings.lang]) settings.lang = 'ru'; }
  write(KEYS.cards, cards); write(KEYS.stats, stats); write(KEYS.lessons, lessonProgress); write(KEYS.udecks, userDecks); write(KEYS.set, settings);
  selected.clear(); practiceSel = null; practiceLearned = false;
  $('#autoSpeak').checked = settings.autoSpeak;
  applyStatic(); updateCount();
  if (currentView !== 'lesson') showView(currentView);
}
window.App = { snapshot, applyData, onWrite: f => writeHooks.push(f), tt, toast, esc, KEYS, rerender: applyStatic,
  refreshDecks: () => { if (currentView === 'decks') renderDecks(); },
  get cards() { return cards; }, get userDecks() { return userDecks; }, speak, grid, py, norm, L, tx, showView, chars,
  addCards(list, deckName) {                     // для словаря и общих колод: добавить карточки (и при желании — в новую свою колоду)
    const d = deckName ? createDeck(deckName) : null, have = new Map(cards.map(c => [c.hanzi + '|' + c.pinyin, c])); let added = 0;
    for (const x of list) {
      let c = have.get(x.hanzi + '|' + x.pinyin);
      if (!c) { c = norm(x); cards.unshift(c); have.set(c.hanzi + '|' + c.pinyin, c); added++; }
      if (d && !(c.udecks || []).includes(d.id)) c.udecks = [...(c.udecks || []), d.id];
    }
    saveCards(); updateCount(); return { added, deck: d };
  },
  goal, streak, dueCount, renderToday };

/* ---------- Главный экран: что делать сегодня ---------- */
const hardCards = () => cards.filter(c => c.lapses && (c.lapses.f || 0) + (c.lapses.r || 0) >= 2).sort((a, b) => (b.lapses.f + b.lapses.r) - (a.lapses.f + a.lapses.r)).slice(0, 20);
function wordOfDay() {
  const pool = DECKS[0] ? DECKS[0].cards : []; if (!pool.length) return null;
  const n = Math.floor(new Date(dayKey()).getTime() / 864e5), [h, p, tr] = pool[(n * 37) % pool.length];
  return { hanzi: h, pinyin: p, tr };
}
function renderHome() {
  const box = $('#homeBody');
  if (!cards.length) return renderWelcome(box);
  box.onclick = null;
  const mine = cards.filter(inDeck), due = dueCount(), fresh = mine.filter(c => !c[kf()]).length;
  const nNew = settings.batch ? Math.min(settings.batch, fresh) : fresh, done = todayStat().reviews || 0, g = goal(), st = streak();
  const title = due && nNew ? tt('Повторить: {a}, новых: {b}', { a: due, b: nNew }) : due ? tt('Повторить: {n}', { n: due }) : nNew ? tt('Новых слов: {n}', { n: nNew }) : tt('На сегодня всё');
  const titleH = esc(title).replace(/: /g, ':\u00a0');
  const sub = done >= g ? tt('Цель дня выполнена! Серия: {n} дн.', { n: st }) : done ? tt('До цели дня осталось: {n}', { n: g - done }) : tt(st ? 'Ответьте на {n} карточек, чтобы продлить серию' : 'Ответьте на {n} карточек, чтобы начать серию', { n: g });
  const week = Array.from({ length: 7 }, (_, k) => 6 - k).map(i => {
    const d = new Date(); d.setDate(d.getDate() - i); const x = stats.days[dayKey(i)] || {};
    const wd = settings.lang === 'kk' ? ['Жс', 'Дс', 'Сс', 'Ср', 'Бс', 'Жм', 'Сб'][d.getDay()] : d.toLocaleDateString(settings.lang, { weekday: 'short' });
    return `<li class="${active(i) ? 'full' : x.reviews || x.writes ? 'some' : ''}${i ? '' : ' now'}" style="--p:${Math.min(1, (x.reviews || 0) / g)}"><i>${active(i) ? '<svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9"/></svg>' : ''}</i><span>${esc(wd)}</span></li>`;
  }).join('');
  const nl = LESSONS.find(l => !lessonProgress[l.id]) || LESSONS.find(l => (lessonProgress[l.id] || {}).stars < 3), hard = hardCards(), w = wordOfDay(), tb = lessonProgress.__tones;
  const tile = (attr, cls, sign, name, text) => `<button class="do ${cls}" ${attr}><span class="do-sign" aria-hidden="true">${sign}</span><span class="do-name">${name}</span><span class="do-text">${text}</span></button>`;
  const decks = [...DECKS, ...PREMIUM].map(d => { const m = cards.filter(c => c.deck === d.id); return m.length ? { id: d.id, name: d.short === '2021' ? L(d.title) : d.short, n: m.length, k: m.filter(c => c.known).length } : null; })
    .concat(userDecks.map(d => { const m = cards.filter(c => (c.udecks || []).includes(d.id)); return m.length ? { id: d.id, name: d.name, n: m.length, k: m.filter(c => c.known).length } : null; })).filter(Boolean);
  box.innerHTML = `
    <section class="hero">
      <div class="hero-txt"><h2>${titleH}</h2><p>${sub}</p>
        <button class="btn hero-btn" id="homeGo">${tt(done ? 'Продолжить' : due || nNew ? 'Начать' : 'Повторить все досрочно')}</button></div>
      <div class="hero-ring" style="--p:${Math.min(1, done / g)}"><b>${done}</b><span>${tt('из {n}', { n: g })}</span></div>
    </section>
    <div class="home-grid">
      <section class="box week-box"><div class="box-head"><h3>${st ? tt('Серия: {n} дн.', { n: st }) : tt('Эта неделя')}</h3></div><ol class="week">${week}</ol></section>
      ${w ? `<section class="box wod"><div><h3>${tt('Слово дня')}</h3><div class="pinyin">${py(w.pinyin)}</div><p>${esc(wtx(w))}</p></div>
        <button class="wod-h" id="wodSay" aria-label="${tt('Озвучить')}: ${esc(w.hanzi)}">${esc(w.hanzi)}</button></section>` : ''}
    </div>
    <h3 class="home-h">${tt('Чем ещё заняться')}</h3>
    <div class="dos">
      ${nl ? tile(`data-home-lesson="${nl.id}"`, 'c1', LESSON_SIGN[nl.id] || '课', tt('Урок «{name}»', { name: esc(L(nl.title)) }), esc(L(nl.desc))) : ''}
      ${tile('data-home-tones', 'c2', 'ǎ', tt('Тренировка тонов'), tb ? tt('Лучший результат: {n}%', { n: tb.best }) : tt('10 слов за раунд'))}
      ${tile('data-go="write"', 'c3', '永', tt('Прописи'), tt('Рисуйте иероглифы по чертам'))}
      ${hard.length ? tile('data-home-hard', 'c4', '难', tt('Трудные слова: {n}', { n: hard.length }), tt('Те, что вы забывали чаще всего')) : tile('data-home-dict', 'c4', '新', tt('Добавить слово'), tt('Найдите его в словаре'))}
    </div>
    <h3 class="home-h">${tt('Колоды')}</h3>
    <div class="box home-decks">${decks.map(d => `<button data-home-deck="${esc(d.id)}"><span class="hd-name">${esc(d.name)}</span><span class="meter"><i style="width:${d.k / d.n * 100}%"></i></span><span class="hd-n">${d.k} / ${d.n}</span></button>`).join('')}
      <button class="hd-all" data-go="decks">${tt('Все колоды')}</button></div>`;
  $('#homeGo').onclick = () => { if (!due && !nNew) { includeKnown = true; $('#includeKnown').checked = true; } showView('study'); };
  if (w) { prefetchAudio(w.hanzi, w.pinyin); $('#wodSay').onclick = () => speak(w.hanzi, w.pinyin); }
  box.onclick = e => {
    const h = k => e.target.closest(`[data-home-${k}]`); let b;
    if ((b = h('lesson'))) startLesson(b.dataset.homeLesson);
    else if (h('tones')) startTones();
    else if (h('hard')) { practiceSel = hardCards().map(c => c.id); practiceLearned = false; showView('study'); }
    else if (h('dict')) { showView('list'); $('#addBox').open = true; setTimeout(() => { const q = $('#dictQ'); if (q) q.focus(); }, 60); }
    else if ((b = h('deck'))) { settings.deck = b.dataset.homeDeck; saveSettings(); showView('study'); }
  };
}

/* ---------- Старт ---------- */
applyStatic();
updateCount();
showView('home');
// Напоминание о резервной копии для тех, кто учится без аккаунта (не чаще раза в неделю)
setTimeout(() => {
  const loggedIn = window.Auth && window.Auth.user, now = Date.now(), week = 7 * 864e5;
  if (loggedIn || cards.filter(c => c.known).length < 30) return;
  if (now - (settings.lastBackup || 0) < 2 * week || now - (settings.backupAsk || 0) < week) return;
  settings.backupAsk = now; saveSettings();
  toast(window.Auth ? 'Прогресс хранится только в этом браузере. Войдите в аккаунт или сохраните копию.' : 'Прогресс хранится только в этом браузере. Сохраните копию на всякий случай.', null,
    { label: 'Сохранить копию', fn: () => $('#exportBtn').click() });
}, 4000);
