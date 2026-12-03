// Аккаунты и синхронизация прогресса через Supabase.
// Данные пользователя хранятся одной записью в таблице user_data (см. supabase.sql).
// localStorage остаётся рабочей копией: сайт работает и без сети, а изменения уходят в аккаунт через пару секунд.
'use strict';
(function () {
  const A = window.App, C = window.SUPABASE_CONFIG || {};
  const $ = s => document.querySelector(s);
  const btn = $('#acctBtn');
  if (!A || !btn) return;
  if (!C.url || !C.key) return;                                         // вход не настроен — сайт работает только локально
  if (!window.supabase) { console.warn('supabase-js не загрузился — вход недоступен'); return; }

  const t = (s, v) => A.tt(s, v), esc = A.esc;
  const sb = window.supabase.createClient(C.url, C.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const here = () => location.origin + location.pathname;

  // состояние синхронизации: чей прогресс лежит в браузере, какую версию из аккаунта мы видели последней, есть ли неотправленное
  const SK = 'hanzi-sync-v1';
  let sync = {}; try { sync = JSON.parse(localStorage.getItem(SK)) || {}; } catch {}
  const saveSync = () => localStorage.setItem(SK, JSON.stringify(sync));
  let user = null, applying = false, busy = false, again = false, timer = null, changes = 0, status = 'idle', syncedAt = null;
  let view = 'login', msg = null, recovery = false;

  btn.hidden = false;
  // для остальных частей сайта (платные колоды, общие колоды)
  const AuthApi = window.Auth = { sb, user: null, premium: false };
  async function checkPremium() {
    if (!user) { AuthApi.premium = false; return A.refreshDecks(); }
    const { data, error } = await sb.rpc('is_premium');
    AuthApi.premium = !error && data === true; A.refreshDecks();
  }

  /* ---------- синхронизация ---------- */
  const EMPTY = { cards: [], stats: { days: {} }, lessons: {}, userDecks: [] };
  const isEmpty = d => !(d.cards || []).length && !Object.keys((d.stats && d.stats.days) || {}).length
    && !Object.keys(d.lessons || {}).length && !(d.userDecks || []).length;

  function apply(d) { applying = true; try { A.applyData(d); } finally { applying = false; } }

  // Объединение двух версий прогресса: ничего не теряем, «выучено» побеждает «не выучено»
  function merge(a, b) {
    const cards = new Map();
    for (const c of [...(b.cards || []), ...(a.cards || [])]) {          // a (это устройство) идёт вторым и имеет приоритет в правках
      const k = c.hanzi + '|' + c.pinyin, o = cards.get(k);
      if (!o) { cards.set(k, { ...c }); continue; }
      const srs = {};
      for (const d of ['f', 'r']) { const x = (o.srs || {})[d], y = (c.srs || {})[d]; const z = !x ? y : !y ? x : (y.l > x.l || (y.l === x.l && y.d > x.d) ? y : x); if (z) srs[d] = z; }
      cards.set(k, { ...o, ...c, id: o.id, known: !!(o.known || c.known), knownRev: !!(o.knownRev || c.knownRev), srs: Object.keys(srs).length ? srs : undefined,
        udecks: [...new Set([...(o.udecks || []), ...(c.udecks || [])])], trUser: { ...(o.trUser || {}), ...(c.trUser || {}) } });
    }
    const days = { ...((b.stats && b.stats.days) || {}) };
    for (const [k, d] of Object.entries((a.stats && a.stats.days) || {})) {
      const o = days[k] || {}, r = { ...o };
      for (const f in d) r[f] = Math.max(+o[f] || 0, +d[f] || 0);
      days[k] = r;
    }
    const lessons = { ...(b.lessons || {}) };
    for (const [k, p] of Object.entries(a.lessons || {})) {
      const o = lessons[k];
      if (o && k.startsWith('__')) { const r = { ...o }; for (const f in p) r[f] = Math.max(+o[f] || 0, +p[f] || 0); lessons[k] = r; continue; }
      lessons[k] = !o ? p : { stars: Math.max(o.stars || 0, p.stars || 0), acc: Math.max(o.acc || 0, p.acc || 0),
        runs: Math.max(o.runs || 0, p.runs || 0), last: ((o.last || {}).at || 0) > ((p.last || {}).at || 0) ? o.last : p.last };
    }
    const decks = [...(b.userDecks || [])];
    for (const d of a.userDecks || []) if (!decks.some(x => x.id === d.id)) decks.push(d);
    return { v: 1, cards: [...cards.values()], stats: { days }, lessons, userDecks: decks, settings: a.settings || b.settings };
  }

  // Сначала спрашиваем только время последнего изменения (несколько байт) и скачиваем весь прогресс,
  // лишь если он правда изменился на другом устройстве — так трафик Supabase почти не расходуется
  async function fetchRemote() {
    const { data, error } = await sb.from('user_data').select('updated_at').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    if (!data) return null;                                               // в аккаунте ещё ничего нет
    if (sync.uid === user.id && data.updated_at === sync.rev) return data; // ничего нового — данные не нужны
    const full = await sb.from('user_data').select('data, updated_at').eq('user_id', user.id).maybeSingle();
    if (full.error) throw full.error;
    return full.data;
  }
  async function push() {
    const n = changes;
    const { data, error } = await sb.from('user_data')
      .upsert({ user_id: user.id, data: A.snapshot(), updated_at: new Date().toISOString() })
      .select('updated_at').single();
    if (error) throw error;
    sync.rev = data.updated_at; sync.uid = user.id; sync.dirty = changes !== n; saveSync();
  }

  // Главная процедура: сравнить версию в браузере и в аккаунте и привести их к одной
  async function reconcile() {
    if (!user) return;
    if (busy) { again = true; return; }
    busy = true; setStatus('sync');
    try {
      if (sync.uid && sync.uid !== user.id) { apply({ ...EMPTY }); sync = {}; saveSync(); }   // в браузере прогресс другого аккаунта
      const remote = await fetchRemote();
      const mine = sync.uid === user.id;
      if (!remote) await push();                                          // новый аккаунт — забираем прогресс с этого устройства
      else if (mine && remote.updated_at === sync.rev) { if (sync.dirty) await push(); }   // в аккаунте ничего нового
      else if (mine && !sync.dirty) {                                     // изменения пришли с другого устройства
        apply(remote.data); sync.rev = remote.updated_at; saveSync();
      } else {                                                            // первый вход на этом устройстве или правки с двух сторон
        const local = A.snapshot();
        if (isEmpty(local)) { apply(remote.data); sync.uid = user.id; sync.rev = remote.updated_at; sync.dirty = false; saveSync(); }
        else {
          apply(merge(local, remote.data || {})); await push();
          if (!mine) A.toast('Прогресс с этого устройства объединён с аккаунтом');
        }
      }
      syncedAt = new Date(); setStatus(sync.dirty ? 'dirty' : 'ok');
    } catch (e) {
      console.warn('sync', e); setStatus(navigator.onLine === false || /fetch|network/i.test(String(e && e.message)) ? 'offline' : 'error');
    } finally {
      busy = false;
      if (again || (sync.dirty && status !== 'offline' && status !== 'error')) { again = false; schedule(); }
    }
  }
  function schedule(ms = 4000) { clearTimeout(timer); timer = setTimeout(reconcile, ms); }

  A.onWrite(k => {
    if (k === A.KEYS.set) renderBtn();                                    // мог смениться язык
    if (applying || !user) return;
    changes++; if (!sync.dirty) { sync.dirty = true; saveSync(); }
    if (status !== 'sync') setStatus('dirty');
    schedule();
  });
  document.addEventListener('visibilitychange', () => {
    if (!user) return;
    if (document.visibilityState === 'hidden') { if (sync.dirty) { clearTimeout(timer); reconcile(); } }
    else schedule(200);                                                   // вернулись на вкладку — подтянем изменения с других устройств
  });
  window.addEventListener('online', () => user && schedule(200));

  /* ---------- вход и выход ---------- */
  sb.auth.onAuthStateChange((event, session) => {
    const prev = user; user = session ? session.user : null; AuthApi.user = user;
    setTimeout(() => {                                                    // вызовы Supabase нельзя делать прямо внутри этого обработчика
      if (event === 'PASSWORD_RECOVERY') { recovery = true; view = 'newpass'; msg = null; openDlg(); }
      if (!user || !prev || prev.id !== user.id) checkPremium();
      if (user && (!prev || prev.id !== user.id)) {
        if (event === 'SIGNED_IN' && !prev && !recovery) { A.toast('Вы вошли'); if ($('#authDlg').open && view !== 'newpass') $('#authDlg').close(); }
        reconcile();
      }
      if (!user) setStatus('idle');
      renderBtn(); if ($('#authDlg').open) renderDlg();
    }, 0);
  });

  // ссылка из письма могла устареть — Supabase сообщает об этом в адресе страницы
  (function urlErrors() {
    const p = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
    const code = p.get('error_code') || p.get('error');
    if (!code) return;
    A.toast(/expired/.test(code) ? 'Ссылка устарела — запросите новую' : 'Не получилось: {msg}', { msg: p.get('error_description') || code });
    window.history.replaceState(null, '', here());
  })();

  function errText(e) {
    const c = (e && (e.code || '')) + ' ' + (e && e.message || '');
    if (/invalid_credentials|Invalid login credentials/i.test(c)) return t('Неверный email или пароль');
    if (/email_not_confirmed|not confirmed/i.test(c)) return t('Email не подтверждён — откройте письмо со ссылкой');
    if (/user_already_exists|already registered/i.test(c)) return t('Такой email уже зарегистрирован — войдите');
    if (/rate_limit|rate limit|429/i.test(c)) return t('Слишком много попыток — попробуйте позже');
    if (/weak_password|at least 6|Password should/i.test(c)) return t('Пароль слишком простой: минимум 6 символов');
    if (/fetch|network/i.test(c)) return t('Нет связи с сервером');
    return t('Не получилось: {msg}', { msg: (e && e.message) || '?' });
  }

  async function signOut() {
    if (sync.dirty) { clearTimeout(timer); await reconcile(); }
    const warn = sync.dirty ? 'Не все изменения успели отправиться. Если выйти сейчас, они пропадут. Всё равно выйти?'
      : 'Выйти? Данные на этом устройстве будут очищены, в аккаунте они сохранятся.';
    if (!confirm(t(warn))) return;
    await sb.auth.signOut({ scope: 'local' });
    user = null; AuthApi.user = null; AuthApi.premium = false; apply({ ...EMPTY }); sync = {}; saveSync(); setStatus('idle');
    $('#authDlg').close(); renderBtn(); A.toast('Вы вышли из аккаунта');
  }

  async function deleteAccount() {
    if (!confirm(t('Удалить аккаунт и весь прогресс в нём? Это нельзя отменить.'))) return;
    const { error } = await sb.rpc('delete_user');
    if (error) { console.warn(error); msg = { bad: true, text: t('Не удалось удалить аккаунт') }; return renderDlg(); }
    await sb.auth.signOut({ scope: 'local' });
    user = null; AuthApi.user = null; AuthApi.premium = false; apply({ ...EMPTY }); sync = {}; saveSync(); setStatus('idle');
    $('#authDlg').close(); renderBtn(); A.toast('Аккаунт удалён');
  }

  /* ---------- интерфейс ---------- */
  function setStatus(s) { status = s; renderBtn(); const el = $('#authStatus'); if (el) el.textContent = statusText(); }
  function statusText() {
    if (status === 'sync') return t('Синхронизация…');
    if (status === 'dirty') return t('Есть несохранённые изменения');
    if (status === 'offline') return t('Нет связи — изменения отправятся позже');
    if (status === 'error') return t('Ошибка синхронизации — попробуем ещё раз позже');
    if (status === 'ok' && syncedAt) return t('Синхронизировано {time}', { time: syncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
    return '';
  }
  function renderBtn() {
    const name = user ? (user.email || '').split('@')[0] : t('Войти');
    $('#acctName').textContent = name;
    btn.setAttribute('aria-label', user ? t('Аккаунт') + ': ' + (user.email || '') : t('Войти'));
    btn.dataset.state = user ? status : 'guest';
  }

  function renderDlg() {
    const box = $('#authBody');
    const note = msg ? `<p class="auth-msg${msg.bad ? ' bad' : ''}">${esc(msg.text)}</p>` : '';
    if (view === 'newpass') {
      box.innerHTML = `<h2 class="dlg-h">${t('Новый пароль')}</h2><p class="muted">${t('Придумайте новый пароль.')}</p>
        <form id="authForm" class="auth-form" autocomplete="on">
          <label><span>${t('Новый пароль')}</span><input id="aPass" type="password" minlength="6" required autocomplete="new-password" placeholder="${t('Минимум 6 символов')}"></label>
          ${note}<button class="btn primary wide" type="submit">${t('Сохранить пароль')}</button></form>`;
    } else if (user) {
      box.innerHTML = `<h2 class="dlg-h">${t('Аккаунт')}</h2>
        <p class="auth-email">${esc(user.email || '')}</p>${AuthApi.premium ? `<p class="prem-tag">★ ${t('Премиум')}</p>` : ''}
        <p class="muted" id="authStatus">${statusText()}</p>${note}
        <div class="row"><button class="btn" id="aSync">${t('Синхронизировать')}</button>
          <button class="btn" id="aOut">${t('Выйти из аккаунта')}</button></div>
        <div class="auth-danger"><button class="btn small danger" id="aDel">${t('Удалить аккаунт')}</button></div>`;
    } else if (view === 'reset') {
      box.innerHTML = `<h2 class="dlg-h">${t('Восстановление пароля')}</h2>
        <form id="authForm" class="auth-form" autocomplete="on">
          <label><span>Email</span><input id="aEmail" type="email" required autocomplete="email"></label>
          ${note}<button class="btn primary wide" type="submit">${t('Отправить ссылку')}</button></form>
        <p class="auth-links"><button class="linkbtn" data-view="login">${t('Назад ко входу')}</button></p>`;
    } else {
      const reg = view === 'register';
      box.innerHTML = `<div class="seg auth-seg"><button data-view="login" class="${reg ? '' : 'active'}">${t('Вход')}</button>
          <button data-view="register" class="${reg ? 'active' : ''}">${t('Регистрация')}</button></div>
        <p class="muted auth-intro">${t('Войдите, чтобы прогресс хранился в аккаунте и был доступен на всех ваших устройствах. Без входа всё работает как раньше — данные остаются только в этом браузере.')}</p>
        ${C.google ? `<button class="btn wide google" id="aGoogle" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9h-4v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6h-4a12 12 0 0 0 0 10.9z"/><path fill="#EA4335" d="M12 4.8c1.7 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z"/></svg><span>${t('Войти через Google')}</span></button><div class="auth-or"><span>${t('или')}</span></div>` : ''}
        <form id="authForm" class="auth-form" autocomplete="on">
          <label><span>Email</span><input id="aEmail" type="email" required autocomplete="email"></label>
          <label><span>${t('Пароль')}</span><input id="aPass" type="password" required ${reg ? 'minlength="6"' : ''} autocomplete="${reg ? 'new-password' : 'current-password'}"${reg ? ` placeholder="${t('Минимум 6 символов')}"` : ''}></label>
          ${note}<button class="btn primary wide" type="submit">${reg ? t('Зарегистрироваться') : t('Войти')}</button></form>
        ${reg ? '' : `<p class="auth-links"><button class="linkbtn" data-view="reset">${t('Забыли пароль?')}</button></p>`}
        <p class="auth-legal"><a href="privacy.html" target="_blank" rel="noopener">${t('Политика конфиденциальности')}</a></p>`;
    }
  }
  function openDlg() { msg = msg && view === 'newpass' ? msg : null; renderDlg(); if (!$('#authDlg').open) $('#authDlg').showModal(); }

  btn.onclick = () => { if (!user && view === 'newpass' && !recovery) view = 'login'; msg = null; openDlg(); };
  $('#authClose').onclick = () => $('#authDlg').close();
  $('#authDlg').onclick = e => {
    if (e.target.id === 'authDlg') return e.target.close();
    const v = e.target.closest('[data-view]'); if (v) { view = v.dataset.view; msg = null; return renderDlg(); }
    if (e.target.closest('#aSync')) { clearTimeout(timer); reconcile(); }
    if (e.target.closest('#aOut')) signOut();
    if (e.target.closest('#aDel')) deleteAccount();
    if (e.target.closest('#aGoogle')) sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here() } });
  };
  $('#authDlg').onsubmit = async e => {
    e.preventDefault();
    const form = e.target, sub = form.querySelector('[type=submit]');
    const email = (form.querySelector('#aEmail') || {}).value, pass = (form.querySelector('#aPass') || {}).value;
    sub.disabled = true; msg = null;
    try {
      if (view === 'newpass') {
        const { error } = await sb.auth.updateUser({ password: pass }); if (error) throw error;
        recovery = false; view = 'login'; $('#authDlg').close(); A.toast('Пароль изменён'); return;
      }
      if (view === 'reset') {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: here() }); if (error) throw error;
        msg = { text: t('Если такой адрес зарегистрирован, мы отправили на него ссылку для смены пароля.') };
      } else if (view === 'register') {
        const { data, error } = await sb.auth.signUp({ email, password: pass, options: { emailRedirectTo: here() } }); if (error) throw error;
        if (data.user && Array.isArray(data.user.identities) && !data.user.identities.length) throw { code: 'user_already_exists' };
        if (!data.session) msg = { text: t('Мы отправили письмо на {email}. Откройте его, чтобы подтвердить адрес, и затем войдите.', { email }) };
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password: pass }); if (error) throw error;
      }
    } catch (err) { msg = { bad: true, text: errText(err) }; }
    if ($('#authDlg').open) { renderDlg(); const f = $('#aEmail'); if (f && email) f.value = email; }
    const s = $('#authForm [type=submit]'); if (s) s.disabled = false;
  };

  renderBtn();
})();
