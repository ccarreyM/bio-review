/* ===========================================================
   共享逻辑：统计、渲染、导航
   =========================================================== */

const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const LETTERS = ['A','B','C','D','E','F'];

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

/* ---------- 统计 ---------- */
function stats(){
  const papers = window.PAPERS;
  const errs   = window.ERRORS;
  const mods   = window.MODULES;
  const qs     = window.QUESTIONS;
  const items  = papers.reduce((s,p)=>s+p.items,0);
  const full   = papers.reduce((s,p)=>s+p.full,0);

  const byType = {};
  Object.keys(window.ERR_TYPE).forEach(k=>byType[k]=0);
  errs.forEach(e=>byType[e.t] = (byType[e.t]||0)+1);

  const byMod = {};
  errs.forEach(e=>byMod[e.k] = (byMod[e.k]||0)+1);

  const bySub = { plant:0, cell:0, mix:0 };
  errs.forEach(e=>{
    const m = mods.find(m=>m.id===e.k);
    if(m) bySub[m.sub] = (bySub[m.sub]||0)+1;
  });

  return { papers, errs, mods, qs, items, full, byType, byMod, bySub };
}

/* ---------- 通用渲染 ---------- */
function nav(active){
  const links = [
    ['index.html','总览','home'],
    ['stats.html','错题统计','stats'],
    ['modules.html','知识点','mods'],
    ['quiz.html','刷题','quiz']
  ];
  return `<header class="nav"><div class="nav-in">
    <a class="brand" href="index.html">
      <span class="brand-mark">生</span>
      <span>错题复盘站<small>BIO · REVIEW</small></span>
    </a>
    <nav class="nav-links">
      ${links.map(([h,t,k])=>`<a href="${h}" class="${k===active?'on':''}">${t}</a>`).join('')}
    </nav>
  </div></header>`;
}

function foot(){
  return `<footer><div class="wrap">
    <b>生物竞赛 · 错题复盘站</b>　细胞生物学 × 植物学<br>
    数据来自 12 份批改单与错题精解，共 ${window.PAPERS.reduce((s,p)=>s+p.items,0)} 道题、${window.ERRORS.length} 条错题记录。<br>
    计分口径：全对 2 分；错 1 个选项 1 分；错 2 个选项 0.2 分；错 3 个及以上 0 分。漏选与多选同样计入。
  </div></footer>`;
}

function barRows(rows, cls){
  return `<div class="bars">${rows.map((r,i)=>`
    <div class="bar-row ${r.cls||cls||''}">
      <div class="bar-label" title="${r.label}">${r.label}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${r.pct}%;--d:${i}"></div></div>
      <div class="bar-val">${r.val}</div>
    </div>`).join('')}</div>`;
}

function animateBars(){ /* 动画由 CSS 完成，此处保留空实现 */ }

function moduleById(id){ return window.MODULES.find(m=>m.id===id); }
function paperById(id){ return window.PAPERS.find(p=>p.id===id); }

function errTypeTag(t){
  const c = window.ERR_TYPE[t] || { label:t, cls:'' };
  return `<span class="tag ${c.cls}">${c.label}</span>`;
}
function subTag(sub){
  const label = { plant:'植物', cell:'细胞', mix:'双科' }[sub] || sub;
  return `<span class="tag ${sub}">${label}</span>`;
}

/* ===========================================================
   首页
   =========================================================== */
