/* ===========================================================
   主题切换：跟随系统，可手动覆盖，记忆在 localStorage
   在 <head> 中同步执行，避免首屏闪白
   =========================================================== */
(function () {
  var KEY = 'bio-theme';
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) {}

  var sysDark = false;
  try { sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) {}

  var theme = saved || (sysDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);

  function label(t) { return t === 'dark' ? '☀' : '☾'; }

  function syncButtons() {
    var list = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < list.length; i++) {
      list[i].textContent = label(theme);
      list[i].setAttribute('title', theme === 'dark' ? '切换到浅色' : '切换到深色');
      list[i].setAttribute('aria-label', theme === 'dark' ? '切换到浅色' : '切换到深色');
    }
  }

  window.Theme = {
    get: function () { return theme; },
    set: function (t) {
      theme = t === 'dark' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', theme);
      try { localStorage.setItem(KEY, theme); } catch (e) {}
      syncButtons();
    },
    toggle: function () { this.set(theme === 'dark' ? 'light' : 'dark'); },
    button: function () {
      return '<button class="theme-btn" type="button" data-theme-toggle>' + label(theme) + '</button>';
    }
  };

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-theme-toggle]') : null;
    if (b) { e.preventDefault(); window.Theme.toggle(); }
  });

  document.addEventListener('DOMContentLoaded', syncButtons);
})();
