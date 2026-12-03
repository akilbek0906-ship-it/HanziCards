// Настройки входа через Supabase. Как их получить — в SETUP.md.
// Пока url и key пустые, кнопка входа скрыта, и сайт работает как раньше (всё хранится в браузере).
// Ключ сюда кладём только публичный (Publishable key или anon key). Ключ service_role / secret сюда НЕЛЬЗЯ.
window.SUPABASE_CONFIG = {
  url: 'https://skisqutzeynmjckntmel.supabase.co',
  key: 'sb_publishable_ev-sO3EMRiXP7AGjpyljsQ_TXo4EFoJ',
  google: true,   // true — показать кнопку «Войти через Google» (сначала настройте Google в Supabase, см. SETUP.md)
  premium: {
    price: '',    // например: '1990 ₸ в месяц' — покажется в окне «Открыть доступ»; пусто — цена не показывается
    contact: 'https://github.com/akilbek0906-ship-it/HanziCards/issues'   // куда писать, чтобы получить премиум (можно ссылку на Telegram: https://t.me/ваш_ник)
  }
};
