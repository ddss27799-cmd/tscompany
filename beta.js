/* Бета-тестирование Quik.
   Бета-функции включаются в профиле, в разделе «Бета-тестирование», и видны только тем,
   кто их включил. Флаги хранятся в этом браузере: это удобство для тестировщиков,
   а не защита. Для закрытого доступа нужна серверная проверка (колонка в profiles). */
(function (global) {
  'use strict';

  const KEY = 'quik_beta_flags';

  const FEATURES = [
    {
      id: 'builder', name: 'Конструктор ботов', d: 'Бот из блоков, кнопок и кода', href: 'builder.html',
      c: ['#7b61ff', '#c8b8ff'],
      g: '<rect x="4" y="4" width="7" height="6" rx="2" fill="#fff"/><rect x="13" y="6" width="7" height="6" rx="2" fill="#fff"/><rect x="5" y="14" width="7" height="6" rx="2" fill="#fff"/>',
    },
    {
      id: 'store', name: 'Магазин', d: 'Боты и расширения', href: 'store.html',
      c: ['#ff8a3d', '#ffc04d'],
      g: '<rect x="4" y="4" width="7" height="7" rx="2" fill="#fff"/><rect x="13" y="4" width="7" height="7" rx="2" fill="#fff"/><rect x="4" y="13" width="7" height="7" rx="2" fill="#fff"/><rect x="13" y="13" width="7" height="7" rx="2" fill="#fff"/>',
    },
  ];

  function flags() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }
  function isOn(id) { return !!flags()[id]; }
  function set(id, on) {
    const f = flags();
    f[id] = !!on;
    localStorage.setItem(KEY, JSON.stringify(f));
  }
  function toggle(id) { set(id, !isOn(id)); }
  function feature(id) { return FEATURES.find((f) => f.id === id); }

  // Бета-плитки попадают в то же меню приложений, что и основные (через QAPPS из common.js)
  if (typeof QAPPS !== 'undefined') {
    FEATURES.forEach((f) => {
      QAPPS[f.id] = { name: f.name, d: f.d, c: f.c, href: f.href, g: f.g };
    });
  }

  // Заглушка для страницы бета-функции, если её не включили
  function gate(id) {
    if (isOn(id)) return true;
    const f = feature(id);
    const app = document.getElementById('app');
    if (app) {
      app.innerHTML = `<div class="gate">
        <h2>${f ? f.name : id} <span class="beta-tag">BETA</span></h2>
        <p>Функция пока в бета-тестировании. Включите её в профиле, в разделе «Бета-тестирование».</p>
        <a class="sm-b" href="index.html">Открыть профиль</a>
      </div>`;
    }
    return false;
  }

  global.QuikBeta = { features: FEATURES, isOn, set, toggle, feature, gate };
})(window);
