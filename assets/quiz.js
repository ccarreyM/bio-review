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
      let d = '';
      if (p.createdAt) {
        const dt = new Date(p.createdAt);
        if (!isNaN(dt.getTime())) d = ` · ${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
      } else if (p.date) {
        d = ` · ${String(p.date).slice(0, 5)}`;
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
    let multi = { code: '', state: null, picks: [], questionIndex: -1, viewPhase: '', clockOffset: 0, pollSeq: 0, polling: false, controller: null, timer: null, poll: null };
    const topBtn = document.getElementById('pageExit');
    const showTop = h => { curQuiz = h; if(topBtn) topBtn.textContent = '退出练习'; };
    const hideTop = () => { curQuiz = null; if(topBtn) topBtn.textContent = '退出'; };
    if(topBtn) topBtn.onclick = () => {
      if(curQuiz) curQuiz.exit();
      else location.href = 'index.html';
    };

    const multiStop = () => {
      if (multi.poll) clearInterval(multi.poll);
      if (multi.timer) clearInterval(multi.timer);
      if (multi.controller) multi.controller.abort();
      multi.poll = multi.timer = null;
      multi.controller = null;
      multi.polling = false;
      multi.pollSeq++;
    };
    const multiApi = async (url, options = {}) => {
      const r = await fetch(url, { credentials:'same-origin', ...options,
        headers: { 'Content-Type':'application/json', ...(options.headers || {}) } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `请求失败（${r.status}）`);
      return d;
    };
    const multiPlayers = s => `<div class="multi-players">${(s.players || []).map(p =>
      `<div class="multi-player"><span>${esc(p.name)}${p.uid === s.hostUid ? ' · 房主' : ''}</span><span class="tiny muted">${p.submitted ? '已提交' : '未提交'}${s.phase === 'finished' ? ` · ${p.score} 分` : ''}</span></div>`).join('')}</div>`;
    const multiScores = s => `<div class="multi-scores">${(s.players || []).slice().sort((a,b) => b.score - a.score).map((p,i) =>
      `<div class="multi-score-row"><span><b>${i + 1}</b>${esc(p.name)}</span><strong>${p.score} 分</strong></div>`).join('')}</div>`;
    const multiStandings = s => `<div class="multi-ranking">${(s.standings || []).map((p,i) =>
      `<div class="multi-rank"><b>${i + 1}</b><span>${esc(p.name)}<small>速度加成 +${p.speedBonus || 0} 分</small></span><strong>${p.score} 分</strong></div>`).join('')}</div>`;
    const multiMistakes = s => {
      const list = Array.isArray(s.myMistakes) ? s.myMistakes : [];
      if (!list.length) return '<div class="empty" style="margin-top:18px">本局没有错题，全部答对了。</div>';
      return `<div class="multi-mistakes"><div class="multi-score-title">本局错题解析（${list.length} 题，已加入错题本）</div>${list.map((m, i) => {
        const q = m.question || {};
        const ans = Array.isArray(q.ans) ? q.ans.join('') : (q.ans || '');
        const optEx = Array.isArray(m.optEx) ? m.optEx : [];
        return `<article class="multi-mistake card"><div class="paper-q-head"><span class="qno">第 ${Number(m.index) + 1} 题</span><span class="tag bad">本题失分</span></div>
          <div class="paper-stem">${esc(q.stem || '')}</div>
          ${(q.opts || []).length ? `<ol class="paper-options" type="A">${q.opts.map(o => `<li>${esc(o)}</li>`).join('')}</ol>` : ''}
          <div class="tiny muted">你的答案：${esc((m.picks || []).join('') || '四项全错')}　→　标准答案：${esc(ans || '四项全错')}</div>
          ${optEx.length ? `<div class="paper-q-body">${optEx.map(t => `<div>${esc(t)}</div>`).join('')}</div>` : (m.ex ? `<div class="paper-q-body">${esc(m.ex)}</div>` : '<div class="paper-q-body muted">暂无解析</div>')}
        </article>`;
      }).join('')}</div>`;
    };

    function drawMultiQuestion(panel, s) {
      const q = s.question;
      if (!q) return;
      multi.picks = [];
      multi.questionIndex = s.index;
      multi.viewPhase = 'question';
      panel.innerHTML = `<div class="multi-head"><div><span class="tag cell">多人竞赛</span><span class="tiny muted">第 ${s.index + 1} / ${s.total} 题</span></div><b id="multiClock">${s.seconds || 30} 秒</b></div>
        <div class="qprog"><i id="multiProg" style="width:${s.index / s.total * 100}%"></i></div>
        <h2 class="qstem">${esc(q.stem)}</h2><div class="qhint">${q.type === 'single' ? '单选题' : '不定项选择；未选表示四项全错'}</div>
        <div id="multiOpts">${(q.opts || []).map((o,i) => `<div class="opt" data-l="${LETTERS[i]}"><span class="lt">${LETTERS[i]}</span><span>${esc(o)}</span></div>`).join('')}</div>
        <div class="multi-wait" id="multiWait">选择答案后提交，所有玩家提交即进入下一题。</div>
        <div class="multi-score-title">实时比分</div><div id="multiScoreboard">${multiScores(s)}</div>
        <div class="qactions"><button class="btn" id="multiSubmit">提交答案</button><span class="tiny muted" id="multiSubmitState"></span></div>
        <div class="multi-side"><span>房间 ${s.code}</span><span id="multiPlayersInline">${(s.players || []).filter(p => p.submitted).length}/${s.players.length} 人已提交</span></div>`;
      $$('.opt', panel).forEach(el => el.onclick = () => {
        if (multi.sentIndex === s.index) return;
        const l = el.dataset.l, at = multi.picks.indexOf(l);
        if (at >= 0) multi.picks.splice(at, 1); else multi.picks.push(l);
        el.classList.toggle('sel');
      });
      $('#multiSubmit', panel).onclick = async () => {
        if (multi.sentIndex === s.index) return;
        multi.sentIndex = s.index;
        $('#multiSubmit', panel).disabled = true;
        $('#multiSubmitState', panel).textContent = '提交中…';
        try {
          multi.state = { ...multi.state, ...await multiApi(`/api/rooms/${multi.code}/answer`, { method:'POST', body:JSON.stringify({ index:s.index, picks:multi.picks }) }) };
          renderMulti(panel);
        }

        catch (e) { multi.sentIndex = -1; $('#multiSubmitState', panel).textContent = e.message; $('#multiSubmit', panel).disabled = false; }
      };
    }

    function drawMultiReveal(panel, s) {
      const q = s.question;
      if (!q) return;
      const picks = (multi.questionIndex === s.index ? multi.picks : []) || [];
      const ans = Array.isArray(q.ans) ? q.ans : [];
      multi.questionIndex = s.index;
      multi.viewPhase = 'reveal';
      panel.innerHTML = `<div class="multi-head"><div><span class="tag plant">答案揭示</span><span class="tiny muted">第 ${s.index + 1} / ${s.total} 题</span></div><b id="multiRevealClock">5 秒</b></div>
        <div class="qprog"><i style="width:${(s.index + 1) / s.total * 100}%"></i></div>
        <h2 class="qstem">${esc(q.stem)}</h2><div class="qhint">正确答案已标出，5 秒后进入下一题</div>
        <div id="multiRevealOpts">${(q.opts || []).map((o,i)=>{ const L=LETTERS[i], right=ans.includes(L), chosen=picks.includes(L); const cls=right&&chosen?'ok':right&&!chosen?'miss':!right&&chosen?'bad':''; const mark=right&&chosen?'正确':right&&!chosen?'漏选':!right&&chosen?'多选':''; return `<div class="opt locked ${cls}" data-l="${L}"><span class="lt">${L}</span><span>${esc(o)}</span><span class="mk">${mark}</span></div>`; }).join('')}</div>
        <div class="multi-reveal-note">标准答案：${ans.length ? ans.join('') : '四项全错'}</div>
        <div class="multi-score-title">本题结束比分</div><div id="multiRevealScoreboard">${multiScores(s)}</div>
        <div class="multi-side"><span>房间 ${s.code}</span><span>${(s.players || []).filter(p => p.submitted).length}/${s.players.length} 人已提交</span></div>`;
    }

    function renderMulti(panel) {
      const s = multi.state;
      if (!s) return;
      if (s.phase === 'lobby') {
        multi.sentIndex = -1;
        if (multi.viewPhase !== 'lobby') {
          panel.innerHTML = `<div class="multi-title"><div class="multi-room-code"><span>房间号</span><b>${s.code}</b><button class="chip" id="multiCopy" type="button">复制</button></div><h3>等待玩家加入</h3><p class="tiny muted">固定 20 题，每题 30 秒；所有玩家提交后立即进入下一题。</p></div><div id="multiPlayerList">${multiPlayers(s)}</div><div class="qactions">${s.isHost ? '<button class="btn" id="multiStart">开始比赛</button>' : '<span class="tiny muted">等待房主开始…</span>'}<button class="btn ghost" id="multiLeave">离开房间</button></div>`;
          multi.viewPhase = 'lobby';
          const start = $('#multiStart', panel);
          if (start) start.onclick = async () => { try { multi.state = await multiApi(`/api/rooms/${multi.code}/start`, { method:'POST', body:'{}' }); renderMulti(panel); } catch(e) { alert(e.message); } };
          $('#multiLeave', panel).onclick = () => { multiStop(); multi.code = ''; multi.state = null; multi.viewPhase = ''; drawSetup(); };
          $('#multiCopy', panel).onclick = async () => {
            try { await navigator.clipboard.writeText(s.code); $('#multiCopy', panel).textContent = '已复制'; }
            catch (e) { $('#multiCopy', panel).textContent = s.code; }
          };
        } else {
          const list = $('#multiPlayerList', panel);
          if (list) list.innerHTML = multiPlayers(s);
        }
        return;
      }
      if (s.phase === 'finished') {
        multiStop();
        multi.viewPhase = 'finished';
        const saved = Number(s.savedErrors || 0);
        panel.innerHTML = `<div class="multi-title"><span class="sec-num">FINAL RESULT</span><h3>比赛结束</h3><p class="tiny muted">速度加成按提交位次计算：每领先一位，基础分增加 5%。${saved ? ` 本局 ${saved} 道错题已加入错题本。` : ''}</p></div>${multiStandings(s)}${multiMistakes(s)}<div class="qactions"><button class="btn ghost" id="multiAgain">返回多人模式</button></div>`;
        $('#multiAgain', panel).onclick = () => { multi.code = ''; multi.state = null; drawSetup(); };
        return;
      }
      if (s.phase === 'reveal') {
        if (multi.viewPhase !== 'reveal') drawMultiReveal(panel, s);
        const remain = Math.max(0, Math.ceil((s.revealUntil - (Date.now() + multi.clockOffset)) / 1000));
        const clock = $('#multiRevealClock', panel); if (clock) clock.textContent = `${remain} 秒`;
        const score = $('#multiRevealScoreboard', panel); if (score) score.innerHTML = multiScores(s);
        return;
      }
      if (multi.questionIndex !== s.index) drawMultiQuestion(panel, s);
      const remain = Math.max(0, Math.ceil((s.deadline - (Date.now() + multi.clockOffset)) / 1000));
      const clock = $('#multiClock', panel); if (clock) { clock.textContent = `${remain} 秒`; clock.classList.toggle('danger', remain <= 5); }
      const inline = $('#multiPlayersInline', panel); if (inline) inline.textContent = `${(s.players || []).filter(p => p.submitted).length}/${s.players.length} 人已提交`;
      const submit = $('#multiSubmit', panel); if (submit) submit.disabled = multi.sentIndex === s.index;
      const score = $('#multiScoreboard', panel); if (score) score.innerHTML = multiScores(s);
    }

    async function pollMulti(panel) {
      if (multi.polling) return;
      multi.polling = true;
      const seq = ++multi.pollSeq;
      const controller = new AbortController();
      multi.controller = controller;
      const timeout = setTimeout(() => controller.abort(), 3500);
      try {
        const state = await multiApi(`/api/rooms/${multi.code}`, { signal: controller.signal });
        clearTimeout(timeout);
        if (seq !== multi.pollSeq) return;
        multi.state = { ...(multi.state || {}), ...state };
        if (Number.isFinite(state.serverNow)) multi.clockOffset = state.serverNow - Date.now();
        renderMulti(panel);
      }
      catch (e) {
        clearTimeout(timeout);
        if (seq !== multi.pollSeq) return;
        if (/不存在|已结束|不在这个房间/.test(e.message || '')) {
          multiStop();
          multi.code = ''; multi.state = null; multi.viewPhase = '';
          drawSetup();
          const box = document.getElementById('multiHint');
          if (box) box.textContent = '房间已关闭（房主离开了）。';
          return;
        }
        // 网络抖动只丢弃本次轮询，保留当前题目和按钮，下一轮继续重试。
        const hint = $('#multiNetworkHint', panel);
        if (hint) hint.textContent = '同步重试中…';
      }
      finally {
        if (multi.controller === controller) multi.controller = null;
        multi.polling = false;
      }
    }

    window.addEventListener('pagehide', () => {
      if (!multi.code) return;
      try {
        fetch(`/api/rooms/${multi.code}/leave`, {
          method: 'POST', keepalive: true, credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' }, body: '{}'
        });
      } catch (e) {}
    });

    function openMulti(code, panel, initialState) {
      multiStop(); multi.code = code; multi.state = initialState || null; multi.questionIndex = -1; multi.sentIndex = -1; multi.viewPhase = ''; multi.pollSeq = 0; multi.clockOffset = 0;
      if (multi.state) { if (Number.isFinite(multi.state.serverNow)) multi.clockOffset = multi.state.serverNow - Date.now(); renderMulti(panel); }
      pollMulti(panel); multi.poll = setInterval(() => pollMulti(panel), 600);
      multi.timer = setInterval(() => { if (multi.state) renderMulti(panel); }, 250);
    }

    function drawSetup(){
      // 正在房间里时不要重建设置页，否则会把房间面板顶掉
      if (multi.code && multi.state && multi.state.phase !== 'finished') return;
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
          <select id="modSel" class="search" aria-label="选择模块" style="width:100%;max-width:340px">${modOptions}</select>
        </div>

        <div id="paperPick" style="margin-bottom:18px;display:${range==='paper'?'block':'none'}">
          <select id="paperSel" class="search" aria-label="选择卷子" style="width:100%;max-width:420px">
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

      const multiBox = document.createElement('div');
      multiBox.className = 'card multi-box';
      multiBox.innerHTML = `<div class="sec-num">多人模式</div><h2 class="multi-box-title">和其他人一起刷题</h2>
        <p class="tiny muted">创建或加入房间，固定进行 20 题；每题限时 30 秒，所有玩家提交后立即切换。</p>
        <div class="multi-create-row"><button class="btn" id="multiCreate">创建房间</button><span class="multi-or">或</span><input class="search" id="multiCode" maxlength="6" aria-label="房间码" placeholder="输入 6 位房间码"><button class="btn ghost" id="multiJoin">加入房间</button></div>
        <div class="tiny muted" id="multiHint" style="margin-top:10px">速度额外得分：每领先一位，基础题分增加 5%。</div>`;
      el.appendChild(multiBox);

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

      $('#multiCreate', multiBox).onclick = async () => {
        const btn = $('#multiCreate', multiBox), hint = $('#multiHint', multiBox);
        btn.disabled = true; hint.textContent = '正在创建房间…';
        try {
          const subject = range === 'cell' || range === 'plant' ? range : '';
          const kp = range === 'mod' && $('#modSel', el) ? $('#modSel', el).value : '';
          const s = await multiApi('/api/rooms', { method:'POST', body:JSON.stringify({ subject, kp }) });
          const panel = document.createElement('div'); panel.className = 'card multi-box'; el.innerHTML = ''; el.appendChild(panel); openMulti(s.code, panel, s);
        } catch (e) { hint.textContent = e.message; btn.disabled = false; }
      };
      $('#multiJoin', multiBox).onclick = async () => {
        const code = ($('#multiCode', multiBox).value || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{6}$/.test(code)) { $('#multiHint', multiBox).textContent = '请输入 6 位房间码。'; return; }
        const btn = $('#multiJoin', multiBox); btn.disabled = true; $('#multiHint', multiBox).textContent = '正在加入房间…';
        try {
          const s = await multiApi(`/api/rooms/${code}/join`, { method:'POST', body:'{}' });
          const panel = document.createElement('div'); panel.className = 'card multi-box'; el.innerHTML = ''; el.appendChild(panel); openMulti(s.code, panel, s);
        } catch (e) { $('#multiHint', multiBox).textContent = e.message; btn.disabled = false; }
      };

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
