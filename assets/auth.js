/* ===========================================================
   账号相关：API 封装 + 导航
   =========================================================== */

async function api(path, opts = {}) {
  const res = await fetch(path, Object.assign({
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' }
  }, opts, {
    body: opts.body ? JSON.stringify(opts.body) : undefined
  }));
  let data = null;
  try { data = await res.json(); } catch (e) { data = { error: '服务器返回异常' }; }
  if (!res.ok) throw new Error(data.error || ('请求失败 ' + res.status));
  return data;
}

function navAuth(active, user) {
  const links = [
    ['index.html', '总览', 'home'],
    ['stats.html', '错题统计', 'stats'],
    ['modules.html', '知识点', 'mods'],
    ['quiz.html', '刷题', 'quiz'],
    ['notes.html', '笔记出题', 'notes']
  ];
  const right = user
    ? `<a href="me.html" class="nav-user"><span class="avatar">${user.username.slice(0, 1)}</span>${user.username}</a>`
    : `<a href="login.html" class="nav-login">登录 / 注册</a>`;
  return `<header class="nav"><div class="nav-in">
    <a class="brand" href="index.html">
      <span class="brand-mark">生</span>
      <span>错题复盘站<small>BIO · REVIEW</small></span>
    </a>
    <nav class="nav-links">
      ${links.map(([h, t, k]) => `<a href="${h}" class="${k === active ? 'on' : ''}">${t}</a>`).join('')}
      ${right}
      ${window.Theme ? window.Theme.button() : ''}
    </nav>
  </div></header>`;
}

async function bootAuth(active) {
  let user = null;
  try { const d = await api('/api/me'); user = d.user; } catch (e) { user = null; }
  document.getElementById('nav').innerHTML = navAuth(active, user);
  return user;
}

async function logout() {
  try { await api('/api/logout', { method: 'POST' }); } catch (e) {}
  location.href = 'login.html';
}
