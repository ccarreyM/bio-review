/* ===========================================================
   刷题引擎：不定项选择 + 竞赛计分
   =========================================================== */

const Quiz = (() => {

  function grade(q, picks){
    const ans = q.ans;
    const miss  = ans.filter(x=>!picks.includes(x));
    const extra = picks.filter(x=>!ans.includes(x));
    const n = miss.length + extra.length;
    if(q.type === 'single'){
      return { miss, extra, n, ok: n === 0, score: n === 0 ? 2 : 0 };
    }
    const score = n === 0 ? 2 : n === 1 ? 1 : n === 2 ? 0.2 : 0;
    return { miss, extra, n, ok: n === 0, score };
  }

  function shuffle(a){
    const b = a.slice();
    for(let i=b.length-1;i>0;i--){
      const j = Math.floor(Math.random()*(i+1));
      [b[i],b[j]] = [b[j],b[i]];
    }
    return b;
  }

  /* ---------------- 运行一局 ---------------- */
  function run(mount, questions, opts = {}){
    const st = {
      qs: questions,
      i: 0,
      picks: [],
      results: [],
      locked: false,
      opts
    };

    function header(){
      return `<div class="qtop">
        <span>${opts.title || '练习'}　·　第 ${st.i+1} / ${st.qs.length} 题</span>
        <span class="qtop-right">
          <span>${st.qs[st.i].type === 'single' ? '单选' : '不定项'}</span>
          ${opts.cardExit === false ? '' : '<button class="quiz-exit" id="exitQ" type="button">退出</button>'}
        </span>
      </div>
      <div class="qprog"><i style="width:${(st.i)/st.qs.length*100}%"></i></div>`;
    }

    function doExit(){
      const answered = st.results.length;
      const tip = answered
        ? `已答 ${answered} 题，退出后这组的成绩不会保存。确定退出？`
        : '退出这次练习？';
      if(!confirm(tip)) return;
      if(opts.onExit) opts.onExit();
      else location.href = 'quiz.html';
    }

    function draw(){
      const q = st.qs[st.i];
      const picked = st.picks;

      mount.innerHTML = `<div class="card" style="padding:26px 26px 24px">
        ${header()}
        <h2 class="qstem">${q.stem}</h2>
        <div class="qhint">${q.type === 'single' ? '选出唯一正确的一项' : '选出所有正确项；若认为四项全错，直接提交'}</div>
        <div id="opts">
          ${q.opts.map((o,idx)=>{
            const L = LETTERS[idx];
            const sel = picked.includes(L);
            return `<div class="opt ${sel?'sel':''}" data-l="${L}">
              <span class="lt">${L}</span>
              <span>${o}</span>
              <span class="mk"></span>
            </div>`;
          }).join('')}
        </div>
        <div id="fb"></div>
        <div class="qactions">
          <button class="btn" id="act">提交</button>
          <span class="tiny muted" id="tip">未选任何项时，表示四项全错</span>
        </div>
      </div>`;

      $$('.opt', mount).forEach(el=>{
        el.onclick = ()=>{
          if(st.locked) return;
          const L = el.dataset.l;
          const k = picked.indexOf(L);
          if(k >= 0) picked.splice(k,1); else picked.push(L);
          el.classList.toggle('sel');
          sync();
        };
      });

      $('#act', mount).onclick = ()=>{
        if(!st.locked) submit();
        else next();
      };

      const exitBtn = $('#exitQ', mount);
      if(exitBtn) exitBtn.onclick = doExit;

      sync();
    }

    function sync(){
      if(st.locked) return;
      const n = st.picks.length;
      $('#tip', mount).textContent = n === 0
        ? '未选任何项时，表示四项全错'
        : `已选 ${st.picks.slice().sort().join('')}`;
    }

    function esc(t){
      return String(t == null ? '' : t).replace(/[&<>"']/g, c => ({
        '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
      }[c]));
    }

    function hasFullExplain(q){
      return Array.isArray(q.optEx) && q.optEx.length === 4 &&
        q.optEx.every(x => String(x || '').length >= 8);
    }

    function explainHTML(q){
      if (hasFullExplain(q)) {
        return `<div class="ans-lines">` + q.optEx.map((t, i) => {
          const right = q.ans.includes('ABCD'[i]);
          return `<div class="ans-line ${right ? 'ok' : 'no'}"><b>${'ABCD'[i]}．</b>${esc(String(t).replace(/^[A-D][．.、\s]*/, ''))}</div>`;
        }).join('') + `</div>`;
      }
      return `<p>${esc(q.ex || '')}</p><div class="ex-loading">正在补全逐项解析…</div>`;
    }

    async function loadExplain(q){
      const m = /^b(\d+)$/.exec(String(q.id || ''));
      try {
        const r = await fetch('/api/question/explain', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: m ? Number(m[1]) : 0,
            stem: q.stem, opts: q.opts, ans: q.ans, ex: q.ex
          })
        });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const d = await r.json();
        q.optEx = d.optEx;
        if (st.locked && st.qs[st.i] === q) {
          const box = $('#fb', mount);
          if (box) box.innerHTML = feedbackHTML(q);
        }
      } catch (e) {
        if (st.locked && st.qs[st.i] === q) {
          const el2 = $('.ex-loading', mount);
          if (el2) el2.textContent = '';
        }
      }
    }

    function feedbackHTML(q){
      const ok = st.results.length && st.results[st.results.length - 1].r.ok;
      const last = st.results[st.results.length - 1];
      const r = last ? last.r : { ok: true, n: 0 };
      const ansTxt = q.ans.length ? q.ans.join('') : '四项全错';
      const detail = r.n === 0
        ? '全对，+2 分'
        : `差异 ${r.n} 项（漏 ${r.miss.length}、多 ${r.extra.length}），本题 ${r.score} 分`;
      return `<div class="feedback ${r.ok ? '' : 'warn'}">
        <div class="fh"><b>${r.ok ? '答对' : '本题失分'}</b><span>标准答案 ${ansTxt}　·　${detail}</span></div>
        ${explainHTML(q)}
      </div>`;
    }

    function submit(){
      const q = st.qs[st.i];
      const r = grade(q, st.picks);
      st.locked = true;
      st.results.push({ q, picks: st.picks.slice(), r });
      store.set(q.id, { ok: r.ok, n: r.n, t: Date.now() });

      $$('.opt', mount).forEach(el=>{
        const L = el.dataset.l;
        const inAns = q.ans.includes(L);
        const picked = st.picks.includes(L);
        el.classList.add('locked');
        el.classList.remove('sel');
        const mk = $('.mk', el);
        if(inAns && picked){ el.classList.add('ok'); mk.textContent = '正确'; }
        else if(inAns && !picked){ el.classList.add('miss'); mk.textContent = '漏选'; }
        else if(!inAns && picked){ el.classList.add('bad'); mk.textContent = '多选'; }
      });

      const ok = r.ok;
      const ansTxt = q.ans.length ? q.ans.join('') : '四项全错';
      const detail = r.n === 0
        ? '全对，+2 分'
        : `差异 ${r.n} 项（漏 ${r.miss.length}、多 ${r.extra.length}），本题 ${r.score} 分`;

      $('#fb', mount).innerHTML = feedbackHTML(q);
      if (!hasFullExplain(q)) loadExplain(q);

      const btn = $('#act', mount);
      btn.disabled = false;
      btn.textContent = st.i === st.qs.length - 1 ? '看结果' : '下一题';
      $('#tip', mount).textContent = '';
      $('.qprog i', mount).style.width = ((st.i+1)/st.qs.length*100) + '%';
    }

    function next(){
      if(st.i === st.qs.length - 1){ result(); return; }
      st.i++; st.picks = []; st.locked = false;
      draw();
      mount.scrollIntoView({ behavior:'smooth', block:'center' });
    }

    function result(){
      const total = st.results.reduce((s,x)=>s+x.r.score,0);
      const max = st.results.length * 2;
      const fullN = st.results.filter(x=>x.r.ok).length;
      const pct = max ? total / max * 100 : 0;
      const wrong = st.results.filter(x=>!x.r.ok);

      const comment = pct >= 90
        ? '这一组已经稳了。下一步只练"最后一项"：每道题的 D 项都逼自己写一句判词。'
        : pct >= 75
        ? '主干已经建立，丢分集中在个别选项。把下面每一条差异读出声，比再做十题有用。'
        : pct >= 60
        ? '框架还在，细节没落地。先回到考点精要，把易混对照抄一遍再来。'
        : '这一块建议先看考点精要，不要直接刷题——错题会重复制造同样的错觉。';

      mount.innerHTML = `<div class="card" style="padding:0 26px 26px">
        <div class="result-hero">
          <div class="rl">本组得分</div>
          <div class="score">${(Math.round(total*10)/10).toString().replace(/\.0$/,'')}<i> / ${max}</i></div>
          <div class="rd">全对 ${fullN} 题　·　失分 ${wrong.length} 题　·　得分率 ${pct.toFixed(1)}%</div>
          <p class="note" style="margin:18px auto 0;max-width:520px;text-align:left;border-left-color:var(--red)">${comment}</p>
        </div>

        <div class="sec-num" style="margin-bottom:8px">逐题回顾</div>
        ${st.results.map((x,idx)=>{
          const q = x.q;
          const m = moduleById(q.k);
          return `<div class="review-item">
            <div class="rh">
              <span class="tag ${x.r.ok?'plant':'extra'}">${x.r.ok?'全对':x.r.score+' 分'}</span>
              <span class="muted tiny">第 ${idx+1} 题${m?' · '+m.name:''}</span>
            </div>
            <div class="rs">${q.stem}</div>
            <div class="ra">你的 ${x.picks.slice().sort().join('') || '（空）'}　→　标准 ${q.ans.length ? q.ans.join('') : '四项全错'}</div>
            ${x.r.ok ? '' : `<div class="tiny" style="color:var(--ink-2);margin-top:6px;line-height:1.75">${hasFullExplain(q) ? q.optEx.map((t,i)=>`<div>${esc(t)}</div>`).join('') : esc(q.ex)}</div>`}
          </div>`;
        }).join('')}

        <div class="qactions" style="margin-top:28px">
          ${wrong.length ? `<button class="btn red" id="retry">重练这 ${wrong.length} 题</button>` : ''}
          <button class="btn ghost" id="again">再来一组</button>
          <a class="btn ghost" href="modules.html">回到知识点</a>
        </div>
      </div>`;

      const rt = $('#retry', mount);
      if(rt) rt.onclick = ()=> run(mount, wrong.map(x=>x.q), { title:'错题重练' });
      $('#again', mount).onclick = ()=>{
        if(opts.onAgain) opts.onAgain();
        else run(mount, shuffle(st.qs), opts);
      };
      // 记到账号里（未登录会 401，静默忽略）
      try {
        fetch('/api/attempts', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: opts.title || '练习', kp: opts.kp || '',
            total: st.results.length,
            score: Math.round(total * 10) / 10,
            correct: fullN
          })
        }).catch(() => {});
      } catch (e) {}

      mount.scrollIntoView({ behavior:'smooth', block:'start' });
      if(opts.onFinish) opts.onFinish();
    }

    draw();
    return { exit: doExit };
  }

  /* ---------------- 模块页内嵌 ---------------- */
  function mount(el, qs, opts = {}){
    if(!el) return;
    if(!qs.length){ el.innerHTML = `<div class="empty">这个模块暂时没有配题。</div>`; return; }
    const render = ()=>{
      el.innerHTML = `<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:18px;flex-wrap:wrap">
        <div>
          <div style="font-family:var(--serif);font-size:18px">${qs.length} 道定向练习</div>
          <div class="tiny muted" style="margin-top:4px">按竞赛口径计分：全对 2 分，错 1 项 1 分，错 2 项 0.2 分。</div>
        </div>
        <button class="btn" id="startQ">开始练习</button>
      </div>`;
      $('#startQ', el).onclick = ()=> run(el, shuffle(qs), { title: opts.title || '练习', onExit: render });
    };
    render();
  }

  /* ---------------- 刷题页 ---------------- */
  function initPage(){
    const el = $('#quizMount');
    if(!el) return;

    const staticCount = window.QUESTIONS.length;
    const all = window.QUESTIONS.slice();   // 本地题库 + 共享题库合并
    let range = 'all', count = 20, pool = all;
    let bankLoaded = false, paperPool = [], paperLoaded = 0;
    let myPapers = [], papersLoaded = false;

    const subjectOf = q => q.subject || ((moduleById(q.k) || {}).sub) || '';

    /* 共享题库（所有人 AI 生成的题）并入练习池 */
    const loadBank = async () => {
      let out = [], offset = 0, matched = Infinity;
      try {
        while (offset < matched) {
          const r = await fetch('/api/bank?all=1&limit=200&offset=' + offset, { credentials: 'same-origin' });
          if (!r.ok) break;
          const d = await r.json();
          matched = d.matched || 0;
          const got = d.questions || [];
          out = out.concat(got);
          if (!got.length || out.length > 3000) break;
          offset += got.length;
        }
      } catch (e) {}
      const seen = new Set(all.map(q => q.id));
      out.forEach(q => { if (!seen.has(q.id)) { seen.add(q.id); all.push(q); } });
      bankLoaded = true;
    };

    /* 当前账号的卷子，供“按卷练习”使用 */
    const loadPapers = () => {
      if (papersLoaded) return Promise.resolve();
      return fetch('/api/papers', { credentials: 'same-origin' })
        .then(r => r.ok ? r.json() : null)
        .then(d => { myPapers = (d && d.papers) || []; papersLoaded = true; })
        .catch(() => { papersLoaded = true; });
    };

    const paperOptions = () => myPapers.filter(p => p.errors > 0).map(p => {
      const ts = p.createdAt || p.date;
      let d = '';
      if (ts) {
        const dt = new Date(ts);
        if (!isNaN(dt.getTime())) d = ` · ${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
      }
      return `<option value="${p.id}">${esc(p.name)}（${p.errors} 条错题）${d}</option>`;
    }).join('') || '<option value="">还没有可练的卷子，先去录入错题</option>';

    /* 只换下拉框内容，不重建整张卡片，否则展开的 select 会被关掉 */
    const fillPaperSelect = () => {
      const sel = document.getElementById('paperSel');
      if (!sel) return;
      const keep = sel.value;
      sel.innerHTML = paperOptions();
      if (keep && Array.from(sel.options).some(o => o.value === keep)) sel.value = keep;
    };

    const loadPaper = id => fetch('/api/bank?paper=' + id + '&all=1&limit=200', { credentials: 'same-origin' })
      .then(r => r.ok ? r.json() : null)
      .then(d => { paperPool = (d && d.questions) || []; paperLoaded = Number(id); })
      .catch(() => { paperPool = []; paperLoaded = Number(id); });

    // 用户错过的知识点（需要登录），用于"只练错过的模块"
    let errMods = new Set();
    fetch('/api/me', { credentials: 'same-origin' })
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (!d || !d.stats) return;
        errMods = new Set(Object.keys(d.stats.byKp || {}));
        const chip = document.querySelector('#rangeChips .chip[data-v="weak"]');
        if (chip && !errMods.size) chip.style.display = 'none';
      })
      .catch(() => {});

    let curQuiz = null;
    const topBtn = document.getElementById('pageExit');
    const showTop = h => { curQuiz = h; if(topBtn) topBtn.textContent = '退出练习'; };
    const hideTop = () => { curQuiz = null; if(topBtn) topBtn.textContent = '退出'; };
    if(topBtn) topBtn.onclick = () => {
      if(curQuiz) curQuiz.exit();
      else location.href = 'index.html';
    };

    function drawSetup(){
      hideTop();
      const modOptions = window.MODULES.map(m=>{
        const n = all.filter(q=>q.k===m.id).length;
        return `<option value="${m.id}">${m.name}（${n} 题）</option>`;
      }).join('');

      el.innerHTML = `<div class="card" style="padding:30px">
        <div class="sec-num">练习设置</div>
        <h2 style="font-family:var(--serif);font-size:26px;font-weight:400;margin:10px 0 6px">组一套属于你的卷子</h2>
        <p class="tiny muted" style="margin:0 0 24px">共 ${all.length} 道题（内置 ${staticCount} + 共享 ${all.length - staticCount}${bankLoaded ? '' : '，加载中…'}）。建议先从"只练错过的模块"开始，再过渡到全范围随机。</p>

        <div style="margin-bottom:18px">
          <div class="tiny muted" style="margin-bottom:9px">范围</div>
          <div class="chips" id="rangeChips">
            <button class="chip ${range==='all'?'on':''}" data-v="all">全部题目</button>
            <button class="chip ${range==='cell'?'on':''}" data-v="cell">细胞生物学</button>
            <button class="chip ${range==='plant'?'on':''}" data-v="plant">植物学</button>
            <button class="chip ${range==='weak'?'on':''}" data-v="weak">只练错过的模块</button>
            <button class="chip ${range==='mod'?'on':''}" data-v="mod">指定模块</button>
            <button class="chip ${range==='paper'?'on':''}" data-v="paper" id="chipPaper">按卷练习</button>
          </div>
        </div>

        <div id="modPick" style="margin-bottom:18px;display:${range==='mod'?'block':'none'}">
          <select id="modSel" class="search" style="width:100%;max-width:340px">${modOptions}</select>
        </div>

        <div id="paperPick" style="margin-bottom:18px;display:${range==='paper'?'block':'none'}">
          <select id="paperSel" class="search" style="width:100%;max-width:420px">
            ${paperOptions()}
          </select>
        </div>

        <div style="margin-bottom:26px">
          <div class="tiny muted" style="margin-bottom:9px">题量</div>
          <div class="chips" id="countChips">
            ${[10,20,30,0].map(n=>`<button class="chip ${count===n?'on':''}" data-v="${n}">${n===0?'全部':n+' 题'}</button>`).join('')}
          </div>
        </div>

        <div class="qactions">
          <button class="btn" id="startQuiz">开始</button>
          <span class="tiny muted" id="poolInfo"></span>
        </div>

        ${Object.keys(store.all()).length ? `<div style="margin-top:22px;border-top:1px solid var(--line-2);padding-top:16px">
          <span class="tiny muted">已做过 ${Object.keys(store.all()).length} 题 · </span>
          <button class="chip" id="resetProg">清空练习记录</button>
        </div>` : ''}
      </div>`;

      const info = ()=>{
        const n = pool.length;
        $('#poolInfo', el).textContent = `题库中共 ${n} 题可选`;
      };

      const build = ()=>{
        if(range === 'all') pool = all.slice();
        else if(range === 'cell') pool = all.filter(q=>subjectOf(q)==='cell');
        else if(range === 'plant') pool = all.filter(q=>subjectOf(q)==='plant');
        else if(range === 'weak') pool = all.filter(q=>errMods.has(q.k));
        else if(range === 'paper') {
          const id = $('#paperSel', el) ? $('#paperSel', el).value : '';
          pool = id && paperLoaded === Number(id) ? paperPool.slice() : [];
        }
        else if(range === 'mod'){
          const v = $('#modSel', el) ? $('#modSel', el).value : window.MODULES[0].id;
          pool = all.filter(q=>q.k === v);
        }
        info();
      };

      $$('#rangeChips .chip', el).forEach(b=>{
        b.onclick = ()=>{
          $$('#rangeChips .chip', el).forEach(x=>x.classList.remove('on'));
          b.classList.add('on');
          range = b.dataset.v;
          $('#modPick', el).style.display = range === 'mod' ? 'block' : 'none';
          $('#paperPick', el).style.display = range === 'paper' ? 'block' : 'none';
          if (range === 'paper') {
            // 重新拉卷子列表，避免下拉框还是初始化时的空状态
            $('#poolInfo', el).textContent = '正在加载卷子…';
            loadPapers().then(() => {
              fillPaperSelect();
              const pid = $('#paperSel', el) ? $('#paperSel', el).value : '';
              if (pid) {
                $('#poolInfo', el).textContent = '正在加载这张卷的题…';
                loadPaper(pid).then(build);
              } else build();
            });
            return;
          }
          if (!bankLoaded) {
            $('#poolInfo', el).textContent = '正在加载共享题库…';
            loadBank().then(build);
          } else build();
        };
      });

      $$('#countChips .chip', el).forEach(b=>{
        b.onclick = ()=>{
          $$('#countChips .chip', el).forEach(x=>x.classList.remove('on'));
          b.classList.add('on');
          count = Number(b.dataset.v);
        };
      });

      const sel = $('#modSel', el);
      if(sel) sel.onchange = build;
      const ps = $('#paperSel', el);
      if(ps) ps.onchange = () => {
        $('#poolInfo', el).textContent = '正在加载这张卷的题…';
        loadPaper(ps.value).then(build);
      };

      const rs = $('#resetProg', el);
      if(rs) rs.onclick = ()=>{ store.clear(); drawSetup(); };

      $('#startQuiz', el).onclick = ()=>{
        let qs = shuffle(pool);
        if(count > 0) qs = qs.slice(0, count);
        if(!qs.length){ alert('这个范围里没有题目。'); return; }
        const h = run(el, qs, {
          title: '练习',
          cardExit: false,
          onAgain: drawSetup,
          onExit: () => { hideTop(); drawSetup(); },
          onFinish: hideTop
        });
        showTop(h);
      };

      build();
      if (!bankLoaded) loadBank().then(() => {
        if (range !== 'paper') drawSetup();
      });
      loadPapers().then(fillPaperSelect);
    }

    const params = new URLSearchParams(location.search);
    const kp = params.get('k');
    if(kp && window.MODULES.some(m=>m.id===kp)) range = 'mod';

    drawSetup();

    if(range === 'mod'){
      const sel2 = $('#modSel', el);
      if(sel2){
        sel2.value = kp;
        sel2.dispatchEvent(new Event('change'));
      }
      if(params.get('auto') === '1') $('#startQuiz', el).click();
    }
  }

  return { mount, initPage, run };
})();

document.addEventListener('DOMContentLoaded', ()=>{
  if(document.body.dataset.page === 'quiz') Quiz.initPage();
});
