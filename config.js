// Настройки входа через Supabase. Как их получить — в SETUP.md.
// Пока url и key пустые, кнопка входа скрыта, и сайт работает как раньше (всё хранится в браузере).
// Ключ сюда кладём только публичный (Publishable key или anon key). Ключ service_role / secret сюда НЕЛЬЗЯ.
window.SUPABASE_CONFIG = {
  url: 'https://skisqutzeynmjckntmel.supabase.co',
  key: 'sb_publishable_ev-sO3EMRiXP7AGjpyljsQ_TXo4EFoJ',
  google: false   // true — показать кнопку «Войти через Google» (сначала настройте Google в Supabase, см. SETUP.md)
};
