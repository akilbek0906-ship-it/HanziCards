// Дополнительно: словарь, разбор иероглифа, общие колоды по ссылке, установка как приложения.
'use strict';
(function () {
  const A = window.App; if (!A) return;
  const $ = s => document.querySelector(s), t = (s, v) => A.tt(s, v), esc = A.esc;
  const isHan = ch => /\p{Script=Han}/u.test(ch);
  const MARKS = { 'ā': 'a', 'á': 'a', 'ǎ': 'a', 'à': 'a', 'ē': 'e', 'é': 'e', 'ě': 'e', 'è': 'e', 'ī': 'i', 'í': 'i', 'ǐ': 'i', 'ì': 'i', 'ō': 'o', 'ó': 'o', 'ǒ': 'o', 'ò': 'o',
    'ū': 'u', 'ú': 'u', 'ǔ': 'u', 'ù': 'u', 'ǖ': 'v', 'ǘ': 'v', 'ǚ': 'v', 'ǜ': 'v', 'ü': 'v' };
  const bare = s => [...String(s).toLowerCase()].map(c => MARKS[c] || c).join('').replace(/[^a-z]/g, '');

  /* ---------- Установка на телефон / компьютер ---------- */
  let installEvt = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; const b = $('#installBtn'); b.hidden = false; b.title = t('Установить приложение'); b.setAttribute('aria-label', b.title); });
  $('#installBtn').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#installBtn').hidden = true; };
  addEventListener('appinstalled', () => { $('#installBtn').hidden = true; A.toast('Приложение установлено'); });

  /* ---------- Данные словаря (загружаются при первом поиске) ---------- */
  let dict = null, dictP = null, hz = null, hzP = null;
  const loadDict = () => dictP || (dictP = fetch('data/dict.json?v=' + window.__app).then(r => r.json()).then(d => {
    dict = d.map(([h, p, en, lv]) => ({ h, p, en, lv, b: bare(p), lo: en.toLowerCase() })); return dict;
  }));
  const loadHz = () => hzP || (hzP = fetch('data/hanzi.json?v=' + window.__app).then(r => r.json()).then(d => (hz = d)));

  // слова колод с переводами на все языки — для поиска по-русски/по-французски и для готовых переводов
  function deckWords() {
    const m = new Map();
    for (const d of window.DECKS || []) for (const [h, p, tr] of d.cards) if (!m.has(h + '|' + p)) m.set(h + '|' + p, { h, p, tr, deck: d.id });
    for (const c of A.cards) if (!m.has(c.hanzi + '|' + c.pinyin)) m.set(c.hanzi + '|' + c.pinyin, { h: c.hanzi, p: c.pinyin, tr: { ...(c.tr || {}), ...(c.trUser || {}), ...(c.ru && !c.tr ? { ru: c.ru } : {}) }, mine: true });
    return m;
  }
  const lang = () => document.documentElement.lang || 'ru';
  const meaning = (w, dw) => (dw && dw.tr && (dw.tr[lang()] || dw.tr.ru)) || w.en || '';

  function search(q) {
    q = q.trim(); if (!q) return [];
    const dw = deckWords(), res = [], seen = new Set();
    const push = (w, score) => { const k = w.h + '|' + w.p; if (seen.has(k)) return; seen.add(k); res.push({ ...w, score }); };
    if ([...q].some(isHan)) {
      for (const w of dict) { if (w.h === q) push(w, 0); else if (w.h.startsWith(q)) push(w, 1 + w.h.length / 10); else if (w.h.includes(q)) push(w, 2 + w.h.length / 10); }
    } else if (/^[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü\s'0-9]+$/i.test(q)) {
      const b = bare(q.replace(/[1-5]/g, '')), lq = q.toLowerCase();
      for (const w of dict) {
        if (w.b === b) push(w, 0 + (w.lv || 9) / 100);
        else if (b.length > 1 && w.b.startsWith(b)) push(w, 1 + w.b.length / 50);
        else if (lq.length > 2 && new RegExp('(^|[^a-z])' + lq.replace(/[^a-z ]/g, '') + '([^a-z]|$)').test(w.lo)) push(w, 2 + (w.lv || 9) / 10);
      }
      for (const w of dw.values()) if (lq.length > 2 && Object.values(w.tr || {}).some(v => String(v).toLowerCase().includes(lq))) push({ h: w.h, p: w.p, en: '' }, 1.5);
    }
    if (!res.length || /[а-яё]/i.test(q) || /[àâçéèêëîïôûùüÿœ]/i.test(q)) {     // перевод на русском / французском — ищем по переводам колод и своих карточек
      const lq = q.toLowerCase();
      for (const w of dw.values()) {
        const v = String((w.tr && (w.tr[lang()] || w.tr.ru)) || '').toLowerCase();
        const all = Object.values(w.tr || {}).join(' ').toLowerCase();
        if (v.split(/[;,]\s*/).some(x => x === lq)) push({ h: w.h, p: w.p, en: '' }, 0);
        else if (all.includes(lq)) push({ h: w.h, p: w.p, en: '' }, 1 + w.h.length / 10);
      }
    }
    return res.sort((a, b) => a.score - b.score).slice(0, 40).map(w => {
      const d = dw.get(w.h + '|' + w.p) || null, en = w.en || (dict.find(x => x.h === w.h) || {}).en || '';
      return { ...w, en, dw: d, lv: w.lv || (dict.find(x => x.h === w.h && x.p === w.p) || {}).lv };
    });
  }

  /* ---------- Словарь на вкладке «Карточки» ---------- */
  const box = document.createElement('div');
  box.className = 'dict-box';
  box.innerHTML = `<div class="dict-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
      <input id="dictQ" type="search" autocomplete="off"></div><ul class="dict-res" id="dictRes"></ul>`;
  $('#cardForm').before(box);
  const ph = () => { $('#dictQ').placeholder = t('Словарь: слово по-русски, пиньинь или иероглиф'); };
  ph(); A.onWrite(k => { if (k === A.KEYS.set) ph(); });
  let timer = null;
  $('#dictQ').oninput = () => { clearTimeout(timer); timer = setTimeout(renderDict, 150); };
  $('#dictQ').onfocus = () => loadDict();
  async function renderDict() {
    const q = $('#dictQ').value, ul = $('#dictRes');
    if (!q.trim()) { ul.innerHTML = ''; return; }
    if (!dict) { ul.innerHTML = `<li class="muted dict-empty">${t('Загружаю словарь…')}</li>`; await loadDict(); }
    if ($('#dictQ').value !== q) return;
    const have = new Set(A.cards.map(c => c.hanzi + '|' + c.pinyin));
    const rs = search(q);
    ul.innerHTML = rs.length ? rs.map((w, i) => {
      const added = have.has(w.h + '|' + w.p) || (w.dw && have.has(w.dw.h + '|' + w.dw.p));
      return `<li class="dict-row" data-i="${i}">
        <button class="dict-h" data-dec="${esc(w.h)}" title="${esc(t('Разбор иероглифа'))}">${esc(w.h)}</button>
        <div class="dict-m"><div><span class="p">${A.py(w.p)}</span>${w.lv ? `<span class="chip lv">HSK ${w.lv > 6 ? '7–9' : w.lv}</span>` : ''}</div>
          <div class="t">${esc(meaning(w, w.dw))}</div>${w.dw && w.en && lang() !== 'en' ? `<div class="muted en">${esc(w.en)}</div>` : ''}</div>
        <div class="dict-a"><button class="icon-btn small" data-say="${i}" aria-label="${esc(t('Звук'))}"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6"/></svg></button>
          <button class="btn small ${added ? '' : 'primary'}" data-add="${i}" ${added ? 'disabled' : ''}>${added ? t('Уже есть') : '+ ' + t('В карточки')}</button></div></li>`;
    }).join('') : `<li class="muted dict-empty">${t('Ничего не найдено')}</li>`;
    ul._rs = rs;
  }
  $('#dictRes').onclick = e => {
    const rs = $('#dictRes')._rs || [], b = e.target.closest('button'); if (!b) return;
    if (b.dataset.dec) return openDecomp(b.dataset.dec);
    if (b.dataset.say) { const w = rs[+b.dataset.say]; return A.speak(w.h, w.p); }
    if (b.dataset.add) {
      const w = rs[+b.dataset.add], dw = w.dw;
      const card = dw && dw.deck ? { hanzi: dw.h, pinyin: dw.p, ru: dw.tr.ru, tr: dw.tr, deck: dw.deck }
        : { hanzi: w.h, pinyin: w.p, ru: w.en, tr: { ru: w.en, fr: w.en, en: w.en } };
      A.addCards([card]); A.toast('Добавлено'); renderDict();
      A.showView('list'); $('#dictQ').focus();
    }
  };

  /* ---------- Разбор иероглифа ---------- */
  const ETY = { ideographic: 'Идеограмма: смысл складывается из частей', pictographic: 'Пиктограмма: рисунок предмета', pictophonetic: 'Фоноидеограмма: одна часть даёт смысл, другая — звучание' };
  const dlg = document.createElement('dialog'); dlg.id = 'decompDlg';
  dlg.innerHTML = `<div id="decompBody"></div><div class="row center"><button class="btn" type="button" id="decompClose"></button></div>`;
  document.body.appendChild(dlg);
  $('#decompClose').onclick = () => dlg.close();
  dlg.onclick = e => {
    if (e.target === dlg) return dlg.close();
    const c = e.target.closest('[data-ch]'); if (c) return showChar(c.dataset.ch, true);
    const w = e.target.closest('[data-word]'); if (w) A.speak(w.dataset.word, w.dataset.py);
  };
  let chain = [];
  async function openDecomp(text) {
    const cs = [...text].filter(isHan); if (!cs.length) return;
    $('#decompClose').textContent = t('Закрыть');
    $('#decompBody').innerHTML = `<p class="muted">${t('Загружаю…')}</p>`;
    if (!dlg.open) dlg.showModal();
    await loadHz(); if (!dict) loadDict();
    chain = [];
    $('#decompBody').innerHTML = cs.length > 1
      ? `<div class="decomp-pick">${cs.map(ch => `<button class="tzg-btn" data-ch="${esc(ch)}">${esc(ch)}</button>`).join('')}</div><div id="decompOne"></div>`
      : `<div id="decompOne"></div>`;
    showChar(cs[0]);
  }
  function showChar(ch, push) {
    if (push && chain[chain.length - 1] !== ch) chain.push(ch);
    const d = hz && hz[ch], el = $('#decompOne'); if (!el) return;
    document.querySelectorAll('.decomp-pick .tzg-btn').forEach(b => b.classList.toggle('on', b.dataset.ch === ch));
    if (!d) { el.innerHTML = `<div class="decomp-head">${A.grid(ch, 'small')}</div><p class="muted">${t('Для этого знака пока нет разбора.')}</p>`; return; }
    const [def, pin, rad, ids, type, hint, sem, phon] = d;
    const parts = [...(ids || '')].filter(x => isHan(x) || /[⺀-⿟]/.test(x));
    const words = [];
    const seen = new Set();
    for (const c of A.cards) if (c.hanzi.includes(ch) && !seen.has(c.hanzi)) { seen.add(c.hanzi); words.push({ h: c.hanzi, p: c.pinyin, m: A.tx(c), mine: true }); }
    for (const d2 of window.DECKS || []) for (const [h, p, tr] of d2.cards) if (h.includes(ch) && !seen.has(h)) { seen.add(h); words.push({ h, p, m: tr[lang()] || tr.ru }); }
    el.innerHTML = `
      <div class="decomp-head">${A.grid(ch, 'small')}<div><div class="pinyin">${A.py(pin || '')}</div><div class="muted">${esc(def || '')}</div></div></div>
      ${type ? `<p class="ety"><b>${t(ETY[type] || type)}.</b>${hint ? ' ' + esc(hint) : ''}</p>` : ''}
      ${parts.length ? `<div class="panel-title">${t('Из чего состоит')}</div><div class="parts">${parts.map(p => { const x = hz[p];
        const role = p === sem ? t('смысл') : p === phon ? t('звучание') : p === rad ? t('ключ') : '';
        return `<button class="part" data-ch="${esc(p)}"><span class="part-h">${esc(p)}</span><span class="part-m">${esc(x ? x[0].split(/[;,]/)[0] : '')}</span>${role ? `<span class="chip">${role}</span>` : ''}</button>`; }).join('')}</div>` : ''}
      ${rad && rad !== ch ? `<p class="muted small">${t('Ключ')}: <button class="linkbtn" data-ch="${esc(rad)}">${esc(rad)}</button> ${hz[rad] ? '— ' + esc(hz[rad][0].split(/[;,]/)[0]) : ''}</p>` : ''}
      ${words.length ? `<div class="panel-title">${t('Слова с этим знаком')}</div><div class="row">${words.slice(0, 14).map(w => `<button class="chip word${w.mine ? ' on' : ''}" data-word="${esc(w.h)}" data-py="${esc(w.p)}">${esc(w.h)} · ${esc(w.m || '')}</button>`).join('')}</div>` : ''}
      <p class="muted tiny">${t('Значения и разбор — на английском (Make Me a Hanzi).')}</p>`;
  }

  /* ---------- Общие колоды по ссылке ---------- */
  const link = id => location.origin + location.pathname + '?deck=' + id;
  async function shareDeck(id) {
    const Au = window.Auth;
    if (!Au) return A.toast('Вход не настроен');
    if (!Au.user) { A.toast('Войдите, чтобы делиться колодами'); return $('#acctBtn').click(); }
    const d = A.userDecks.find(x => x.id === id); if (!d) return;
    const list = A.cards.filter(c => (c.udecks || []).includes(id))
      .map(c => [c.hanzi, c.pinyin, { ...(c.tr || { ru: c.ru }), ...(c.trUser || {}) }, c.example || '']);
    if (!list.length) return A.toast('В колоде нет слов');
    const { data, error } = await Au.sb.from('shared_decks').insert({ name: d.name, cards: list }).select('id').single();
    if (error) { console.warn(error); return A.toast('Не получилось: {msg}', { msg: error.message }); }
    const url = link(data.id);
    try { await navigator.clipboard.writeText(url); } catch {}
    showShare(d.name, url);
  }
  const sdlg = document.createElement('dialog'); sdlg.id = 'shareDlg'; document.body.appendChild(sdlg);
  sdlg.onclick = e => { if (e.target === sdlg || e.target.closest('[data-close]')) sdlg.close(); };
  function showShare(name, url) {
    sdlg.innerHTML = `<h2 class="dlg-h">${t('Ссылка на колоду «{name}»', { name: esc(name) })}</h2>
      <p class="muted">${t('Ссылка скопирована. Отправьте её ученикам или друзьям: по ней колоду можно добавить себе, даже без аккаунта.')}</p>
      <input class="share-url" readonly value="${esc(url)}" onclick="this.select()">
      <div class="row center">${navigator.share ? `<button class="btn primary" id="shareNative">${t('Поделиться')}</button>` : ''}<button class="btn" data-close>${t('Закрыть')}</button></div>`;
    sdlg.showModal();
    const n = $('#shareNative'); if (n) n.onclick = () => navigator.share({ title: name, url }).catch(() => {});
  }
  // открыли сайт по ссылке ?deck=…
  (async function openShared() {
    const id = new URLSearchParams(location.search).get('deck');
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return;
    window.history.replaceState(null, '', location.pathname + location.hash);
    for (let i = 0; i < 20 && !window.Auth; i++) await new Promise(r => setTimeout(r, 100));
    if (!window.Auth) return A.toast('Вход не настроен');
    const { data, error } = await window.Auth.sb.from('shared_decks').select('name, cards').eq('id', id).maybeSingle();
    if (error || !data) return A.toast('Колода по ссылке не найдена');
    const list = (data.cards || []).filter(x => Array.isArray(x) && x[0] && x[1]).slice(0, 2000);
    sdlg.innerHTML = `<h2 class="dlg-h">${t('Колода «{name}»', { name: esc(data.name) })}</h2>
      <p class="muted">${t('Слов: {n}', { n: list.length })}</p>
      <div class="share-prev">${list.slice(0, 40).map(x => `<span class="chip">${esc(x[0])} · ${esc((x[2] && (x[2][lang()] || x[2].ru)) || '')}</span>`).join('')}${list.length > 40 ? ' …' : ''}</div>
      <div class="row center"><button class="btn primary" id="sharedAdd">${t('Добавить себе')}</button><button class="btn" data-close>${t('Закрыть')}</button></div>`;
    sdlg.showModal();
    $('#sharedAdd').onclick = () => {
      const tr = x => (x && typeof x === 'object') ? Object.fromEntries(Object.entries(x).filter(([k, v]) => /^[a-z]{2}$/.test(k) && typeof v === 'string').map(([k, v]) => [k, v.slice(0, 200)])) : {};
      const cs = list.map(x => { const r = tr(x[2]); return { hanzi: String(x[0]).slice(0, 20), pinyin: String(x[1]).slice(0, 60), ru: r.ru || Object.values(r)[0] || '', tr: Object.keys(r).length ? r : undefined, example: String(x[3] || '').slice(0, 300) }; });
      const { added, deck } = A.addCards(cs, String(data.name).slice(0, 40));
      sdlg.close(); A.toast('Добавлено в «{name}»: {n}', { name: deck ? deck.name : data.name, n: added || cs.length });
      A.showView('decks');
    };
  })();

  /* ---------- Анонимная статистика посещений (GoatCounter, без cookies) ---------- */
  const GC = ((window.SUPABASE_CONFIG || {}).analytics || {}).goatcounter;
  if (GC && /^[a-z0-9-]{2,40}$/.test(GC)) {
    window.goatcounter = { no_onload: true };
    const sc = document.createElement('script'); sc.async = true; sc.src = 'https://gc.zgo.at/count.js';
    sc.dataset.goatcounter = `https://${GC}.goatcounter.com/count`;
    sc.onload = () => { try { window.goatcounter.count({ path: location.pathname + '#study' }); } catch {} };
    document.head.appendChild(sc);
    addEventListener('hc:view', e => { try { window.goatcounter.count && window.goatcounter.count({ path: location.pathname + '#' + e.detail }); } catch {} });
  }

  window.Extras = { openDecomp, shareDeck, loadDict };
})();