function renderHome(){
  const s = stats();
  $('#nav').innerHTML = nav('home');

  const missish = s.byType.miss + s.byType.extra + s.byType.both;
  const deep    = s.byType.dir + s.byType.blank + s.byType.concept;

  /* 卷面得分率 */
  const paperRows = s.papers.map(p=>({
    label: p.code, pct: p.pct, val: p.pct.toFixed(1) + '%',
    cls: p.subject === 'plant' ? 'plant' : p.subject === 'cell' ? 'cell' : 'mix'
  }));

  /* 失分类型 */
  const typeOrder = ['miss','extra','both','dir','blank','concept'];
  const typeMax = Math.max(...typeOrder.map(k=>s.byType[k]||0));
  const typeRows = typeOrder.map(k=>{
    const n = s.byType[k] || 0;
    return { label: window.ERR_TYPE[k].label, pct: n/typeMax*100, val: n + ' 处', cls: 'dim' };
  });

  /* 模块失分排行 */
  const modRank = s.mods
    .map(m=>({ m, n: s.byMod[m.id] || 0 }))
    .sort((a,b)=>b.n-a.n)
    .slice(0, 10);
  const modMax = modRank[0] ? modRank[0].n : 1;
  const modRows = modRank.map(x=>({
    label: x.m.name, pct: x.n/modMax*100, val: x.n + ' 处',
    cls: x.m.sub === 'plant' ? 'plant' : x.m.sub === 'cell' ? 'cell' : 'mix'
  }));

  $('#app').innerHTML = `
  <div class="wrap">
    <section class="hero">
      <div class="kicker">生物竞赛 · 细胞与植物</div>
      <h1>把每一次<em>失分</em><br>变成下一题的得分</h1>
      <p class="lede">
        12 份卷、${s.items} 道题、${s.errs.length} 条错题记录，按知识模块重新归拢。
        每一条错题都标了"错在哪一项"，每一个失分知识点都配了可以当场做的练习。
      </p>

      <div class="stat-strip">
        <div class="stat"><div class="n">${s.items}</div><div class="l">累计做题</div></div>
        <div class="stat"><div class="n">${s.errs.length}</div><div class="l">失分记录</div></div>
        <div class="stat"><div class="n">${s.mods.length}</div><div class="l">知识模块</div></div>
        <div class="stat"><div class="n">${s.qs.length}<i>题</i></div><div class="l">配套练习</div></div>
      </div>
    </section>

    <section>
      <div class="sec-head">
        <h2 class="sec-title">十二份卷的走势</h2>
        <p class="sec-sub">按批改时间排列。植物 01 未记录总分，以全对题比例折算；其余为得分率。</p>
      </div>
      ${barRows(paperRows)}
      <div class="legend">
        <span><i class="dot" style="background:var(--green)"></i>植物学</span>
        <span><i class="dot" style="background:var(--red)"></i>细胞生物学</span>
        <span><i class="dot" style="background:var(--gold)"></i>双科</span>
      </div>
    </section>

    <section>
      <div class="sec-head">
        <h2 class="sec-title">${s.errs.length} 处失分，分四种死法</h2>
        <p class="sec-sub">${missish} 处是"选项级"的收尾问题，${deep} 处是方向、空白或概念层面的缺口。</p>
      </div>
      <div class="grid g2">
        <div class="card">
          <div class="sec-num" style="margin-bottom:14px">失分类型分布</div>
          ${barRows(typeRows)}
          <p class="note" style="margin-top:20px">
            漏选与多选合计 ${s.byType.miss + s.byType.extra} 处，加上"漏+多"的 ${s.byType.both} 处，
            说明大部分失分不是不会，而是<b>没把最后一个选项判完</b>。
          </p>
        </div>
        <div class="card">
          <div class="sec-num" style="margin-bottom:14px">失分最集中的模块</div>
          ${barRows(modRows)}
          <p class="note" style="margin-top:20px">
            分生组织、维管组织、细胞壁三块占了失分的近一半，也是复练卷里最先被修掉的部分。
          </p>
        </div>
      </div>
    </section>

    <section>
      <div class="sec-head"><h2 class="sec-title">从哪里开始</h2></div>
      <div class="grid g3">
        <a class="entry" href="stats.html">
          <span class="arrow">→</span>
          <div class="idx">01 / RECORDS</div>
          <h3>错题统计</h3>
          <p>12 份卷的得分、${s.errs.length} 条错题逐条对照，可按科目、错型、模块筛选。</p>
        </a>
        <a class="entry" href="modules.html">
          <span class="arrow">→</span>
          <div class="idx">02 / KNOWLEDGE</div>
          <h3>知识点图谱</h3>
          <p>${s.mods.length} 个模块的考点精要与易混对照，每个都附本模块的错题与练习。</p>
        </a>
        <a class="entry" href="quiz.html">
          <span class="arrow">→</span>
          <div class="idx">03 / PRACTICE</div>
          <h3>开始刷题</h3>
          <p>${s.qs.length} 道不定项练习，按竞赛口径计分，做完立刻看逐项解析。</p>
        </a>
      </div>
    </section>

    <section>
      <div class="sec-head">
        <h2 class="sec-title">三条已经验证过的结论</h2>
        <p class="sec-sub">来自批改单自己的诊断，不是泛泛的学习建议。</p>
      </div>
      <div class="grid g3">
        <div class="card card-tight">
          <div class="sec-num">01</div>
          <h3 style="font-family:var(--serif);font-size:17px;font-weight:400;margin:10px 0 8px">收尾只走一半</h3>
          <p style="font-size:13.5px;color:var(--ink-2);margin:0;line-height:1.8">
            判完 A、B、C 就落笔，D 常常没看。落笔前强制给 D 项写一句判词，能吃掉四分之三的失分。
          </p>
        </div>
        <div class="card card-tight">
          <div class="sec-num">02</div>
          <h3 style="font-family:var(--serif);font-size:17px;font-weight:400;margin:10px 0 8px">相邻概念互相串门</h3>
          <p style="font-size:13.5px;color:var(--ink-2);margin:0;line-height:1.8">
            筛板↔筛胞、纹孔↔穿孔、纤维素↔半纤维素、液晶↔凝胶——每对只差一句话，却反复错。
          </p>
        </div>
        <div class="card card-tight">
          <div class="sec-num">03</div>
          <h3 style="font-family:var(--serif);font-size:17px;font-weight:400;margin:10px 0 8px">全判 F 等于交白卷</h3>
          <p style="font-size:13.5px;color:var(--ink-2);margin:0;line-height:1.8">
            植物 03 有 5 题四个选项全判"错"，白丢 5 分。四个选项必须至少选一个，不确定就选最像的。
          </p>
        </div>
      </div>
    </section>
  </div>
  ${foot()}`;
  animateBars();
}

