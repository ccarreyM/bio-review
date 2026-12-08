/* ===========================================================
   共享逻辑：渲染与导航（业务数据全部来自 /api）
   =========================================================== */

const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const LETTERS = ['A','B','C','D','E','F'];

/* 用户输入 / AI 输出统一转义，避免 innerHTML 注入 */
function esc(v){
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[c]));
}

/* 导入时间：YYYY-MM-DD HH:mm */
function importTime(ts){
  if (!ts) return '—';
  const d = new Date(Number(ts));
  if (isNaN(d.getTime())) return '—';
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* 失分类型（纯 UI 元数据，与用户数据无关） */
window.ERR_TYPE = {
  miss:    { label: '漏选',     cls: 'miss' },
  extra:   { label: '多选',     cls: 'extra' },
  both:    { label: '漏+多',    cls: 'both2' },
  dir:     { label: '方向反',   cls: 'dir' },
  blank:   { label: '空白/全否', cls: 'blank' },
  concept: { label: '概念',     cls: 'concept' }
};

const store = {
  key: 'bioquiz.v1',
  all(){ try { return JSON.parse(localStorage.getItem(this.key) || '{}'); } catch(e){ return {}; } },
  get(id){ return this.all()[id]; },
  set(id, val){
    const a = this.all(); a[id] = val;
    try { localStorage.setItem(this.key, JSON.stringify(a)); } catch(e){}
  },
  clear(){ try { localStorage.removeItem(this.key); } catch(e){} }
};

/* ---------- 状态 ---------- */
let USER = null;
let OV = null;          // { papers, errors, stats }
let META_KPS = [];      // 知识点列表（内置 + 自定义）

async function loadOverview(){
  try { OV = await api('/api/overview'); } catch(e) { OV = null; }
  return OV;
}
async function loadKps(){
  try { const d = await api('/api/kps'); META_KPS = d.kps || []; } catch(e) { META_KPS = []; }
  return META_KPS;
}

/* ---------- 通用 ---------- */
function foot(){
  return `<footer><div class="wrap">
    <b>生物竞赛 · 错题复盘站</b>　细胞生物学 × 植物学<br>
    数据按账号隔离：总览与错题统计只显示你自己的记录。<br>
    计分口径：全对 2 分；错 1 个选项 1 分；错 2 个选项 0.2 分；错 3 个及以上 0 分。漏选与多选同样计入。
  </div></footer>`;
}

function barRows(rows, cls){
  return `<div class="bars">${rows.map((r,i)=>`
    <div class="bar-row ${r.cls||cls||''}">
      <div class="bar-label" title="${esc(r.label)}">${esc(r.label)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${r.pct}%;--d:${i}"></div></div>
      <div class="bar-val">${r.val}</div>
    </div>`).join('')}</div>`;
}

function moduleById(id){ return window.MODULES.find(m=>m.id===id); }
function kpName(id){
  const k = META_KPS.find(x => x.id === id);
  return k ? k.name : (moduleById(id) ? moduleById(id).name : id);
}
function errTypeTag(t){
  const c = window.ERR_TYPE[t] || { label:'未分类', cls:'' };
  return `<span class="tag ${c.cls}">${c.label}</span>`;
}
function subTag(sub){
  const label = { plant:'植物', cell:'细胞', both:'跨科', mix:'双科' }[sub] || sub;
  return `<span class="tag ${sub === 'both' ? 'both' : sub}">${label}</span>`;
}

const TYPE_DESC = {
  miss:'该选没选，最后一项没判完',
  extra:'不该选却选了，多勾一项',
  both:'一边少一个、一边多一个',
  dir:'上下、内外、正反判反',
  blank:'全判 F，或整题未作答',
  concept:'整个知识点没建立'
};

function loginWall(what){
  return `<div class="wrap"><section class="hero" style="padding:80px 0 40px">
    <div class="kicker">Sign in</div>
    <h1>登录后查看<em>${esc(what)}</em></h1>
    <p class="lede">总览和错题统计按账号隔离——每个人只看到自己的卷子和错题。登录后如果还没有数据，去「我的」录一道错题就有了。</p>
    <div style="margin-top:28px;display:flex;gap:12px;flex-wrap:wrap">
      <a class="btn" href="login.html">登录 / 注册</a>
      <a class="btn ghost" href="modules.html">先看知识点</a>
    </div>
  </section></div>${foot()}`;
}

/* ===========================================================
   首页
   =========================================================== */
async function renderHome(){
  USER = await bootAuth('home');
  await loadKps();
  if (!USER){ $('#app').innerHTML = loginWall('我的复盘'); return; }
  await loadOverview();

  const st = (OV && OV.stats) || { items:0, full:0, errors:0, byType:{}, bySub:{}, byMod:{}, byPaper:{} };
  const papers = (OV && OV.papers) || [];
  const byType = st.byType || {};
  const byMod = st.byMod || {};
  const errN = st.errors || 0;

  const paperRows = papers.map(p => ({
    label: p.code, pct: p.pct || 0, val: (p.pct || 0).toFixed(1) + '%',
    cls: p.subject === 'plant' ? 'plant' : p.subject === 'cell' ? 'cell' : 'mix'
  }));

  const typeOrder = ['miss','extra','both','dir','blank','concept'];
  const typeMax = Math.max(1, ...typeOrder.map(k => byType[k] || 0));
  const typeRows = typeOrder.map(k => ({
    label: window.ERR_TYPE[k].label, pct: (byType[k] || 0) / typeMax * 100,
    val: (byType[k] || 0) + ' 处', cls: 'dim'
  }));

  const modRank = META_KPS.map(k => ({ m: k, n: byMod[k.id] || 0 }))
    .filter(x => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 10);
  const modMax = modRank[0] ? modRank[0].n : 1;
  const modRows = modRank.map(x => ({
    label: x.m.name, pct: x.n / modMax * 100, val: x.n + ' 处',
    cls: x.m.subject === 'plant' ? 'plant' : x.m.subject === 'cell' ? 'cell' : 'mix'
  }));

  $('#app').innerHTML = `
  <div class="wrap">
    <section class="hero">
      <div class="kicker">生物竞赛 · 细胞与植物</div>
      <h1>把每一次<em>失分</em><br>变成下一题的得分</h1>
      <p class="lede">
        这是 <b>${esc(USER.username)}</b> 的复盘记录：${papers.length} 份卷、${st.items || 0} 道题、${errN} 条错题。
        每一条错题都标了"错在哪一项"，每一个失分知识点都配了可以当场做的练习。
      </p>

      <div class="stat-strip">
        <div class="stat"><div class="n">${st.items || 0}</div><div class="l">累计做题</div></div>
        <div class="stat"><div class="n">${errN}</div><div class="l">失分记录</div></div>
        <div class="stat"><div class="n">${Object.keys(byMod).length}</div><div class="l">涉及知识点</div></div>
        <div class="stat"><div class="n">${papers.length}<i>份</i></div><div class="l">已录卷子</div></div>
      </div>
    </section>

    ${papers.length ? `
    <section>
      <div class="sec-head">
        <h2 class="sec-title">卷面走势</h2>
        <p class="sec-sub">按录入顺序排列。植物 01 未记录总分，以全对题比例折算。</p>
      </div>
      ${barRows(paperRows)}
      <div class="legend">
        <span><i class="dot" style="background:var(--green)"></i>植物学</span>
        <span><i class="dot" style="background:var(--red)"></i>细胞生物学</span>
        <span><i class="dot" style="background:var(--gold)"></i>双科</span>
      </div>
    </section>` : `
    <section>
      <div class="card" style="text-align:center;padding:44px 24px">
        <div style="font-family:var(--serif);font-size:20px;margin-bottom:8px">还没有卷面记录</div>
        <p class="tiny muted" style="margin:0 0 18px">去「我的」拍一张卷子、填上你的答案，就能看到得分和错题分析。</p>
        <a class="btn" href="me.html">去录入错题</a>
      </div>
    </section>`}

    ${errN ? `
    <section>
      <div class="sec-head">
        <h2 class="sec-title">${errN} 处失分，分几类</h2>
        <p class="sec-sub">同样是"错"，性质不同：漏选多选是收尾，方向与空白是地基。</p>
      </div>
      <div class="grid g2">
        <div class="card">
          <div class="sec-num" style="margin-bottom:14px">失分类型分布</div>
          ${barRows(typeRows)}
        </div>
        <div class="card">
          <div class="sec-num" style="margin-bottom:14px">失分最集中的知识点</div>
          ${modRows.length ? barRows(modRows) : '<div class="empty">暂无分类数据</div>'}
        </div>
      </div>
    </section>` : ''}

    <section>
      <div class="sec-head"><h2 class="sec-title">从哪里开始</h2></div>
      <div class="grid g3">
        <a class="entry" href="stats.html">
          <span class="arrow">→</span>
          <div class="idx">01 / RECORDS</div>
          <h3>错题统计</h3>
          <p>你的 ${errN} 条错题逐条对照，可按科目、错型、模块筛选。</p>
        </a>
        <a class="entry" href="modules.html">
          <span class="arrow">→</span>
          <div class="idx">02 / KNOWLEDGE</div>
          <h3>知识点图谱</h3>
          <p>${window.MODULES.length} 个内置模块，加上从错题里长出来的自定义知识点。</p>
        </a>
        <a class="entry" href="me.html">
          <span class="arrow">→</span>
          <div class="idx">03 / PRACTICE</div>
          <h3>录入错题</h3>
          <p>拍照或手动录入，AI 生成总结与练习；题目和解析都在错题本里。</p>
        </a>
      </div>
    </section>
  </div>
  ${foot()}`;
}

/* ===========================================================
   错题统计页
   =========================================================== */
const Filter = { sub:'all', type:'all', kp:'all', q:'' };
let ALL_ERRORS = [];

async function renderStats(){
  USER = await bootAuth('stats');
  await loadKps();
  if (!USER){ $('#app').innerHTML = loginWall('错题统计'); return; }
  await loadOverview();

  const st = OV.stats;
  const papers = OV.papers;
  const byPaper = st.byPaper || {};

  const paperRows = papers.map(p => `
    <tr>
      <td class="nowrap"><b>${p.code}</b><div class="tiny muted">${p.date || ''}</div></td>
      <td class="nowrap">${subTag(p.subject)}</td>
      <td class="num">${p.score != null ? p.score + ' / ' + p.max : '—'}</td>
      <td class="num">${(p.pct || 0).toFixed(1)}%${p.est ? '<span class="muted">*</span>' : ''}</td>
      <td class="num">${p.full} / ${p.items}</td>
      <td class="num">${byPaper[p.id] || 0}</td>
      <td class="muted tiny">${p.scope || ''}</td>
      <td class="muted tiny nowrap">${importTime(p.createdAt)}</td>
    </tr>`).join('');

  const typeCards = Object.keys(window.ERR_TYPE).map(k => {
    const n = (st.byType || {})[k] || 0;
    const pct = st.errors ? (n / st.errors * 100).toFixed(0) : 0;
    return `<div class="typecard">
      <div class="th">${errTypeTag(k)}<span class="tn">${n}</span></div>
      <div class="td">${TYPE_DESC[k]}</div>
      <div class="tp">占全部失分 ${pct}%</div>
    </div>`;
  }).join('');

  $('#app').innerHTML = `
  <div class="wrap">
    <section style="padding-bottom:20px">
      <div class="kicker">Records</div>
      <h1 style="font-size:clamp(30px,4.4vw,46px)">错题统计</h1>
      <p class="lede"><b>${esc(USER.username)}</b> 的记录。错题本在最前面——题目、逐项解析、总结都在这里改。</p>
    </section>

    ${st.errors ? `
    <section style="padding-top:0" id="errbook">
      <div class="sec-head">
        <h2 class="sec-title">错题本</h2>
        <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
          <p class="sec-sub" id="errCount" style="margin:0"></p>
          <button class="btn ghost" id="genAll" type="button" style="display:none;padding:7px 16px;font-size:12.5px">一键生成解析</button>
          <span class="tiny muted" id="genProg"></span>
        </div>
      </div>
      <div class="filterbar">
        <select id="fSub"><option value="all">全部科目</option><option value="plant">植物学</option><option value="cell">细胞生物学</option></select>
        <select id="fType"><option value="all">全部错型</option>
          ${Object.keys(window.ERR_TYPE).map(k => `<option value="${k}">${window.ERR_TYPE[k].label}</option>`).join('')}
        </select>
        <select id="fKp"><option value="all">全部模块</option>
          ${META_KPS.filter(k => st.byMod[k.id]).map(k => `<option value="${k.id}">${esc(k.name)}（${st.byMod[k.id]}）</option>`).join('')}
        </select>
        <input class="search" id="errSearch" placeholder="搜索题干、错因、知识点…" autocomplete="off">
      </div>
      <div id="errList"></div>
    </section>` : ''}

    <section>
      <div class="sec-head">
        <h2 class="sec-title">卷面明细</h2>
        <p class="sec-sub">* 该卷未记录总分，按全对题比例折算。</p>
      </div>
      ${papers.length ? `<div class="table-wrap"><table>
        <thead><tr><th>卷</th><th>科目</th><th>得分</th><th>得分率</th><th>全对 / 题量</th><th>失分题</th><th>覆盖范围</th><th>导入时间</th></tr></thead>
        <tbody>${paperRows}</tbody>
      </table></div>` : `<div class="empty">还没有卷面记录。<a href="me.html" style="color:var(--red)">去录入</a></div>`}
    </section>

    ${st.errors ? `
    <section>
      <div class="sec-head">
        <h2 class="sec-title">失分类型</h2>
        <p class="sec-sub">同样是"错"，性质完全不同。</p>
      </div>
      <div class="grid g3" style="gap:12px">${typeCards}</div>
    </section>` : ''}
  </div>
  ${foot()}`;

  if (!st.errors) return;

  try { const d = await api('/api/errors'); ALL_ERRORS = d.errors || []; } catch(e) { ALL_ERRORS = []; }

  const cardHTML = (e) => {
    const opts = (e.genQuestions && e.genQuestions[0] && e.genQuestions[0].opts) || [];
    return `
    <a class="err-card err-card-link" href="error.html?id=${e.id}">
      <div class="err-card-head">
        ${e.type ? errTypeTag(e.type) : '<span class="tag concept">导入</span>'}
        ${subTag(e.subject)}
        <span class="tag concept">${esc(e.kpName)}</span>
        <span class="tag">题号 ${esc(e.qno || '—')}</span>
        ${e.paperCode ? `<a class="tag paper-link" href="paper.html?code=${encodeURIComponent(e.paperCode)}" title="查看整卷">${esc(e.paperCode)} ↗</a>` : ''}
        <span class="err-ans" style="margin-left:auto">
          你的 <span class="you">${esc(e.yourAns || '—')}</span> → 标准 <span class="std">${esc(e.stdAns || '—')}</span>
        </span>
      </div>
      ${e.stem
        ? `<p class="err-card-stem">${esc(e.stem)}</p>`
        : `<p class="err-card-stem err-card-missing">题干未录入</p>`}
      ${opts.length ? `<div class="err-opts">${opts.map((o, j) =>
        `<div class="gen-opt">${'ABCD'[j]}. ${esc(o)}</div>`).join('')}</div>` : ''}
      <div class="err-card-foot">
        <span>${e.hasGen ? '看逐项解析' : '看详情'}</span><span class="arrow">→</span>
      </div>
    </a>`;
  };

  const filtered = () => {
    let list = ALL_ERRORS.slice();
    if (Filter.sub !== 'all') list = list.filter(e => e.subject === Filter.sub);
    if (Filter.type !== 'all') list = list.filter(e => e.type === Filter.type);
    if (Filter.kp !== 'all') list = list.filter(e => e.kp === Filter.kp);
    if (Filter.q) {
      const q = Filter.q.toLowerCase();
      list = list.filter(e => ((e.note || '') + ' ' + e.kpName + ' ' + (e.stem || '') + ' ' + (e.qno || ''))
        .toLowerCase().includes(q));
    }
    return list;
  };

  const draw = () => {
    const list = filtered();
    $('#errCount').textContent = `当前显示 ${list.length} 条 / 共 ${ALL_ERRORS.length} 条`;
    const pending = list.filter(e => !e.hasGen).length;
    const ga = $('#genAll');
    ga.style.display = pending ? '' : 'none';
    ga.textContent = `一键生成解析（${pending}）`;
    ga.disabled = false;
    if (!list.length) { $('#errList').innerHTML = `<div class="empty">没有符合条件的错题。</div>`; return; }
    $('#errList').innerHTML = list.map(cardHTML).join('');
  };

  // 按当前筛选范围，把还没生成解析的错题逐条生成
  const genAll = async () => {
    const pending = filtered().filter(e => !e.hasGen);
    if (!pending.length) return;
    if (!confirm(`将为 ${pending.length} 条错题生成解析与配套练习。\n每条约 20 秒，总共可能要 ${Math.ceil(pending.length * 0.4)} 分钟，期间请勿关闭页面。\n\n继续？`)) return;

    const btn = $('#genAll');
    const prog = $('#genProg');
    btn.disabled = true;
    btn.textContent = '生成中…';
    let ok = 0, fail = 0;

    for (let i = 0; i < pending.length; i++) {
      prog.textContent = `正在生成第 ${i + 1} / ${pending.length} 条… 成功 ${ok} 失败 ${fail}`;
      try {
        await api('/api/generate/' + pending[i].id, { method: 'POST' });
        ok++;
      } catch (e) { fail++; }
    }

    try {
      const d = await api('/api/errors');
      ALL_ERRORS = d.errors || [];
    } catch (e) {}
    btn.disabled = false;
    prog.textContent = `完成：成功 ${ok} 条${fail ? '，失败 ' + fail + ' 条' : ''}`;
    draw();
  };

  $('#fSub').onchange = e => { Filter.sub = e.target.value; draw(); };
  $('#fType').onchange = e => { Filter.type = e.target.value; draw(); };
  $('#fKp').onchange = e => { Filter.kp = e.target.value; draw(); };
  $('#errSearch').oninput = e => { Filter.q = e.target.value.trim(); draw(); };
  $('#genAll').onclick = genAll;
  draw();

  // 页面是 JS 渲染的，锚点要在渲染后自己跳一次
  if (location.hash === '#errbook') {
    const box = document.getElementById('errbook');
    if (box) setTimeout(() => box.scrollIntoView({ block: 'start' }), 60);
  }
}

/* ===========================================================
   知识点列表
   =========================================================== */
async function renderModules(){
  USER = await bootAuth('mods');
  await loadKps();
  if (USER) await loadOverview();

  const byMod = (OV && OV.stats.byMod) || {};
  const done = store.all();
  const qs = window.QUESTIONS;

  const card = m => {
    const nErr = byMod[m.id] || 0;
    const list = qs.filter(q => q.k === m.id);
    const answered = list.filter(q => done[q.id]).length;
    const correct = list.filter(q => done[q.id] && done[q.id].ok).length;
    const pct = list.length ? Math.round(answered / list.length * 100) : 0;
    return `<a class="mod-card${nErr >= 8 ? ' is-weak' : ''}" href="module.html?id=${m.id}">
      <div class="top">${subTag(m.sub)}
        ${nErr >= 8 ? '<span class="tag extra">薄弱</span>' : ''}
        <span class="tiny muted" style="margin-left:auto">${nErr ? nErr + ' 处失分' : (USER ? '已掌握' : '')}</span></div>
      <h3>${esc(m.name)}</h3>
      <div class="meta"><span>${list.length} 题练习</span><span>·</span>
        <span>${answered ? `已做 ${answered}，对 ${correct}` : '未开始'}</span></div>
      <div class="prog"><i style="width:${pct}%"></i></div>
    </a>`;
  };

  const cell  = window.MODULES.filter(m => m.sub === 'cell');
  const plant = window.MODULES.filter(m => m.sub === 'plant');
  const cellErr = cell.reduce((s2, m) => s2 + (byMod[m.id] || 0), 0);
  const plantErr = plant.reduce((s2, m) => s2 + (byMod[m.id] || 0), 0);

  $('#app').innerHTML = `
  <div class="wrap">
    <section style="padding-bottom:20px">
      <div class="kicker">Knowledge Map</div>
      <h1 style="font-size:clamp(30px,4.4vw,46px)">知识点图谱</h1>
      <p class="lede">按"错过什么"重新分组，而不是按教材章节。每个模块给出考点精要、易混对照、本模块错题与练习。</p>
    </section>

    <section style="padding-top:8px">
      <div class="sec-head">
        <h2 class="sec-title">细胞生物学</h2>
        <p class="sec-sub" id="cellSub">${cell.length} 个模块 · ${cellErr} 处失分</p>
      </div>
      <div class="grid g4" id="cellGrid">${cell.map(card).join('')}</div>
    </section>

    <section>
      <div class="sec-head">
        <h2 class="sec-title">植物学</h2>
        <p class="sec-sub" id="plantSub">${plant.length} 个模块 · ${plantErr} 处失分</p>
      </div>
      <div class="grid g4" id="plantGrid">${plant.map(card).join('')}</div>
    </section>

    <section id="otherKpSection" style="display:none">
      <div class="sec-head">
        <h2 class="sec-title">跨学科知识点</h2>
        <p class="sec-sub">从错题里长出来的，不属于细胞或植物单一学科的那些。</p>
      </div>
      <div class="grid g4" id="otherKpGrid"></div>
    </section>
  </div>
  ${foot()}`;

  loadCustomKps();
}

async function loadCustomKps(){
  // 没有题目的自定义知识点不显示——图谱里只留有题可练的
  const custom = META_KPS.filter(k => !k.builtin && (k.bank || 0) > 0);
  if (!custom.length) return;
  const cardHtml = k => `
    <a class="mod-card is-custom" href="module.html?id=${k.id}">
      <div class="top"><span class="tag both">自定义</span>
        <span class="tiny muted">${k.bank ? k.bank + ' 道题' : '暂无题目'}</span></div>
      <h3>${esc(k.name)}</h3>
      <div class="meta"><span>来自错题录入</span></div>
      <div class="prog"><i style="width:0"></i></div>
    </a>`;
  const cellC  = custom.filter(k => k.subject === 'cell');
  const plantC = custom.filter(k => k.subject === 'plant');
  const otherC = custom.filter(k => k.subject !== 'cell' && k.subject !== 'plant');
  const cg = document.getElementById('cellGrid');
  const pg = document.getElementById('plantGrid');
  if (cellC.length && cg)  cg.insertAdjacentHTML('beforeend', cellC.map(cardHtml).join(''));
  if (plantC.length && pg) pg.insertAdjacentHTML('beforeend', plantC.map(cardHtml).join(''));
  if (otherC.length) {
    const sec = document.getElementById('otherKpSection');
    const grid = document.getElementById('otherKpGrid');
    if (sec && grid) { sec.style.display = ''; grid.innerHTML = otherC.map(cardHtml).join(''); }
  }
}

/* ===========================================================
   知识点详情
   =========================================================== */
async function renderModulePage(){
  USER = await bootAuth('mods');
  await loadKps();
  const id = new URLSearchParams(location.search).get('id');
  const m = moduleById(id);

  if (!m) { await renderCustomModule(id); return; }

  let errs = [];
  if (USER) {
    try { const d = await api('/api/errors'); errs = d.errors.filter(e => e.kp === m.id); } catch(e) {}
  }
  const qs = window.QUESTIONS.filter(q => q.k === m.id);

  $('#app').innerHTML = `
  <div class="wrap">
    <div class="crumb"><a href="modules.html">知识点</a> ／ ${m.name}</div>
    <div class="mhead">
      ${subTag(m.sub)}
      <h1>${esc(m.name)}</h1>
      <p class="lead">${m.lead}</p>
      <div class="tiny muted" style="margin-top:14px">
        ${USER ? errs.length + ' 处失分 · ' : ''}${qs.length} 道练习
      </div>
      <div style="margin-top:18px">
        <a class="btn ghost" href="quiz.html?k=${m.id}&auto=1">用这个模块组一套题 →</a>
        <a class="btn ghost" href="print.html?mode=module&id=${m.id}">打印本模块练习</a>
      </div>
    </div>

    <section>
      <div class="sec-head"><h2 class="sec-title">考点精要</h2></div>
      <ol class="point-list">${m.points.map(p => `<li>${p}</li>`).join('')}</ol>
    </section>

    <section>
      <div class="sec-head">
        <h2 class="sec-title">易混对照</h2>
        <p class="sec-sub">只写"差在哪一句"，不写完整定义。</p>
      </div>
      <div class="table-wrap" style="border:0;background:transparent">
        <table class="pairs">
          <thead><tr><th>概念 A</th><th>概念 B</th><th>差在哪</th></tr></thead>
          <tbody>${m.pairs.map(p => `<tr><td>${p.a}</td><td>${p.b}</td><td>${p.n}</td></tr>`).join('')}</tbody>
        </table>
      </div>
    </section>

    ${errs.length ? `
    <section>
      <div class="sec-head">
        <h2 class="sec-title">本模块的 ${errs.length} 处失分</h2>
        <p class="sec-sub">同一道题错第二次，往往是因为只记住了答案，没记住判据。</p>
      </div>
      <div>${errs.map(e => `
        <div class="err-item">
          <div class="err-q">${e.qno || '·'}<small>${e.paperCode || '导入'}</small></div>
          <div class="err-body">
            <div class="err-head">
              ${e.type ? errTypeTag(e.type) : '<span class="tag concept">导入</span>'}
              <span class="err-ans">你的 <span class="you">${e.yourAns || '—'}</span> → 标准 <span class="std">${e.stdAns || '—'}</span></span>
            </div>
            ${e.stem ? `<p class="err-why">${esc(e.stem)}</p>` : ''}
            ${e.note ? `<p class="err-why">${esc(e.note)}</p>` : ''}
          </div>
        </div>`).join('')}</div>
    </section>` : ''}

    <section>
      <div class="sec-head">
        <h2 class="sec-title">练习 · ${qs.length} 题</h2>
        <p class="sec-sub">不定项选择，按竞赛口径计分。</p>
      </div>
      <div id="quizMount"></div>
    </section>
  </div>
  ${foot()}`;

  Quiz.mount($('#quizMount'), qs, { title: m.name, kp: m.id });
}

/* ---------- 自定义知识点详情 ---------- */
async function renderCustomModule(id){
  const kp = META_KPS.find(k => k.id === id);
  if (!kp) {
    $('#app').innerHTML = `<div class="wrap"><div class="empty">没有找到这个知识点。<a href="modules.html" style="color:var(--red)">返回列表</a></div></div>`;
    return;
  }
  let errs = [];
  if (USER) {
    try { const d = await api('/api/errors'); errs = d.errors.filter(e => e.kp === id); } catch(e) {}
  }

  $('#app').innerHTML = `
  <div class="wrap">
    <div class="crumb"><a href="modules.html">知识点</a> ／ ${kp.name}</div>
    <div class="mhead">
      <span class="tag both">自定义</span>
      <h1>${esc(kp.name)}</h1>
      <p class="lead">这个知识点是从错题里长出来的，还没有整理好的考点精要。下面是共享题库里属于它的题。</p>
      <div class="tiny muted" style="margin-top:14px">${kp.bank || 0} 道题</div>
      <div style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap">
        <a class="btn ghost" href="me.html">去录入相关错题 →</a>
        <a class="btn ghost" href="print.html?mode=bank&kp=${id}">打印这组题</a>
      </div>
    </div>

    ${errs.length ? `
    <section>
      <div class="sec-head"><h2 class="sec-title">我的 ${errs.length} 处失分</h2></div>
      <div>${errs.map(e => `
        <div class="err-item">
          <div class="err-q">${e.qno || '·'}<small>${e.paperCode || '导入'}</small></div>
          <div class="err-body">
            <div class="err-head"><span class="err-ans">你的 <span class="you">${e.yourAns || '—'}</span> → 标准 <span class="std">${e.stdAns || '—'}</span></span></div>
            ${e.stem ? `<p class="err-why">${esc(e.stem)}</p>` : ''}
            ${e.note ? `<p class="err-why">${esc(e.note)}</p>` : ''}
          </div>
        </div>`).join('')}</div>
    </section>` : ''}

    <section>
      <div class="sec-head">
        <h2 class="sec-title">练一练</h2>
        <p class="sec-sub">这些题由你和别人的错题生成，已汇入共享题库。</p>
      </div>
      <div id="customQuiz"></div>
    </section>
  </div>
  ${foot()}`;

  const mount = $('#customQuiz');
  try {
    const r = await fetch('/api/bank?kp=' + encodeURIComponent(id), { credentials: 'same-origin' });
    if (!r.ok) throw new Error('加载失败');
    const d = await r.json();
    if (!d.questions || !d.questions.length) {
      mount.innerHTML = `<div class="empty">还没有属于这个知识点的题。录一条相关错题，点生成就会有。</div>`;
      return;
    }
    mount.innerHTML = '';
    Quiz.run(mount, d.questions, { title: kp.name, kp: id });
  } catch (e) {
    mount.innerHTML = `<div class="empty">题库加载失败，稍后再试。</div>`;
  }
}

/* ---------- 启动 ---------- */
document.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (page === 'home') renderHome();
  else if (page === 'stats') renderStats();
  else if (page === 'mods') renderModules();
  else if (page === 'module') renderModulePage();
});