/* ===========================================================
   错题统计页
   =========================================================== */
const Filter = { sub:'all', type:'all', kp:'all', q:'' };

const TYPE_DESC = {
  miss:'该选没选，最后一项没判完',
  extra:'不该选却选了，多勾一项',
  both:'一边少一个、一边多一个',
  dir:'上下、内外、正反判反',
  blank:'全判 F，或整题未作答',
  concept:'整个知识点没建立'
};

function renderStats(){
  const s = stats();
  $('#nav').innerHTML = nav('stats');

  const paperRows = s.papers.map(p=>`
    <tr>
      <td class="nowrap"><b>${p.code}</b><div class="tiny muted">${p.date}</div></td>
      <td class="nowrap">${subTag(p.subject)}</td>
      <td class="num">${p.score!=null ? p.score.toFixed(1)+' / '+p.max : '—'}</td>
      <td class="num">${p.pct.toFixed(1)}%${p.est?'<span class="muted">*</span>':''}</td>
      <td class="num">${p.full} / ${p.items}</td>
      <td class="num">${p.wrong}</td>
      <td class="muted tiny">${p.scope}</td>
    </tr>`).join('');

  const typeCards = Object.keys(window.ERR_TYPE).map(k=>{
    const n = s.byType[k] || 0;
    const pct = (n / s.errs.length * 100).toFixed(0);
    return `<div class="typecard">
      <div class="th">${errTypeTag(k)}<span class="tn">${n}</span></div>
      <div class="td">${TYPE_DESC[k]}</div>
      <div class="tp">占全部失分 ${pct}%</div>
    </div>`;
  }).join('');

  $('#app').innerHTML = `
  <div class="wrap">
    <section style="padding-bottom:24px">
      <div class="kicker">Records</div>
      <h1 style="font-size:clamp(30px,4.4vw,46px)">错题统计</h1>
      <p class="lede">先看卷面，再看条目。卷面告诉你分数走到哪里，条目告诉你分数丢在哪一项。</p>
    </section>

    <section style="padding-top:0">
      <div class="sec-head">
        <h2 class="sec-title">卷面明细</h2>
        <p class="sec-sub">* 该卷未记录总分，按全对题比例折算。</p>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr>
            <th>卷</th><th>科目</th><th>得分</th><th>得分率</th><th>全对 / 题量</th><th>失分题</th><th>覆盖范围</th>
          </tr></thead>
          <tbody>${paperRows}</tbody>
        </table>
      </div>
      <p class="note" style="margin-top:16px">
        合计 ${s.items} 题、全对 ${s.full} 题（${(s.full/s.items*100).toFixed(1)}%）、失分 ${s.errs.length} 处。
        植物 05 卷面另有 1 处分差无法逐题还原，故错题条目为 11 条。
      </p>
    </section>

    <section>
      <div class="sec-head">
        <h2 class="sec-title">失分类型</h2>
        <p class="sec-sub">同样是"错"，性质完全不同：前三种是收尾，后三种是地基。</p>
      </div>
      <div class="grid g3" style="gap:12px">${typeCards}</div>
    </section>

    <section>
      <div class="sec-head">
        <h2 class="sec-title">错题本</h2>
        <p class="sec-sub" id="errCount"></p>
      </div>

      <div class="filterbar">
        <select id="fSub">
          <option value="all">全部科目</option>
          <option value="plant">植物学</option>
          <option value="cell">细胞生物学</option>
        </select>
        <select id="fType">
          <option value="all">全部错型</option>
          ${Object.keys(window.ERR_TYPE).map(k=>`<option value="${k}">${window.ERR_TYPE[k].label}</option>`).join('')}
        </select>
        <select id="fKp">
          <option value="all">全部模块</option>
          ${s.mods.filter(m=>s.byMod[m.id]).map(m=>`<option value="${m.id}">${m.name}（${s.byMod[m.id]}）</option>`).join('')}
        </select>
        <input class="search" id="errSearch" placeholder="搜索错因、知识点…" autocomplete="off">
      </div>

      <div id="errList"></div>
    </section>
  </div>
  ${foot()}`;

  const draw = ()=>{
    let list = s.errs.slice();
    if(Filter.sub !== 'all'){
      list = list.filter(e=>{ const m = moduleById(e.k); return m && m.sub === Filter.sub; });
    }
    if(Filter.type !== 'all') list = list.filter(e=>e.t === Filter.type);
    if(Filter.kp !== 'all') list = list.filter(e=>e.k === Filter.kp);
    if(Filter.q){
      const q = Filter.q.toLowerCase();
      list = list.filter(e=>{
        const m = moduleById(e.k);
        return (e.w + ' ' + (m?m.name:'') + ' ' + e.p + ' ' + e.q).toLowerCase().includes(q);
      });
    }

    $('#errCount').textContent = `当前显示 ${list.length} 条 / 共 ${s.errs.length} 条`;

    if(!list.length){
      $('#errList').innerHTML = `<div class="empty">没有符合条件的错题，换个筛选试试。</div>`;
      return;
    }

    $('#errList').innerHTML = list.map(e=>{
      const p = paperById(e.p);
      const m = moduleById(e.k);
      return `<div class="err-item">
        <div class="err-q">${e.q}<small>${p ? p.code : ''}</small></div>
        <div class="err-body">
          <div class="err-head">
            ${errTypeTag(e.t)}
            ${m ? subTag(m.sub) : ''}
            <span class="err-ans">你的 <span class="you">${e.you}</span> → 标准 <span class="std">${e.ans}</span></span>
          </div>
          <p class="err-why">${e.w}</p>
          ${m ? `<div class="err-kp">知识点：<a href="module.html?id=${m.id}">${m.name}</a></div>` : ''}
        </div>
      </div>`;
    }).join('');
  };

  $('#fSub').onchange = e => { Filter.sub = e.target.value; draw(); };
  $('#fType').onchange = e => { Filter.type = e.target.value; draw(); };
  $('#fKp').onchange = e => { Filter.kp = e.target.value; draw(); };
  $('#errSearch').oninput = e => { Filter.q = e.target.value.trim(); draw(); };

  draw();
}

/* ===========================================================
   知识点列表
   =========================================================== */
function renderModules(){
  const s = stats();
  $('#nav').innerHTML = nav('mods');
  const done = store.all();

  const card = m => {
    const nErr = s.byMod[m.id] || 0;
    const qs = s.qs.filter(q=>q.k === m.id);
    const answered = qs.filter(q=>done[q.id]).length;
    const correct = qs.filter(q=>done[q.id] && done[q.id].ok).length;
    const pct = qs.length ? Math.round(answered / qs.length * 100) : 0;
    return `<a class="mod-card" href="module.html?id=${m.id}">
      <div class="top">
        ${subTag(m.sub)}
        <span class="tiny muted">${nErr ? nErr + ' 处失分' : '已掌握'}</span>
      </div>
      <h3>${m.name}</h3>
      <div class="meta">
        <span>${qs.length} 题练习</span>
        <span>·</span>
        <span>${answered ? `已做 ${answered}，对 ${correct}` : '未开始'}</span>
      </div>
      <div class="prog"><i style="width:${pct}%"></i></div>
    </a>`;
  };

  const cell  = s.mods.filter(m=>m.sub === 'cell');
  const plant = s.mods.filter(m=>m.sub === 'plant');

  $('#app').innerHTML = `
  <div class="wrap">
    <section style="padding-bottom:20px">
      <div class="kicker">Knowledge Map</div>
      <h1 style="font-size:clamp(30px,4.4vw,46px)">知识点图谱</h1>
      <p class="lede">按"错过什么"重新分组，而不是按教材章节。每个模块给出考点精要、易混对照、本模块错题与练习。</p>
    </section>

    <section class="shared-bank card" id="sharedBank">
      <div class="sec-head">
        <h2 class="sec-title">共享题库</h2>
        <p class="sec-sub">从选定的学科或知识点中随机抽题，生成可打印题库。</p>
      </div>
      <div class="bank-row">
        <div>
          <div class="tiny muted" style="margin-bottom:9px">学科</div>
          <div class="chips" id="bankSubjects">
            <button class="chip on" data-sub="all">全部</button>
            <button class="chip" data-sub="cell">细胞生物学</button>
            <button class="chip" data-sub="plant">植物学</button>
          </div>
        </div>
        <div class="bank-module">
          <div class="tiny muted" style="margin-bottom:9px">知识点（可选）</div>
          <select id="bankModule" class="search">
            <option value="all">全部知识点</option>
            ${s.mods.map(m=>`<option value="${m.id}">${m.name} · ${m.sub === 'cell' ? '细胞生物学' : '植物学'}</option>`).join('')}
          </select>
        </div>
      </div>
      <div style="margin-top:18px">
        <div class="tiny muted" style="margin-bottom:9px">打印题量</div>
        <div class="chips" id="bankCounts">
          ${[10,20,30,0].map(n=>`<button class="chip ${n===20?'on':''}" data-count="${n}">${n===0?'全部':n+' 题'}</button>`).join('')}
        </div>
      </div>
      <div class="qactions">
        <button class="btn" id="printSharedBank">打印题库</button>
        <span class="tiny muted" id="bankInfo"></span>
      </div>
    </section>

    <section style="padding-top:8px">
      <div class="sec-head">
        <h2 class="sec-title">细胞生物学</h2>
        <p class="sec-sub">${cell.length} 个模块 · ${s.bySub.cell} 处失分</p>
      </div>
      <div class="grid g4">${cell.map(card).join('')}</div>
    </section>

    <section>
      <div class="sec-head">
        <h2 class="sec-title">植物学</h2>
        <p class="sec-sub">${plant.length} 个模块 · ${s.bySub.plant} 处失分</p>
      </div>
      <div class="grid g4">${plant.map(card).join('')}</div>
    </section>
  </div>
  ${foot()}`;

  let subject = 'all';
  let moduleId = 'all';
  let count = 20;
  const bankModule = $('#bankModule');
  const bankInfo = $('#bankInfo');
  const bankPool = ()=>{
    if(moduleId !== 'all') return s.qs.filter(q=>q.k === moduleId);
    if(subject !== 'all') return s.qs.filter(q=>{
      const m = moduleById(q.k);
      return m && m.sub === subject;
    });
    return s.qs.slice();
  };
  const shuffleQuestions = questions=>{
    const result = questions.slice();
    for(let i=result.length-1;i>0;i--){
      const j = Math.floor(Math.random()*(i+1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  };
  const updateBank = ()=>{
    bankInfo.textContent = `当前范围 ${bankPool().length} 题可选`;
  };
  $$('#bankSubjects .chip').forEach(btn=>btn.onclick = ()=>{
    $$('#bankSubjects .chip').forEach(x=>x.classList.remove('on'));
    btn.classList.add('on');
    subject = btn.dataset.sub;
    if(moduleId !== 'all'){
      moduleId = 'all';
      bankModule.value = 'all';
    }
    updateBank();
  });
  bankModule.onchange = ()=>{
    moduleId = bankModule.value;
    if(moduleId !== 'all'){
      subject = moduleById(moduleId).sub;
      $$('#bankSubjects .chip').forEach(x=>x.classList.toggle('on', x.dataset.sub === subject));
    }
    updateBank();
  };
  $$('#bankCounts .chip').forEach(btn=>btn.onclick = ()=>{
    $$('#bankCounts .chip').forEach(x=>x.classList.remove('on'));
    btn.classList.add('on');
    count = Number(btn.dataset.count);
  });
  $('#printSharedBank').onclick = ()=>{
    const pool = bankPool();
    if(!pool.length){ alert('这个范围里没有题目。'); return; }
    const qs = shuffleQuestions(pool).slice(0, count > 0 ? count : pool.length);
    const scope = moduleId !== 'all' ? moduleById(moduleId).name
      : subject === 'cell' ? '细胞生物学'
      : subject === 'plant' ? '植物学' : '全部题目';
    Quiz.print(qs, `${scope} · 随机题库`);
  };
  updateBank();
}

/* ===========================================================
   知识点详情
   =========================================================== */
function renderModulePage(){
  const id = new URLSearchParams(location.search).get('id');
  const m = moduleById(id);
  $('#nav').innerHTML = nav('mods');

  if(!m){
    $('#app').innerHTML = `<div class="wrap"><div class="empty">没有找到这个知识点。<a href="modules.html" style="color:var(--red)">返回列表</a></div></div>`;
    return;
  }

  const errs = window.ERRORS.filter(e=>e.k === m.id);
  const qs = window.QUESTIONS.filter(q=>q.k === m.id);
  const pct = window.PAPERS.filter(p=>errs.some(e=>e.p===p.id));

  $('#app').innerHTML = `
  <div class="wrap">
    <div class="crumb"><a href="modules.html">知识点</a> ／ ${m.name}</div>
    <div class="mhead">
      ${subTag(m.sub)}
      <h1>${m.name}</h1>
      <p class="lead">${m.lead}</p>
      <div class="tiny muted" style="margin-top:14px">
        ${errs.length} 处失分 · ${pct.length} 份卷涉及 · ${qs.length} 道练习
      </div>
      <div style="margin-top:18px">
        <a class="btn ghost" href="quiz.html?k=${m.id}&auto=1">用这个模块组一套题 →</a>
      </div>
    </div>

    <section>
      <div class="sec-head"><h2 class="sec-title">考点精要</h2></div>
      <ol class="point-list">${m.points.map(p=>`<li>${p}</li>`).join('')}</ol>
    </section>

    <section>
      <div class="sec-head">
        <h2 class="sec-title">易混对照</h2>
        <p class="sec-sub">只写"差在哪一句"，不写完整定义。</p>
      </div>
      <div class="table-wrap" style="border:0;background:transparent">
        <table class="pairs">
          <thead><tr><th>概念 A</th><th>概念 B</th><th>差在哪</th></tr></thead>
          <tbody>
            ${m.pairs.map(p=>`<tr>
              <td>${p.a}</td><td>${p.b}</td><td>${p.n}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>

    ${errs.length ? `
    <section>
      <div class="sec-head">
        <h2 class="sec-title">本模块的 ${errs.length} 处失分</h2>
        <p class="sec-sub">同一道题错第二次，往往是因为只记住了答案，没记住判据。</p>
      </div>
      <div id="modErrs"></div>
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

  if(errs.length){
    $('#modErrs').innerHTML = errs.map(e=>{
      const p = paperById(e.p);
      return `<div class="err-item">
        <div class="err-q">${e.q}<small>${p?p.code:''}</small></div>
        <div class="err-body">
          <div class="err-head">
            ${errTypeTag(e.t)}
            <span class="err-ans">你的 <span class="you">${e.you}</span> → 标准 <span class="std">${e.ans}</span></span>
          </div>
          <p class="err-why">${e.w}</p>
        </div>
      </div>`;
    }).join('');
  }

  Quiz.mount($('#quizMount'), qs, { title: m.name });
}

/* ---------- 启动 ---------- */
document.addEventListener('DOMContentLoaded', ()=>{
  const page = document.body.dataset.page;
  if(page === 'home') renderHome();
  else if(page === 'stats') renderStats();
  else if(page === 'mods') renderModules();
  else if(page === 'module') renderModulePage();
});
