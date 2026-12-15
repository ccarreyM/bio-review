#!/usr/bin/env node
/* ===========================================================
   生物竞赛 · 错题复盘站 · 后端
   零依赖 Node（18+）：静态托管 + 账号 + 错题 + AI 生成 + 共享题库
   =========================================================== */
'use strict';

const http = require('http');
const https = require('https');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { execFile } = require('child_process');

const ROOT = __dirname;
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const AR_KEY = process.env.AR_KEY || (() => {
  try { return fs.readFileSync(path.join(DATA_DIR, 'ar.key'), 'utf8').trim(); } catch (e) { return ''; }
})();
const AR_URL = process.env.AR_URL || 'https://developer.amd.com.cn/radeon/api/v1';
const AR_UA  = 'claude-cli/2.0.1 (external, cli)';
const AR_MODEL = process.env.AR_MODEL || 'DeepSeek-V4-Flash';
// 笔记出题是全站 AI 的标准配置；其他 AI 功能只改变提示词或输入内容，
// 不再通过独立的模型环境变量分流，避免页面之间的 API / 模型配置漂移。
const AI_MODEL = AR_MODEL;

/* ---------------- 存储 ---------------- */
let db = { users: [], papers: [], errors: [], bank: [], notePool: [], kps: [], attempts: [], migrated: false, seq: { u: 0, e: 0, b: 0, k: 0, p: 0, a: 0 } };
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
} catch (e) { console.error('load db:', e.message); }

/* 数据量很小（几十 KB），同步写盘，避免进程被强杀时丢数据 */
function save() {
  const tmp = DB_FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(db));
    // 保留上一版，误删时可回滚
    try { if (fs.existsSync(DB_FILE)) fs.copyFileSync(DB_FILE, DB_FILE + '.bak'); } catch (e) {}
    fs.renameSync(tmp, DB_FILE);
  } catch (e) { console.error('save db:', e.message); }
}

/* 每日快照，保留最近 7 份 */
function snapshot() {
  try {
    if (!fs.existsSync(DB_FILE)) return;
    const dir = path.join(DATA_DIR, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'db-' + new Date().toISOString().slice(0, 10) + '.json');
    if (!fs.existsSync(file)) fs.copyFileSync(DB_FILE, file);
    const files = fs.readdirSync(dir).filter(f => /^db-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    while (files.length > 7) { try { fs.unlinkSync(path.join(dir, files.shift())); } catch (e) {} }
  } catch (e) {}
}

/* ---------------- 迁移：内置数据归到 Yu1 ---------------- */
const SEED_USER = process.env.SEED_USER || 'Yu1';
const SEED_PASS = process.env.SEED_PASS || 'yu1bio2026';

function migrateSeed() {
  if (db.migrated) return;
  let seed;
  try { seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seed.json'), 'utf8')); }
  catch (e) { db.migrated = true; save(); return; }

  let u = db.users.find(x => x.username.toLowerCase() === SEED_USER.toLowerCase());
  if (!u) u = makeUser(SEED_USER, SEED_PASS);

  const idByCode = {};
  (seed.papers || []).forEach(p => {
    // 种子卷是历史数据，不写 createdAt，避免被当成“今天导入”
    const rec = Object.assign({}, p, { id: ++db.seq.p, uid: u.id, seeded: true });
    db.papers.push(rec);
    idByCode[p.srcId || p.code] = rec.id;
  });
  (seed.errors || []).forEach(e => {
    db.errors.push({
      id: ++db.seq.e, uid: u.id,
      paper: idByCode[e.srcId] || idByCode[e.paperCode] || null,
      qno: e.qno, subject: e.subject || 'plant', kp: e.kp || 'method',
      stem: '', yourAns: e.yourAns || '', stdAns: e.stdAns || '',
      type: e.type || '', note: e.note || '', createdAt: Date.now()
    });
  });
  db.migrated = true;
  save();
  console.log('migrated seed ->', u.username, '| papers', (seed.papers||[]).length, '| errors', (seed.errors||[]).length);
}

/* 兼容旧版 db.json：缺字段就补，序号按现有数据重算 */
function normalizeDb() {
  ['users', 'papers', 'errors', 'bank', 'notePool', 'kps', 'attempts'].forEach(k => {
    if (!Array.isArray(db[k])) db[k] = [];
  });
  if (!db.sessions || typeof db.sessions !== 'object' || Array.isArray(db.sessions)) db.sessions = {};
  if (!db.seq || typeof db.seq !== 'object') db.seq = {};
  const map = { u: 'users', p: 'papers', e: 'errors', b: 'bank', a: 'attempts' };
  Object.keys(map).forEach(k => {
    const max = db[map[k]].reduce((m, x) => Math.max(m, Number(x && x.id) || 0), 0);
    if (!Number.isFinite(db.seq[k]) || db.seq[k] < max) db.seq[k] = max;
  });
  if (!Number.isFinite(db.seq.k)) db.seq.k = 0;
  db.kps.forEach(k => {
    const m = /^c(\d+)$/.exec(k.id || '');
    if (m) db.seq.k = Math.max(db.seq.k, Number(m[1]));
  });
}
normalizeDb();

/* ---------------- 直接生成 PDF ---------------- */
const PDF_TOKEN = crypto.randomBytes(10).toString('hex');
let pdfBusy = false;

function findChrome() {
  const cands = [
    process.env.CHROME_BIN,
    '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/snap/bin/chromium',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'
  ].filter(Boolean);
  for (const c of cands) {
    try { if (fs.existsSync(c)) return c; } catch (e) {}
  }
  return null;
}
const CHROME_BIN = findChrome();

/* ---------------- 静态资源版本 ---------------- */
const ASSET_FILES = ['app.js', 'style.css', 'auth.js', 'quiz.js', 'theme.js',
  'data/modules.js', 'data/questions-4.js'];
function assetVersion() {
  let max = 0;
  ASSET_FILES.forEach(f => {
    try { max = Math.max(max, fs.statSync(path.join(ROOT, 'assets', f)).mtimeMs); } catch (e) {}
  });
  return (Math.floor(max) || 1).toString(36);
}
const ASSET_VER = assetVersion();

/* ---------------- 合并题库（内置 182 + 共享） ---------------- */
function loadClientData() {
  const ctx = { window: {} };
  vm.createContext(ctx);
  ['assets/data/modules.js', 'assets/data/questions-4.js'].forEach(f => {
    try { vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx); } catch (e) {
      console.error('load client data:', f, e.message);
    }
  });
  return { modules: ctx.window.MODULES || [], questions: ctx.window.QUESTIONS || [] };
}
const CLIENT_DATA = loadClientData();
const MODULE_SUB = {};
CLIENT_DATA.modules.forEach(m => { MODULE_SUB[m.id] = m.sub; });

/* ---------------- 飞书笔记（按章切分后随代码部署） ---------------- */
const NOTES_FILE = path.join(ROOT, 'notes', 'notes.json');
let NOTES = { books: [] };
try {
  NOTES = JSON.parse(fs.readFileSync(NOTES_FILE, 'utf8'));
  console.log('notes loaded:', NOTES.books.length, 'books,',
    NOTES.books.reduce((n, b) => n + b.chapters.length, 0), 'chapters');
} catch (e) {
  console.log('notes not found:', e.message);
}

const NOTE_SUBJECT = { cell: 'cell', plant: 'plant', general: 'both', notes: 'both' };

/* 把章节正文按段落拼成若干段，尽量让每段不超过 limit 字 */
function noteChunks(text, limit) {
  const paras = String(text || '').split(/\n{2,}/).map(x => x.trim()).filter(Boolean);
  const out = [];
  let cur = '';
  for (const p of paras) {
    if (cur && (cur.length + p.length) > limit) { out.push(cur); cur = ''; }
    cur += (cur ? '\n\n' : '') + p;
  }
  if (cur) out.push(cur);
  return out.length ? out : [''];
}

/* ---------------- 多人刷题房间（短期内存状态） ---------------- */
const rooms = new Map();
const ROOM_QUESTION_COUNT = 20;
const ROOM_SECONDS = 30;
const ROOM_REVEAL_SECONDS = 5;
const ROOM_MAX_PLAYERS = 12;

function roomShuffle(a) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function roomQuestions(subject, kp) {
  const list = CLIENT_DATA.questions.map(q => ({
    id: q.id, k: q.k, type: q.type || 'multi', stem: q.stem,
    opts: q.opts, ans: q.ans, ex: q.ex || '', optEx: q.optEx || [],
    subject: MODULE_SUB[q.k] || ''
  }));
  db.bank.forEach(q => list.push({
    id: 'b' + q.id, k: q.kp, type: 'multi', stem: q.stem,
    opts: q.opts, ans: q.ans, ex: q.ex || '', optEx: q.optEx || [],
    subject: q.subject || ''
  }));
  const filtered = list.filter(q =>
    (!subject || subject === 'all' || q.subject === subject) &&
    (!kp || kp === 'all' || q.k === kp)
  );
  return roomShuffle(filtered).slice(0, ROOM_QUESTION_COUNT);
}

function roomCode() {
  let code;
  do { code = Math.random().toString(36).slice(2, 8).toUpperCase(); }
  while (rooms.has(code));
  return code;
}

function publicRoomQuestion(q, reveal = false) {
  if (!q) return null;
  return { id: q.id, k: q.k, type: q.type, stem: q.stem, opts: q.opts, subject: q.subject,
    ...(reveal ? { ans: q.ans } : {}) };
}

function roomBaseScore(q, picks) {
  const chosen = Array.isArray(picks) ? picks : [];
  const ans = Array.isArray(q.ans) ? q.ans : [];
  const miss = ans.filter(x => !chosen.includes(x)).length;
  const extra = chosen.filter(x => !ans.includes(x)).length;
  const n = miss + extra;
  return q.type === 'single'
    ? (n === 0 ? 2 : 0)
    : (n === 0 ? 2 : n === 1 ? 1 : n === 2 ? 0.2 : 0);
}

function roomAdvance(room, now = Date.now()) {
  if (room.phase === 'finished') return;
  if (room.phase === 'reveal') {
    if (now < room.revealUntil) return;
    if (room.index >= room.questions.length - 1) {
      room.phase = 'finished';
      room.finishedAt = now;
      finalizeRoom(room);
    } else {
      room.phase = 'question';
      room.index++;
      room.submissions = {};
      room.questionStartedAt = now;
      room.deadline = now + ROOM_SECONDS * 1000;
    }
    return;
  }
  if (room.phase !== 'question') return;
  const players = Object.values(room.players);
  const allSubmitted = players.length > 0 && players.every(p => room.submissions[p.uid]);
  if (!allSubmitted && now < room.deadline) return;

  // 到时仍未提交的玩家按空答案处理，既参与本轮结算，也会在结束时进入错题本。
  players.forEach(player => {
    if (room.submissions[player.uid]) return;
    room.submissions[player.uid] = { uid: player.uid, base: 0, picks: [], at: now };
    player.history ||= [];
    player.history.push({ index: room.index, base: 0, picks: [] });
  });
  const submitted = Object.values(room.submissions).sort((a, b) => a.at - b.at);
  const count = players.length;
  const byUid = {};
  submitted.forEach((s, i) => {
    const base = Number.isFinite(s.base) ? s.base : roomBaseScore(room.questions[room.index], s.picks);
    const rank = i + 1;
    const speedRate = Math.max(0, count - rank) * 0.05;
    const score = Math.round(base * (1 + speedRate) * 100) / 100;
    byUid[s.uid] = { base, rank, speedRate, score, at: s.at };
    room.players[s.uid].score += score;
    room.players[s.uid].speedBonus = (room.players[s.uid].speedBonus || 0) + (score - base);
    room.players[s.uid].correct += base === 2 ? 1 : 0;
  });
  room.lastRound = {
    question: room.index + 1,
    results: players.map(p => ({ uid: p.uid, name: p.name, ...(byUid[p.uid] || { base: 0, rank: null, speedRate: 0, score: 0 }) }))
  };
  room.phase = 'reveal';
  room.revealUntil = now + ROOM_REVEAL_SECONDS * 1000;
}

// 多人房间结束时，把每位玩家本局答错的题保存到自己的错题本。
// 房间本身仍是短期内存状态，但错题和题目内容会持久化到 db/data 文件。
function finalizeRoom(room) {
  if (room.finalized) return;
  room.finalized = true;
  const date = new Date(room.finishedAt || Date.now());
  const stamp = `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
  let changed = false;
  Object.values(room.players).forEach(player => {
    const history = Array.isArray(player.history) ? player.history : [];
    const wrong = history.filter(h => Number(h.base) < 2 && room.questions[h.index]);
    if (!wrong.length) { player.savedErrors = 0; return; }
    const paper = {
      id: ++db.seq.p, uid: player.uid,
      code: `联机 ${room.code} ${player.uid}`,
      name: `${stamp} 多人联机 ${room.code}`,
      subject: room.subject || 'mix', source: 'multiplayer',
      items: room.questions.length, full: room.questions.length - wrong.length,
      wrong: wrong.length, score: player.score || 0,
      max: room.questions.length * 2, pct: room.questions.length ? Math.round((player.score || 0) / (room.questions.length * 2) * 1000) / 10 : 0,
      est: true, scope: '多人联机', note: '', createdAt: room.finishedAt || Date.now()
    };
    db.papers.push(paper);
    wrong.forEach(h => {
      const q = room.questions[h.index];
      const error = {
        id: ++db.seq.e, uid: player.uid, paper: paper.id,
        subject: q.subject || room.subject || 'mix', kp: q.k || 'method',
        qno: String(h.index + 1), stem: String(q.stem || '').slice(0, 1200),
        opts: Array.isArray(q.opts) ? q.opts.slice(0, 7).map(x => String(x).slice(0, 500)) : [],
        yourAns: (Array.isArray(h.picks) ? h.picks : []).join(''),
        stdAns: (Array.isArray(q.ans) ? q.ans : []).join(''),
        note: String(q.ex || '').slice(0, 800), source: 'multiplayer',
        createdAt: room.finishedAt || Date.now()
      };
      db.errors.push(error);
      syncErrorSolution(paper, error);
    });
    player.savedErrors = wrong.length;
    changed = true;
  });
  if (changed) save();
}

function roomState(room, uid, includeQuestions = false) {
  roomAdvance(room);
  const isQuestion = room.phase === 'question' || room.phase === 'reveal';
  const current = isQuestion ? room.questions[room.index] : null;
  const mineHistory = room.players[uid] && Array.isArray(room.players[uid].history) ? room.players[uid].history : [];
  const myMistakes = room.phase === 'finished' ? mineHistory
    .filter(h => Number(h.base) < 2 && room.questions[h.index])
    .map(h => {
      const q = room.questions[h.index];
      return { index: h.index, picks: h.picks || [], base: h.base,
        question: publicRoomQuestion(q, true), ex: q.ex || '', optEx: q.optEx || [] };
    }) : [];
  const mePlayer = room.players[uid];
  const players = Object.values(room.players).map(p => ({
    uid: p.uid, name: p.name, score: Math.round(p.score * 100) / 100,
    speedBonus: Math.round((p.speedBonus || 0) * 100) / 100,
    correct: p.correct, submitted: !!room.submissions[p.uid]
  }));
  return {
    code: room.code, phase: room.phase, hostUid: room.hostUid,
    seconds: ROOM_SECONDS, revealSeconds: ROOM_REVEAL_SECONDS,
    isHost: room.hostUid === uid, total: room.questions.length,
    serverNow: Date.now(),
    index: room.index, question: publicRoomQuestion(current, true),
    ...(includeQuestions ? { questions: room.questions.map(q => publicRoomQuestion(q, true)) } : {}),
    startedAt: room.questionStartedAt || 0, deadline: room.deadline || 0,
    revealUntil: room.revealUntil || 0, reveal: room.phase === 'reveal',
    players, lastRound: room.lastRound || null,
    mine: room.submissions[uid]
      ? { submitted: true, picks: room.submissions[uid].picks || [], base: room.submissions[uid].base }
      : { submitted: false, picks: [] },
    me: (() => { const p = room.players[uid]; return p ? { score: Math.round(p.score * 100) / 100, speedBonus: Math.round((p.speedBonus || 0) * 100) / 100 } : { score: 0, speedBonus: 0 }; })(),
    standings: room.phase === 'finished'
      ? players.slice().sort((a, b) => b.score - a.score) : [],
    ...(room.phase === 'finished' ? { myMistakes, savedErrors: mePlayer ? (mePlayer.savedErrors || 0) : 0 } : {})
  };
}

// 由服务端时钟推进超时和 5 秒答案揭示，不要求任何玩家恰好在截止时发起请求。
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) roomAdvance(room, now);
}, 250);

/* ---------------- 自动更新 ---------------- */
const REPO = process.env.UPDATE_REPO || 'ccarreyM/bio-review';
const BRANCH = process.env.UPDATE_BRANCH || 'app';
const VERSION_FILE = path.join(DATA_DIR, 'version.json');
const AUTO_UPDATE = process.env.AUTO_UPDATE
  ? process.env.AUTO_UPDATE !== '0'
  : path.resolve(ROOT) === '/opt/bio-review';   // 只在正式部署目录启用

let ver = { sha: '', at: 0, checkedAt: 0, latest: '' };
try { if (fs.existsSync(VERSION_FILE)) Object.assign(ver, JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'))); } catch (e) {}

function saveVer() {
  try { fs.writeFileSync(VERSION_FILE, JSON.stringify(ver)); } catch (e) {}
}

function httpsGet(url, dest, redirects) {
  redirects = redirects || 0;
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'bio-review-updater' } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 6) {
        res.resume();
        return httpsGet(new URL(res.headers.location, url).href, dest, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (dest) { try { fs.writeFileSync(dest, buf); } catch (e) { return reject(e); } }
        resolve(buf);
      });
    });
    req.on('error', reject);
    req.setTimeout(45000, () => req.destroy(new Error('timeout')));
  });
}

async function latestSha() {
  // 优先用 Atom 源：不消耗 API 额度，也不会被限流
  let atomSha = '';
  try {
    const buf = await httpsGet(`https://github.com/${REPO}/commits/${BRANCH}.atom`);
    const m = buf.toString('utf8').match(/Grit::Commit\/([0-9a-f]{40})/);
    if (m) atomSha = m[1];
  } catch (e) { /* 继续尝试 API */ }

  // Atom 走 CDN，推送后可能几十分钟还是旧的。
  // 拿到的版本和本地一致时，用 API 复核一次（未登录每小时 60 次，5 分钟一查足够）
  if (atomSha && atomSha !== ver.sha) return atomSha;
  try {
    const buf = await httpsGet(`https://api.github.com/repos/${REPO}/commits/${BRANCH}`);
    const d = JSON.parse(buf.toString('utf8'));
    if (d && d.sha) return d.sha;
  } catch (e) { /* 用 Atom 结果兜底 */ }
  if (atomSha) return atomSha;
  throw new Error('无法获取最新版本');
}

function copyTree(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    fs.readdirSync(src).forEach(f => {
      if (f === '.git') return;
      copyTree(path.join(src, f), path.join(dest, f));
    });
  } else {
    fs.copyFileSync(src, dest);
  }
}

async function applyUpdate(sha) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bioupd-'));
  const tgz = path.join(tmp, 'a.tgz');
  const dir = path.join(tmp, 'src');
  fs.mkdirSync(dir, { recursive: true });

  console.log('[update] downloading', sha);
  await httpsGet(`https://codeload.github.com/${REPO}/tar.gz/${sha}`, tgz);
  await sh('tar', ['-xzf', 'a.tgz', '-C', 'src', '--strip-components=1'], 120000, tmp);

  if (!fs.existsSync(path.join(dir, 'server.js')) || !fs.existsSync(path.join(dir, 'index.html'))) {
    throw new Error('下载内容不完整，已中止');
  }

  // 只覆盖代码与静态资源，data/ 与密钥保持不动
  const skip = new Set(['data', '.git', 'node_modules']);
  fs.readdirSync(dir).forEach(f => {
    if (skip.has(f)) return;
    copyTree(path.join(dir, f), path.join(ROOT, f));
  });

  ver = { sha, at: Date.now(), checkedAt: Date.now(), latest: sha };
  saveVer();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  console.log('[update] applied', sha);
}

let updating = false;
// 正在跑的模型请求数。自动更新要等它们结束再重启，否则题目生成到一半被掐断
let activeLongJobs = 0;
async function checkUpdate(manual) {
  if (updating) return { ok: false, busy: true };
  if (!AUTO_UPDATE && !manual) return { ok: false, disabled: true };
  updating = true;
  try {
    const sha = await latestSha();
    ver.checkedAt = Date.now();
    ver.latest = sha;

    if (!ver.sha) {           // 首次：记录当前版本，不重复下载
      ver.sha = sha; saveVer();
      console.log('[update] baseline', sha);
      return { ok: true, updated: false, sha };
    }
    if (sha === ver.sha) { saveVer(); return { ok: true, updated: false, sha }; }

    await applyUpdate(sha);
    // 等正在跑的模型调用收尾（最多 10 分钟），避免生成到一半被重启掐断
    const waitUntil = Date.now() + 10 * 60 * 1000;
    while (activeLongJobs > 0 && Date.now() < waitUntil) {
      await new Promise(r => setTimeout(r, 2000));
    }
    console.log('[update] ready to restart, pending jobs =', activeLongJobs);
    setTimeout(() => process.exit(0), 300);
    return { ok: true, updated: true, sha };
  } catch (e) {
    console.error('[update] check failed:', e.message);
    saveVer();
    return { ok: false, error: e.message };
  } finally {
    updating = false;
  }
}

/* ---------------- 会话（持久化到 db.json） ---------------- */
const SESSION_TTL = 1000 * 60 * 60 * 24 * 30;

function setSession(sid, uid) {
  db.sessions[sid] = { uid, exp: Date.now() + SESSION_TTL };
  save();
}
function delSession(sid) {
  if (db.sessions[sid]) { delete db.sessions[sid]; save(); }
}

function newSid() { return crypto.randomBytes(24).toString('hex'); }
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function currentUser(req) {
  const sid = parseCookies(req).sid;
  if (!sid) return null;
  const s = db.sessions[sid];
  if (!s || s.exp < Date.now()) { delSession(sid); return null; }
  return db.users.find(u => u.id === s.uid) || null;
}

/* ---------------- 密码 ---------------- */
function hashPwd(pwd, salt) {
  return crypto.scryptSync(pwd, salt, 64).toString('hex');
}
function makeUser(username, pwd) {
  const salt = crypto.randomBytes(16).toString('hex');
  const u = { id: ++db.seq.u, username, salt, hash: hashPwd(pwd, salt), createdAt: Date.now() };
  db.users.push(u); save();
  return u;
}

/* ---------------- 工具 ---------------- */
function json(res, code, obj, extraHeaders) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  }, extraHeaders || {}));
  res.end(body);
}
function readBody(req, limit = 200 * 1024) {
  return new Promise((resolve, reject) => {
    let n = 0, chunks = [];
    req.on('data', c => {
      n += c.length;
      if (n > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}


/* ---------------- OCR（图片/PDF → 文本） ---------------- */
function sh(bin, args, timeout, cwd) {
  return new Promise((resolve, reject) => {
    const opt = { timeout: timeout || 90000, maxBuffer: 32 * 1024 * 1024 };
    if (cwd) opt.cwd = cwd;
    execFile(bin, args, opt, (err, stdout, stderr) => {
      if (err) {
        if (err.code === 'ENOENT') return reject(new Error('服务器未安装 ' + bin));
        return reject(new Error((stderr || err.message || '').toString().slice(0, 200)));
      }
      resolve(stdout || '');
    });
  });
}

async function ocrOne(src) {
  const m = src.match(/^data:([^;]+);base64,([\s\S]*)$/);
  if (!m) return '';
  const mime = m[1];
  const buf = Buffer.from(m[2], 'base64');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bioocr-'));

  try {
    if (mime === 'application/pdf') {
      const pdf = path.join(dir, 'in.pdf');
      fs.writeFileSync(pdf, buf);
      let txt = '';
      try { txt = await sh('pdftotext', ['-layout', pdf, '-']); } catch (e) { txt = ''; }
      // 文本层太少 → 按扫描件处理，转图后 OCR（最多 6 页）
      if (txt.replace(/\s/g, '').length < 50) {
        try { await sh('pdftoppm', ['-r', '200', '-png', '-l', '6', pdf, path.join(dir, 'p')]); } catch (e) {}
        const pngs = fs.readdirSync(dir).filter(f => /^p.*\.png$/.test(f)).sort();
        const parts = [];
        for (const f of pngs) {
          try { parts.push(await sh('tesseract', [path.join(dir, f), 'stdout', '-l', 'chi_sim+eng', '--psm', '3'], 120000)); } catch (e) {}
        }
        txt = parts.join('\n');
      }
      return txt;
    }
    const ext = mime.indexOf('png') >= 0 ? 'png' : 'jpg';
    const img = path.join(dir, 'in.' + ext);
    fs.writeFileSync(img, buf);
    return await sh('tesseract', [img, 'stdout', '-l', 'chi_sim+eng', '--psm', '6']);
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  }
}

async function ocrAll(files) {
  if (process.env.MOCK_OCR === '1') {
    return { text: '2026-2027 学年细胞生物学练习卷 04\n题号 1 2 3 4 5\n答案 ABDF ACE ACEG C CDE\n1. 非洲爪蟾胚胎的中囊胚转换……\nA．…… B．…… C．…… D．…… E．……', ok: true, err: '' };
  }
  const parts = [];
  let okCount = 0, lastErr = '';
  for (let i = 0; i < files.length; i++) {
    try {
      const t = await ocrOne(files[i]);
      if (t.replace(/\s/g, '').length >= 10) { parts.push(t); okCount++; }
      else lastErr = lastErr || '第 ' + (i + 1) + ' 个文件几乎没识别出文字';
    } catch (e) { lastErr = e.message; }
  }
  return { text: parts.join('\n\n').slice(0, 20000), ok: okCount > 0, err: lastErr };
}

/* ---------------- 调用模型 ---------------- */
function callModel(input, opts) {
  opts = opts || {};
  if (process.env.MOCK_AI === '1') {
    // 笔记出题：按请求数量造题，便于本地跑通链路
    // 整卷解析：按 prompt 里出现的题号造模拟解析
    {
      const ps = typeof input === 'string' ? input : JSON.stringify(input);
      if (ps.includes('请为下面整份卷子的每一道题生成解析')) {
        const qnos = [...ps.matchAll(/"qno"\s*:\s*"(\d+)"/g)].map(m => m[1]);
        if (qnos.length) {
          return Promise.resolve(JSON.stringify({
            solutions: qnos.map(no => ({
              qno: no, text: '（模拟）第 ' + no + ' 题的总解析，说明判断标准。',
              optEx: ['A．正确。模拟解析。', 'B．错误。模拟解析。', 'C．正确。模拟解析。', 'D．错误。模拟解析。']
            }))
          }));
        }
      }
    }
    if (opts && opts.mockCount) {
      const n = Math.min(opts.mockCount, 30);
      const tag = opts.mockTag || '笔记章节';
      const qs = Array.from({ length: n }, (_, i) => ({
        stem: `（模拟·${tag}）第 ${i + 1} 题：关于本节内容的判断，下列说法正确的是`,
        opts: [`${tag} 相关表述甲`, '相关表述乙', '相关表述丙', '相关表述丁'],
        ans: i % 3 === 0 ? ['A'] : (i % 3 === 1 ? ['B', 'C'] : []),
        ex: `（模拟）本题考的是「${tag}」中的关键判据。`,
        optEx: [
          'A．正确。符合笔记中的描述。',
          'B．正确。与笔记一致。',
          'C．错误。把条件当成了结论。',
          'D．错误。方向说反了。'
        ],
        kp: 'method', kp_new: '', kp_subject: 'both'
      }));
      return Promise.resolve(JSON.stringify({ questions: qs }));
    }
    return Promise.resolve(JSON.stringify({
      total: 20, correct: 17,
      errors: [
        { no: '3', stem: '（模拟）夹竹桃叶片气孔分布的特点', yourAns: 'ABD', stdAns: 'ACD', kp: 'leaf', kp_new: '', analysis: '把气孔窝当成了气孔下陷' },
        { no: '9', stem: '（模拟）MBT 发生时间的调控机制', yourAns: 'ABCD', stdAns: 'ABD', kp: '', kp_new: '胚胎发育', kp_subject: 'cell', analysis: '多选了与结扎实验无关的一项' },
        { no: '12', stem: '（模拟）对照实验的设计原则', yourAns: 'AC', stdAns: 'ACD', kp: '', kp_new: '实验设计', kp_subject: 'both', analysis: '漏选了设置重复这一项' }
      ],
      analysis: '（模拟）漏选一项，最后一项没判完',
      summary: '（模拟）这段是知识点总结，用于验证前端渲染。',
      optEx: [
        'A．正确。中期染色体排列在赤道板上，是中期最典型的特征。',
        'B．错误。姐妹染色单体分离发生在后期，不是中期。',
        'C．错误。核膜重建与胞质分裂发生在末期，中期核膜已解体。',
        'D．错误。同源染色体联会形成四分体是减数第一次分裂前期特有的，有丝分裂不发生。'
      ],
      points: ['（模拟）判据一', '（模拟）判据二'],
      questions: [{
        stem: '（模拟）关于筛管与筛胞的结构与功能，下列说法正确的是',
        opts: ['筛管分子成熟后保留细胞核', '筛胞两端有筛板', '筛管分子有伴胞', '筛胞的联络索较粗'],
        ans: ['B', 'C'],
        ex: '（模拟）筛管分子成熟后无核，靠伴胞维持代谢；筛胞无伴胞，筛域较均匀。',
        optEx: [
          'A 错误：筛管分子成熟过程中细胞核解体，靠伴胞提供代谢支持。',
          'B 正确：筛胞是裸子植物的输导细胞，端壁形成筛板，但筛域分布更均匀。',
          'C 正确：筛管分子与伴胞由同一母细胞分裂而来，二者功能上是一个整体。',
          'D 错误：筛胞的联络索比筛管分子细，输导效率也较低。'
        ]
      }]
    }));
  }
  return new Promise((resolve, reject) => {
    const u = new URL(AR_URL);
    const isResponses = /\/responses\/?$/.test(u.pathname);
    const messages = Array.isArray(input) ? input : [{ role: 'user', content: String(input) }];
    const payload = JSON.stringify(isResponses
      ? {
          model: opts.model || AI_MODEL, input: input,
          max_output_tokens: opts.maxTokens || 9000,
          reasoning: { effort: 'low' }
        }
      : {
          model: opts.model || AI_MODEL, messages,
          max_tokens: opts.maxTokens || 9000, temperature: 0.2
        });
    const endpoint = isResponses
      ? u.pathname
      : u.pathname.replace(/\/$/, '') + '/chat/completions';
    const req = https.request({
      hostname: u.hostname, path: endpoint, method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + AR_KEY,
        'Content-Type': 'application/json',
        'User-Agent': AR_UA,
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 180000
    }, r => {
      let s = '';
      r.on('data', d => s += d);
      r.on('end', () => {
        try {
          const d = JSON.parse(s);
          if (r.statusCode >= 400) {
            const detail = d.error && (d.error.message || d.error.code)
              ? (d.error.message || d.error.code)
              : s.slice(0, 300);
            return reject(new Error(`模型接口 HTTP ${r.statusCode}：${detail}`));
          }
          let txt = '';
          if (isResponses) {
            for (const it of (d.output || [])) {
              if (it.type === 'message') for (const c of (it.content || [])) {
                if (c.type === 'output_text') txt += c.text;
              }
            }
          } else {
            const msg = d.choices && d.choices[0] && d.choices[0].message;
            let c = msg ? msg.content : '';
            if (Array.isArray(c)) txt = c.map(x => (typeof x === 'string' ? x : (x.text || ''))).join('');
            else txt = String(c || '');
            // 部分推理模型把正文放在 reasoning_content 之外的字段里
            if (!txt && msg && msg.reasoning_content) txt = String(msg.reasoning_content);
          }
          if (!txt) return reject(new Error('模型无正文返回: ' + s.slice(0, 200)));
          resolve(txt);
        } catch (e) { reject(new Error('模型响应解析失败')); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('模型超时')); });
    req.on('error', reject);
    req.write(payload); req.end();
  });
}

async function callWithRetry(input, opts) {
  activeLongJobs++;
  try { return await callWithRetryInner(input, opts); }
  finally { activeLongJobs--; }
}
async function callWithRetryInner(input, opts) {
  let last;
  for (let i = 0; i < 2; i++) {
    try { return await callModel(input, opts); }
    catch (e) {
      last = e;
      const msg = String(e.message || '');
      // 鉴权/额度/无渠道这类错误重试也没用
      if (/401|403|unauthorized|invalid.*key|额度|渠道/i.test(msg)) break;
      if (i === 0) await new Promise(r => setTimeout(r, 1200));
    }
  }
  throw last;
}

function parseJsonLoose(txt) {
  let t = txt.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < 0) throw new Error('无 JSON');
  return JSON.parse(t.slice(a, b + 1));
}

/* 竞赛计分：全对 2 分，错 1 项 1 分，错 2 项 0.2 分，错 3 项及以上 0 分 */
function parseAnsStr(v) {
  const t = String(v || '').toUpperCase().replace(/\s/g, '');
  if (!t) return [];
  if (/^F{2,}$/.test(t)) return [];          // FFFF… 表示四项全错
  if (t.indexOf('无') >= 0) return [];
  const letters = t.match(/[A-G]/g) || [];
  return Array.from(new Set(letters));
}
function scoreQuestion(yourAns, stdAns) {
  const you = parseAnsStr(yourAns), std = parseAnsStr(stdAns);
  const miss = std.filter(x => !you.includes(x)).length;
  const extra = you.filter(x => !std.includes(x)).length;
  const n = miss + extra;
  const score = n === 0 ? 2 : n === 1 ? 1 : n === 2 ? 0.2 : 0;
  return { n, miss, extra, score };
}
function isClearlyCorrectAnswer(yourAns, stdAns) {
  const yRaw = String(yourAns || '').trim().toUpperCase();
  const sRaw = String(stdAns || '').trim().toUpperCase();
  if (!yRaw || !sRaw || !/[A-G]/.test(yRaw) || !/[A-G]/.test(sRaw)) return false;
  const y = parseAnsStr(yRaw), s = parseAnsStr(sRaw);
  return y.length > 0 && y.length === s.length && y.every(x => s.includes(x));
}
function buildSummary(total, errors) {
  const t = Number(total) || 0;
  if (!t) return null;
  const wrong = errors.length;
  const full = Math.max(0, t - wrong);
  let got = full * 2;
  errors.forEach(e => { got += scoreQuestion(e.yourAns, e.stdAns).score; });
  const max = t * 2;
  return {
    total: t, correct: full, wrong,
    score: Math.round(got * 10) / 10,
    max,
    pct: max ? Math.round(got / max * 1000) / 10 : 0
  };
}

function validQuestion(q) {
  if (!q || typeof q !== 'object') return false;
  if (!q.stem || !Array.isArray(q.opts) || q.opts.length !== 4) return false;
  if (q.opts.some(o => typeof o !== 'string' || !o.trim())) return false;
  if (!Array.isArray(q.ans)) return false;
  if (q.ans.some(a => !'ABCD'.includes(a))) return false;
  if (new Set(q.ans).size !== q.ans.length) return false;
  return true;
}

/* ---------------- 访问密码 ---------------- */
const GATE_PASS = process.env.GATE_PASS === '' ? '' : (process.env.GATE_PASS || 'shayin');
const GATE_SECRET = crypto.createHash('sha256').update('bio-review-gate:' + GATE_PASS).digest('hex');
const GATE_TOKEN = crypto.createHmac('sha256', GATE_SECRET).update('v1').digest('hex').slice(0, 32);

function gatePage(err) {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>访问验证</title>
<style>
*{box-sizing:border-box}
body{margin:0;font-family:"PingFang SC","Microsoft YaHei",-apple-system,sans-serif;background:#F6F2E9;color:#1E1A15}
.wrap{min-height:100vh;display:grid;place-items:center;padding:40px 20px}
.card{width:100%;max-width:400px;background:#FFFCF5;border:1px solid #DCD2BF;padding:38px 34px 30px;box-shadow:0 8px 24px -18px rgba(30,26,21,.35)}
.kicker{font-size:11.5px;letter-spacing:.2em;color:#A93A2C;text-transform:uppercase;margin-bottom:18px;display:flex;align-items:center;gap:9px}
.kicker:before{content:"";width:22px;height:1px;background:#A93A2C}
h1{font-family:"Songti SC",SimSun,serif;font-size:32px;font-weight:400;margin:0 0 8px}
.sub{font-size:13px;color:#8A7E6E;line-height:1.8;margin:0 0 26px}
label{display:block;font-size:11px;letter-spacing:.12em;color:#8A7E6E;margin-bottom:6px}
input{width:100%;border:1px solid #DCD2BF;background:#FFFEF9;color:#1E1A15;padding:10px 12px;font-size:14px;font-family:inherit;border-radius:2px;outline:none}
input:focus{border-color:#1E1A15}
.err{color:#A93A2C;font-size:12.5px;min-height:18px;margin:8px 0}
button{width:100%;background:#1E1A15;color:#FFFCF5;border:1px solid #1E1A15;padding:12px;font-size:13.5px;font-family:inherit;cursor:pointer;border-radius:2px;margin-top:4px}
button:hover{background:#000}
@media (prefers-color-scheme: dark){
  body{background:#14120F;color:#EDE6DA}
  .card{background:#1B1815;border-color:#332D26;box-shadow:0 8px 24px -18px rgba(0,0,0,.8)}
  .sub,.label{color:#8C8173}
  input{background:#221E19;border-color:#332D26;color:#EDE6DA}
  input:focus{border-color:#EDE6DA}
  .kicker{color:#E0715C}
  .kicker:before{background:#E0715C}
  button{background:#EDE6DA;color:#14120F;border-color:#EDE6DA}
  button:hover{background:#fff}
  .err{color:#E0715C}
}
</style></head>
<body><div class="wrap"><div class="card">
  <div class="kicker">Restricted</div>
  <h1>访问验证</h1>
  <p class="sub">这个站点需要密码才能进入。</p>
  <form id="f" autocomplete="off">
    <label for="p">访问密码</label>
    <input id="p" type="password" required autofocus placeholder="请输入访问密码">
    <div class="err" id="e">${err || ''}</div>
    <button type="submit">进入</button>
  </form>
</div></div>
<script>
document.getElementById('f').onsubmit = async ev => {
  ev.preventDefault();
  const btn = ev.target.querySelector('button');
  btn.disabled = true; btn.textContent = '验证中…';
  try {
    const r = await fetch('/api/gate', { method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ pass: document.getElementById('p').value }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || '密码不正确');
    location.href = '/';
  } catch (e) {
    document.getElementById('e').textContent = e.message;
    btn.disabled = false; btn.textContent = '进入';
  }
};
</script></body></html>`;
}

/* ---------------- 静态文件 ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'
};
function serveStatic(req, res, pathname, search) {
  if (pathname === '/') pathname = '/index.html';
  const safe = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(ROOT, safe);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('forbidden'); }
  const base = path.basename(file);
  if (base === 'server.js' || base === 'db.json' || base === 'seed.json' || file.startsWith(DATA_DIR)) {
    res.writeHead(404); return res.end('not found');
  }
  fs.stat(file, (serr, st) => {
    if (serr || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404');
    }
    const ext = path.extname(file).toLowerCase();
    const isHtml = ext === '.html' || ext === '.htm';
    // ETag 用 size+mtime（HTML 再加资源版本），内容没变回 304
    const etag = '"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) +
      (isHtml ? '-' + ASSET_VER : '') + '"';
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { 'ETag': etag, 'Cache-Control': 'no-cache' });
      return res.end();
    }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404'); }

      if (isHtml) {
        // 给 assets/ 下的引用加版本号：文件一变 URL 就变，绕开 CDN 旧缓存
        const html = buf.toString('utf8').replace(
          /(src|href)="assets\/([^"?#]+)"/g,
          (m, attr, rel) => `${attr}="assets/${rel}?v=${ASSET_VER}"`
        );
        const out = Buffer.from(html, 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': out.length,
          'ETag': etag,
          'Cache-Control': 'no-cache'
        });
        return res.end(out);
      }

      // 带 ?v= 的资源内容不会变，可以放心长缓存
      const versioned = !!(search && search.indexOf('v=') >= 0);
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Content-Length': buf.length,
        'ETag': etag,
        'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'no-cache',
        'Vary': 'Accept-Encoding'
      });
      res.end(buf);
    });
  });
}

/* ---------------- 业务 ---------------- */
const KPS = ['membrane-lipid','membrane-protein','transport','cell-cycle','ribosome','microscopy',
  'organelle','method','meristem','vascular','dermal','ground','wall-pit','root','stem','leaf',
  'flower','ovule','seed','taxonomy','diversity','pollinate'];
const KP_NAME = {
  'membrane-lipid':'膜脂与流动性','membrane-protein':'膜蛋白与膜模型','transport':'跨膜运输与通透性',
  'cell-cycle':'细胞周期与分裂','ribosome':'核糖体与 rRNA','microscopy':'显微镜与分辨率',
  'organelle':'细胞器与蛋白分选','method':'实验方法与推理','meristem':'分生组织与次生生长',
  'vascular':'维管组织与输导细胞','dermal':'表皮、周皮与树皮','ground':'基本组织与机械组织',
  'wall-pit':'细胞壁、纹孔与细胞板','root':'根的构造与发育','stem':'茎与次生生长',
  'leaf':'叶的结构与适应','flower':'花部结构与发育','ovule':'胚珠、胚囊与倍性',
  'seed':'种子、胚与幼苗','taxonomy':'分类与命名','diversity':'藻类、真菌与地衣',
  'pollinate':'传粉与繁殖生态'
};

/* 知识点：内置 22 个 + 用户自定义 */
function seedKps() {
  if (!Array.isArray(db.kps) || !db.kps.length) {
    db.kps = KPS.map(id => ({ id, name: KP_NAME[id], builtin: true, createdAt: Date.now() }));
  }
}
seedKps();

function kpNameOf(id) {
  const k = (db.kps || []).find(x => x.id === id);
  return k ? k.name : (KP_NAME[id] || id);
}
function kpSubject(id) {
  const k = db.kps.find(x => x.id === id);
  return k ? (k.subject === 'both' ? '' : (k.subject || '')) : '';
}

/* 解析文件兼容旧版 {qno,text}，并把读取到的题目内容一并保存。
   题目内容统一放在 question 中，后续 OCR/导入题目时可直接写入同一结构。 */
function solutionQuestion(s, paper) {
  const existing = s && (s.question || s.content);
  if (existing && typeof existing === 'object') return existing;
  const error = (db.errors || []).find(e => e.paper === paper.id &&
    String(e.qno) === String(s.qno));
  if (!error) return null;
  return {
    stem: String(error.stem || ''),
    opts: Array.isArray(error.opts) ? error.opts : [],
    ans: error.stdAns || '',
    yourAns: error.yourAns || '',
    ex: String(error.note || '')
  };
}

function savePaperSolutions(notes) {
  let changed = false;
  Object.entries(notes.solutions || {}).forEach(([code, list]) => {
    const paper = (db.papers || []).find(x => x.code === code);
    if (!paper || !Array.isArray(list)) return;
    list.forEach(s => {
      const question = solutionQuestion(s, paper);
      if (question && JSON.stringify(s.question || null) !== JSON.stringify(question)) {
        s.question = question;
        changed = true;
      }
    });
  });
  if (!changed) return;
  writePaperSolutionsFile(notes);
}

const PAPER_SEED_FILE = path.join(ROOT, 'papers', 'papers.json');
const PAPER_DATA_FILE = path.join(DATA_DIR, 'papers.json');

// 仓库中的 papers.json 是内置种子；运行时改动写入 DATA_DIR，避免部署重启丢失。
function paperSolutionsFile(forWrite = false) {
  if (forWrite) return PAPER_DATA_FILE;
  return fs.existsSync(PAPER_DATA_FILE) ? PAPER_DATA_FILE : PAPER_SEED_FILE;
}

function writePaperSolutionsFile(notes) {
  const file = paperSolutionsFile(true);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = file + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(notes, null, 2) + '\n');
    fs.renameSync(tmp, file);
    return true;
  } catch (e) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (ignore) {}
    console.error('save paper solutions:', e.message);
    return false;
  }
}

// 手动录入或编辑错题时，同步题干、选项和标准答案，确保卷子详情页
// 不会因为题目没有经过拍照导入流程而只显示“题干未保存”。
function syncErrorSolution(paper, error) {
  if (!paper || !error || !error.qno) return;
  const file = paperSolutionsFile();
  let notes = { solutions: {}, images: {} };
  try { notes = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (ignore) {}
  notes.solutions ||= {};
  const key = String(paper.id);
  const list = Array.isArray(notes.solutions[key]) ? notes.solutions[key] :
    (Array.isArray(notes.solutions[paper.code]) ? notes.solutions[paper.code].slice() : []);
  const index = list.findIndex(x => String(x.qno) === String(error.qno));
  const old = index >= 0 ? list[index] : {};
  const oldQuestion = old.question && typeof old.question === 'object' ? old.question : {};
  const item = Object.assign({}, old, {
    qno: String(error.qno),
    question: {
      stem: error.stem || oldQuestion.stem || '',
      opts: Array.isArray(error.opts) && error.opts.length ? error.opts : (oldQuestion.opts || []),
      ans: error.stdAns || oldQuestion.ans || ''
    },
    text: old.text || error.note || '',
    source: old.source || error.source || 'manual',
    updatedAt: Date.now()
  });
  if (index >= 0) list[index] = item;
  else list.push(item);
  list.sort((a, b) => Number(a.qno) - Number(b.qno));
  notes.solutions[key] = list;
  writePaperSolutionsFile(notes);
}

function websitePaperName(paper) {
  const d = paper.createdAt ? new Date(paper.createdAt) : null;
  if (d && !Number.isNaN(d.getTime())) {
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} 网站出题`;
  }
  return `${paper.date || '未知日期'} 网站出题`;
}

function paperDisplayName(paper, notes) {
  const aliases = notes && (notes.paperNames || notes.names);
  if (aliases && aliases[String(paper.id)]) return cleanPaperLabel(aliases[String(paper.id)]).slice(0, 120);
  if (aliases && aliases[paper.code]) return cleanPaperLabel(aliases[paper.code]).slice(0, 120);
  if (paper.displayName) return cleanPaperLabel(paper.displayName).slice(0, 120);
  if (paper.source === 'website' || paper.source === 'note' || paper.siteGenerated || paper.generatedBy === 'website') {
    return websitePaperName(paper);
  }
  return cleanPaperLabel(paper.name || paper.code);
}

function paperSolutionList(notes, paper) {
  return (notes.solutions && (notes.solutions[String(paper.id)] || notes.solutions[paper.code])) || [];
}

function cleanPaperLabel(value) {
  let text = String(value || '').trim();
  for (let i = 0; i < 2 && /%[0-9a-f]{2}/i.test(text); i++) {
    try {
      const decoded = decodeURIComponent(text);
      if (decoded === text) break;
      text = decoded;
    } catch (e) { break; }
  }
  return text.replace(/%20/gi, ' ').trim();
}

function findOrCreateKp(name, subject) {
  const n = String(name || '').trim().replace(/\s+/g, '').slice(0, 16);
  if (n.length < 2) return null;
  const hit = (db.kps || []).find(x => x.name === n);
  if (hit) return hit.id;
  db.seq.k = (db.seq.k || 0) + 1;
  const id = 'c' + db.seq.k;
  db.kps.push({ id, name: n, subject: subject || 'both', builtin: false, createdAt: Date.now() });
  save();
  return id;
}

async function generateNoteBatch(book, chapter, want, part, parts) {
  const chunks = noteChunks(chapter.text, 4200);
  const seg = chunks[part % chunks.length] || '';
  const subject = NOTE_SUBJECT[book.id] || 'both';
  const kpList = KPS.map(k => `${k} = ${KP_NAME[k]}`).join('\n');
  const prompt = `你是全国中学生生物学联赛（CBO）的命题老师。下面是学生的笔记中「${chapter.title}」一章的内容（第 ${part + 1}/${parts} 段）。请据此出 ${want} 道不定项选择题。

【笔记内容】
${seg}
——————————————

【知识点】优先从下面这些 id 里选一个，填在每题的 kp 字段：
${kpList}
如果都不合适，用 kp_new 给一个新名称（8 字以内），并用 kp_subject 标明归属：cell / plant / both。

【出题要求】
- 只考笔记里出现过的内容，不要引入笔记之外的细节。
- 每题恰好 4 个选项（A、B、C、D），正确项 0-4 个，允许四项全错（ans 为空数组）。
- 错误项要似是而非：绝对化表述、方向颠倒、相邻概念互换、条件缺失。
- 解析 40-70 字，点明最关键的一句判据。
- 逐项解析：正确项说明为什么对，错误项说明错在哪一句，每项 30-60 字。

只输出 JSON，不要 markdown 代码块，不要解释文字：
{"questions":[{"stem":"题干","opts":["A","B","C","D"],"ans":["A","C"],"ex":"总解析","optEx":["A．正确。…","B．错误。…","C．正确。…","D．错误。…"],"kp":"leaf","kp_new":"","kp_subject":"plant"}]}`;
  let txt;
  try { txt = await callWithRetry(prompt, { model: AI_MODEL, mockCount: want, mockTag: chapter.title }); }
  catch (err) { throw new Error('模型调用失败：' + err.message); }
  let obj;
  try { obj = parseJsonLoose(txt); } catch (err) { throw new Error('模型返回的不是合法 JSON'); }
  const qs = (Array.isArray(obj.questions) ? obj.questions : []).filter(validQuestion).slice(0, want);
  if (!qs.length) throw new Error('这一批没有生成有效题目');
  return { qs, subject };
}

function noteBankRecords(qs, meta) {
  const now = Date.now();
  return qs.map(q => {
    let kp = String(q.kp || '').trim();
    if (!KPS.includes(kp) && !db.kps.some(k => k.id === kp)) {
      kp = String(q.kp_new || '').trim()
        ? findOrCreateKp(q.kp_new, q.kp_subject || meta.subject) : '';
    }
    if (!kp) kp = 'method';
    return {
      id: ++db.seq.b, uid: meta.uid, author: meta.author,
      kp, subject: kpSubject(kp) || meta.subject,
      stem: String(q.stem).slice(0, 600), opts: q.opts.map(o => String(o).slice(0, 300)),
      ans: q.ans, ex: String(q.ex || '').slice(0, 600),
      optEx: (Array.isArray(q.optEx) ? q.optEx : []).slice(0, 4).map(x => String(x).slice(0, 400)),
      createdAt: now, source: 'note', fromError: 0, batch: meta.batch,
      fromNote: { book: meta.book, chapter: meta.chapter }
    };
  });
}

const NOTE_PREGEN_ENABLED = process.env.NOTE_PREGEN !== '0';
const NOTE_PREGEN_COUNT = Math.min(Math.max(Number(process.env.NOTE_PREGEN_COUNT) || 20, 5), 40);
const NOTE_PREGEN_INTERVAL = Math.max(Number(process.env.NOTE_PREGEN_INTERVAL_MS) || 60 * 60 * 1000, 60 * 1000);
let notePregenBusy = false;
let notePregenCursor = 0;

async function preGenerateNextNoteChapter() {
  if (!NOTE_PREGEN_ENABLED || notePregenBusy || !AR_KEY) return;
  const chapters = [];
  (NOTES.books || []).forEach(book => (book.chapters || []).forEach(chapter => chapters.push({ book, chapter })));
  if (!chapters.length) return;
  notePregenBusy = true;
  try {
    for (let n = 0; n < chapters.length; n++) {
      const item = chapters[(notePregenCursor + n) % chapters.length];
      const have = db.notePool.filter(x => x.bookId === item.book.id && x.chapterId === item.chapter.id).length;
      if (have >= NOTE_PREGEN_COUNT) continue;
      notePregenCursor = (notePregenCursor + n + 1) % chapters.length;
      const parts = Math.min(4, noteChunks(item.chapter.text, 4200).length);
      const each = Math.ceil(NOTE_PREGEN_COUNT / parts);
      const made = [];
      for (let part = 0; part < parts; part++) {
        const result = await generateNoteBatch(item.book, item.chapter, each, part, parts);
        result.qs.forEach(q => made.push({
          id: 'np' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
          bookId: item.book.id, chapterId: item.chapter.id,
          stem: String(q.stem).slice(0, 600), opts: q.opts.map(o => String(o).slice(0, 300)),
          ans: q.ans, ex: String(q.ex || '').slice(0, 600),
          optEx: (Array.isArray(q.optEx) ? q.optEx : []).slice(0, 4).map(x => String(x).slice(0, 400)),
          kp: q.kp, kp_new: q.kp_new, kp_subject: q.kp_subject,
          createdAt: Date.now(), source: 'note-pre', book: item.book.name, chapter: item.chapter.title
        }));
      }
      db.notePool.push(...made);
      save();
      console.log('note pre-generation:', item.book.id, item.chapter.id, 'added', made.length);
      break;
    }
  } catch (e) {
    console.error('note pre-generation failed:', e.message);
  } finally {
    notePregenBusy = false;
  }
}

function hasFullOptionExplanation(q) {
  return Array.isArray(q.optEx) && q.optEx.length === 4 &&
    q.optEx.every(x => String(x || '').trim().length >= 8);
}

async function completeQuestionExplanation(q) {
  const ans = Array.isArray(q.ans) ? q.ans : parseAnsStr(q.ans);
  const prompt = `你是全国中学生物学竞赛教练。请为下面的不定项选择题补全逐项解析。
题干：${String(q.stem || '').slice(0, 800)}
选项：${(q.opts || []).map((o, i) => `${'ABCD'[i]}．${o}`).join('\n')}
标准答案：${ans.length ? ans.join('') : '四项全错'}
已有总解析：${String(q.ex || '无').slice(0, 600)}
要求：恰好输出 4 项，按 A、B、C、D 顺序；正确项说明为什么对，错误项指出错在哪；每项 30-60 字。只输出 JSON：
{"optEx":["A．正确。…","B．错误。…","C．正确。…","D．错误。…"]}`;
  const txt = await callWithRetry(prompt, { model: AI_MODEL });
  const obj = parseJsonLoose(txt);
  const raw = Array.isArray(obj.optEx) ? obj.optEx : [];
  const formatted = raw.slice(0, 4).map((t, i) => {
    let line = String(t || '').trim();
    const m = /^([A-D])[\s．.、]*\s*(正确|错误)\s*[：:。]?\s*(.*)$/.exec(line);
    if (m) line = `${m[1]}．${m[2]}。${m[3]}`;
    else line = `${'ABCD'[i]}．${ans.includes('ABCD'[i]) ? '正确' : '错误'}。${line}`;
    return line.slice(0, 500);
  });
  if (formatted.length !== 4 || formatted.some(x => x.length < 12)) throw new Error('模型没有给出完整的四项解析');
  return formatted;
}

async function completeMissingExplanations() {
  if (!NOTE_PREGEN_ENABLED || !AR_KEY) return;
  const limit = Math.min(Math.max(Number(process.env.AI_EXPLAIN_LIMIT) || 50, 1), 200);
  const missing = db.bank.filter(q => !hasFullOptionExplanation(q) && q.stem && Array.isArray(q.opts) && q.opts.length === 4).slice(0, limit);
  if (!missing.length) return;
  let done = 0;
  for (const q of missing) {
    try {
      q.optEx = await completeQuestionExplanation(q);
      done++;
      save();
    } catch (e) { console.error('explanation completion failed:', q.id, e.message); }
  }
  console.log('explanation completion:', done, '/', missing.length);
}

async function runHourlyAIJobs() {
  await completeMissingExplanations();
  await preGenerateNextNoteChapter();
}

/* 走 HTTPS（CDN 终结 TLS）时给 cookie 加 Secure */
function isHttps(req) {
  return req.socket.encrypted || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}
function cookieSecure(req) { return isHttps(req) ? '; Secure' : ''; }

/* 反代后取真实客户端 IP：优先 X-Real-IP（nginx 用 $remote_addr 覆盖写入，不可伪造） */
function clientIp(req) {
  const real = req.headers['x-real-ip'];
  if (real) return String(real).trim().slice(0, 64);
  const xff = req.headers['x-forwarded-for'];
  if (xff) {
    const parts = String(xff).split(',');
    return parts[parts.length - 1].trim().slice(0, 64);   // 最后一段由我们的反代追加
  }
  return req.socket.remoteAddress || 'unknown';
}

/* 登录失败限流：同一用户名 15 分钟内最多 6 次 */
const loginFails = new Map();
const gateFails = new Map();
const explainFails = new Map();
function loginBlocked(name, limit) {
  const r = loginFails.get(name);
  return !!(r && r.n >= (limit || 6) && r.until > Date.now());
}
function markLoginFail(name) {
  const r = loginFails.get(name) || { n: 0, until: 0 };
  r.n++;
  if (r.n === 1) r.until = Date.now() + 15 * 60 * 1000;
  loginFails.set(name, r);
}
function clearLoginFail(name) { loginFails.delete(name); }

async function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;

  /* ---- 账号 ---- */
  if (p === '/api/register' && method === 'POST') {
    const b = await readBody(req);
    const username = String(b.username || '').trim();
    const password = String(b.password || '');
    if (!/^[\w\u4e00-\u9fa5-]{2,20}$/.test(username)) return json(res, 400, { error: '用户名 2–20 位，可用中英文、数字、下划线' });
    if (password.length < 6) return json(res, 400, { error: '密码至少 6 位' });
    if (db.users.some(u => u.username.toLowerCase() === username.toLowerCase())) return json(res, 409, { error: '这个用户名已被占用' });
    const u = makeUser(username, password);
    const sid = newSid();
    setSession(sid, u.id);
    return json(res, 200, { ok: true, user: { id: u.id, username: u.username } },
      { 'Set-Cookie': `sid=${sid}; Path=/; HttpOnly; Max-Age=${SESSION_TTL / 1000}; SameSite=Lax${cookieSecure(req)}` });
  }

  if (p === '/api/login' && method === 'POST') {
    const b = await readBody(req);
    const username = String(b.username || '').trim();
    const password = String(b.password || '');
    const key = username.toLowerCase() || '(empty)';
    const ip = clientIp(req);
    // 同一 IP 放宽到 30 次：机房/家庭共用一个出口时不至于互相锁死
    if (loginBlocked(key) || loginBlocked('ip:' + ip, 30)) {
      return json(res, 429, { error: '尝试次数过多，请 15 分钟后再试' });
    }
    const u = db.users.find(x => x.username.toLowerCase() === username.toLowerCase());
    if (!u || hashPwd(password, u.salt) !== u.hash) {
      markLoginFail(key);
      markLoginFail('ip:' + ip);
      return json(res, 401, { error: '用户名或密码不正确' });
    }
    clearLoginFail(key);
    clearLoginFail('ip:' + ip);
    const sid = newSid();
    setSession(sid, u.id);
    return json(res, 200, { ok: true, user: { id: u.id, username: u.username } },
      { 'Set-Cookie': `sid=${sid}; Path=/; HttpOnly; Max-Age=${SESSION_TTL / 1000}; SameSite=Lax${cookieSecure(req)}` });
  }

  if (p === '/api/logout' && method === 'POST') {
    const sid = parseCookies(req).sid;
    if (sid) delSession(sid);
    return json(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' });
  }

  const me = currentUser(req);

  if (p === '/api/password' && method === 'POST') {
    const b = await readBody(req, 4096);
    if (!me) return json(res, 401, { error: '未登录' });
    const oldPwd = String(b.old || '');
    const newPwd = String(b.new || '');
    if (newPwd.length < 6) return json(res, 400, { error: '新密码至少 6 位' });
    if (hashPwd(oldPwd, me.salt) !== me.hash) return json(res, 400, { error: '原密码不正确' });
    me.salt = crypto.randomBytes(16).toString('hex');
    me.hash = hashPwd(newPwd, me.salt);
    // 改密码后踢掉该账号所有旧会话（包括当前设备），需重新登录
    for (const [sid, sess] of Object.entries(db.sessions || {})) {
      if (sess.uid === me.id) delete db.sessions[sid];
    }
    save();
    return json(res, 200, { ok: true });
  }


  if (p === '/api/me' && method === 'GET') {
    if (!me) return json(res, 401, { error: '未登录' });
    const myErrors = db.errors.filter(e => e.uid === me.id);
    const myBank = db.bank.filter(q => q.uid === me.id);
    return json(res, 200, {
      user: { id: me.id, username: me.username, createdAt: me.createdAt },
      stats: {
        errors: myErrors.length,
        generated: myBank.length,
        bankTotal: db.bank.length,
        byKp: myErrors.reduce((m, e) => (m[e.kp] = (m[e.kp] || 0) + 1, m), {})
      }
    });
  }

  /* ---- 调试 API：仅允许操作当前用户自己的卷子解析，不开放任意路径读写 ---- */
  const debugMatch = p.match(/^\/api\/debug\/solutions(?:\/([^/]+))?$/);
  if (debugMatch && (method === 'GET' || method === 'POST')) {
    if (!me) return json(res, 401, { error: '未登录' });
    const code = debugMatch[1] ? cleanPaperLabel(decodeURIComponent(debugMatch[1])) : '';
    const ownedPapers = db.papers.filter(x => x.uid === me.id);
    const paper = code ? ownedPapers.find(x => cleanPaperLabel(x.code) === code || String(x.id) === code) : null;
    if (code && !paper) return json(res, 404, { error: '没有找到属于你的这份卷子' });

    const solutionFile = paperSolutionsFile();
    let notes = { solutions: {}, images: {} };
    try { notes = JSON.parse(fs.readFileSync(solutionFile, 'utf8')); }
    catch (e) { return json(res, 500, { error: '解析文件读取失败：' + e.message }); }
    notes.solutions ||= {};

    if (method === 'GET') {
      if (paper) {
      return json(res, 200, {
          file: 'papers/papers.json',
          paper: { id: paper.id, code: paper.code, name: paper.name },
          solutions: paperSolutionList(notes, paper)
        });
      }
      return json(res, 200, {
        file: 'papers/papers.json',
        papers: ownedPapers.map(x => ({
          id: x.id, code: x.code, name: x.name,
          solutions: paperSolutionList(notes, x)
        }))
      });
    }

    const body = await readBody(req, 100 * 1024);
    const inputQuestion = body.question && typeof body.question === 'object' ? body.question : {};
    const paperName = cleanPaperLabel(body.paperName).slice(0, 120);
    const qno = String(body.qno ?? inputQuestion.qno ?? '').trim().slice(0, 30);
    const stem = String(body.stem ?? inputQuestion.stem ?? '').trim().slice(0, 2000);
    const text = String(body.text ?? body.explain ?? '').trim().slice(0, 8000);
    if (!qno) return json(res, 400, { error: 'qno 不能为空' });
    if (!stem && !text) return json(res, 400, { error: '至少填写题干 stem 或解析 text' });
    const inputOpts = Array.isArray(body.opts) ? body.opts : inputQuestion.opts;
    const opts = Array.isArray(inputOpts)
      ? inputOpts.slice(0, 7).map(x => String(x).trim().slice(0, 800))
      : [];
    const ans = String(body.ans ?? body.stdAns ?? inputQuestion.ans ?? '').trim().slice(0, 40);
    const list = paperSolutionList(notes, paper).slice();
    const item = {
      qno,
      question: { stem, opts, ans },
      text,
      source: String(body.source || 'debug').slice(0, 80),
      updatedAt: Date.now()
    };
    const index = list.findIndex(x => String(x.qno) === qno);
    if (index >= 0) list[index] = Object.assign({}, list[index], item);
    else list.push(item);
    list.sort((a, b) => Number(a.qno) - Number(b.qno));
    notes.solutions[String(paper.id)] = list;
    if (paperName) {
      notes.paperNames ||= {};
      notes.paperNames[String(paper.id)] = paperName;
      paper.name = paperName;
      paper.displayName = paperName;
      save();
    }
    if (!writePaperSolutionsFile(notes)) return json(res, 500, { error: '解析文件写入失败' });
    return json(res, 200, {
      ok: true, created: index < 0, file: 'papers/papers.json',
      paper: { id: paper.id, code: paper.code, name: paperDisplayName(paper, notes) }, solution: item
    });
  }

  if (p === '/api/bank' && method === 'GET') {
    const kp = url.searchParams.get('kp');
    const subject = url.searchParams.get('subject');
    const from = Number(url.searchParams.get('from') || 0);
    const paperId = Number(url.searchParams.get('paper') || 0);
    const batch = url.searchParams.get('batch') || '';
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 0), 0), 200);
    const offset = Math.max(Number(url.searchParams.get('offset') || 0), 0);
    const mine = url.searchParams.get('mine') === '1';
    const all = url.searchParams.get('all') === '1';
    if (mine && !me) return json(res, 401, { error: '未登录' });
    let list = db.bank.slice();
    if (mine) {
      const myIds = new Set(db.errors.filter(e => e.uid === me.id).map(e => e.id));
      list = list.filter(q => myIds.has(q.fromError));
    }
    if (kp && kp !== 'all') list = list.filter(q => q.kp === kp);
    if (subject && subject !== 'all') list = list.filter(q => q.subject === subject);
    if (from) list = list.filter(q => q.fromError === from);
    if (batch) list = list.filter(q => q.batch === batch);
    if (paperId) {
      // 打印走 pdfBypass 时没有登录态；题库本身是共享的，按卷筛不需要限定账号
      const errIds = new Set(db.errors.filter(e => e.paper === paperId).map(e => e.id));
      list = list.filter(q => errIds.has(q.fromError));
    }
    if (!from) {
      // 打印版需要全部；刷题默认随机 40 题
      if (all) list.sort((a, b) => a.id - b.id);
      else for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    const matched = list.length;
    if (!from) {
      if (limit) list = list.slice(offset, offset + limit);
      else if (!all) list = list.slice(offset, offset + 40);
      else list = list.slice(offset);
    }
    list = list.map(q => ({
      id: 'b' + q.id, k: q.kp, type: 'multi',
      stem: q.stem, opts: q.opts, ans: q.ans, ex: q.ex,
      optEx: q.optEx || [], from: q.fromError || 0,
      subject: q.subject || '', paper: q.paperId || 0,
      source: q.source || '', createdAt: q.createdAt || 0,
    }));
    return json(res, 200, { total: db.bank.length, matched, questions: list });
  }

  if (p === '/api/papers' && method === 'GET') {
    if (!me) return json(res, 401, { error: '未登录' });
    let solutionNotes = { solutions: {}, images: {} };
    try { solutionNotes = JSON.parse(fs.readFileSync(paperSolutionsFile(), 'utf8')); }
    catch (e) {}
    const counts = {};
    db.errors.filter(e => e.uid === me.id).forEach(e => {
      if (e.paper) counts[e.paper] = (counts[e.paper] || 0) + 1;
    });
    const papers = db.papers.filter(x => x.uid === me.id)
      .sort((a, b) => (b.id - a.id))
      .map(x => ({
        id: x.id, code: x.code, name: paperDisplayName(x, solutionNotes), subject: x.subject || '',
        date: x.date || '', createdAt: x.createdAt || 0,
        errors: counts[x.id] || 0
      }));
    return json(res, 200, { papers });
  }

  if (p === '/api/kps' && method === 'GET') {
    const counts = {};
    db.bank.forEach(q => { counts[q.kp] = (counts[q.kp] || 0) + 1; });
    return json(res, 200, {
      kps: db.kps.map(k => ({
        id: k.id, name: k.name, builtin: !!k.builtin,
        subject: k.subject || 'both',
        bank: counts[k.id] || 0
      }))
    });
  }

  if (p === '/api/version' && method === 'GET') {
    return json(res, 200, {
      current: ver.sha || '', latest: ver.latest || '',
      updateAvailable: !!(ver.sha && ver.latest && ver.sha !== ver.latest),
      checkedAt: ver.checkedAt || 0, autoUpdate: AUTO_UPDATE
    });
  }

  if (p === '/api/health' && method === 'GET') {
    return json(res, 200, {
      ok: true,
      time: new Date().toISOString(),
      users: db.users.length, papers: db.papers.length,
      errors: db.errors.length, bank: db.bank.length,
      attempts: db.attempts.length,
      model: AR_MODEL, hasKey: !!AR_KEY,
      keyHint: AR_KEY ? (AR_KEY.slice(0, 4) + '…' + AR_KEY.slice(-4)) : '',
      pendingJobs: activeLongJobs,
      pdf: !!CHROME_BIN
    });
  }

  /* 逐项解析：缺什么补什么，结果写回题库 */
  if (p === '/api/question/explain' && method === 'POST') {
    const key = clientIp(req) + ':' + (me ? me.id : 'guest');
    const now = Date.now();
    const rec = explainFails.get(key) || { n: 0, since: now };
    if (now - rec.since > 60 * 60 * 1000) { rec.n = 0; rec.since = now; }
    if (rec.n >= 40) return json(res, 429, { error: '解析补全次数过多，请一小时后再试' });
    rec.n++;
    explainFails.set(key, rec);

    const b = await readBody(req, 16384);
    const id = Number(b.id || 0);
    const bankQ = id ? db.bank.find(q => q.id === id) : null;

    if (bankQ && Array.isArray(bankQ.optEx) && bankQ.optEx.length === 4 &&
        bankQ.optEx.every(x => String(x || '').length >= 8)) {
      return json(res, 200, { optEx: bankQ.optEx, cached: true });
    }

    if (!AR_KEY) return json(res, 503, { error: '服务端未配置模型密钥（AR_KEY）' });

    const stem = String((bankQ && bankQ.stem) || b.stem || '').slice(0, 800);
    const opts = (bankQ && bankQ.opts) || (Array.isArray(b.opts) ? b.opts : []);
    const ans = (bankQ && bankQ.ans) || (Array.isArray(b.ans) ? b.ans : []);
    const ex = String((bankQ && bankQ.ex) || b.ex || '').slice(0, 600);
    if (stem.length < 4 || opts.length < 2) return json(res, 400, { error: '题目信息不完整' });

    const prompt = `你是全国中学生生物学联赛（CBO）的教练。请为下面这道不定项选择题写逐选项解析。

【题干】
${stem}

【选项】
${opts.map((o, i) => `${'ABCD'[i]}. ${o}`).join('\n')}

【标准答案】${ans.length ? ans.join('') : '四项全错'}
【已有的简略解析】${ex || '（无）'}

【要求】
- 每个选项必须写一行，恰好 4 行，顺序对应 A、B、C、D。
- 正确项说明为什么对；错误项指出错在哪一句、哪个概念被混淆。每行 30-60 字。
- 句式固定为「A．正确。……」「B．错误。……」，用中文句号，不要用冒号。
- 判断必须以标准答案 ${ans.length ? ans.join('') : '（四项全错）'} 为准，不要自行改答案。
- 只输出 JSON，不要 markdown 代码块，不要解释文字：
{"optEx":["A．正确。……","B．错误。……","C．正确。……","D．错误。……"]}`;

    let txt;
    try { txt = await callWithRetry(prompt, { model: AI_MODEL }); }
    catch (e) { return json(res, 502, { error: '补全解析失败：' + e.message }); }

    let obj;
    try { obj = parseJsonLoose(txt); }
    catch (e) { return json(res, 502, { error: '模型返回的不是合法 JSON' }); }

    const raw = Array.isArray(obj.optEx) ? obj.optEx : [];
    const formatted = raw.slice(0, 4).map((t, i) => {
      let line = String(t || '').trim();
      const m = /^([A-D])[\s．.、]*\s*(正确|错误)\s*[：:。]?\s*(.*)$/.exec(line);
      if (m) line = `${m[1]}．${m[2]}。${m[3]}`;
      else line = `${'ABCD'[i]}．${ans.includes('ABCD'[i]) ? '正确' : '错误'}。${line}`;
      return line.slice(0, 500);
    });

    if (formatted.length < 4 || formatted.some(x => x.length < 12)) {
      return json(res, 502, { error: '模型没有给出完整的四项解析' });
    }

    if (bankQ) { bankQ.optEx = formatted; save(); }
    return json(res, 200, { optEx: formatted, cached: false });
  }

  /* 合并题库：内置题 + 所有账号共享题，外部可直接取 */
  if (p === '/api/questions' && method === 'GET') {
    const subject = url.searchParams.get('subject');
    const kp = url.searchParams.get('kp');
    const limit = Math.max(0, Math.min(Number(url.searchParams.get('limit') || 0), 3000));
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
    const all = url.searchParams.get('all') === '1';
    const random = url.searchParams.get('random') === '1';

    let list = CLIENT_DATA.questions.map(q => ({
      id: q.id, k: q.k, type: q.type || 'multi', stem: q.stem,
      opts: q.opts, ans: q.ans, ex: q.ex || '', optEx: q.optEx || [],
      subject: MODULE_SUB[q.k] || '', source: 'builtin', createdAt: 0
    }));
    const builtinN = list.length;

    db.bank.forEach(q => {
      list.push({
        id: 'b' + q.id, k: q.kp, type: 'multi', stem: q.stem,
        opts: q.opts, ans: q.ans, ex: q.ex || '', optEx: q.optEx || [],
        subject: q.subject || '', source: q.source || 'shared', createdAt: q.createdAt || 0
      });
    });
    const sharedN = list.length - builtinN;

    if (subject && subject !== 'all') list = list.filter(q => q.subject === subject);
    if (kp && kp !== 'all') list = list.filter(q => q.k === kp);

    const matched = list.length;
    // 打印/抽题要随机；all=1 是分块拉取，不能打乱否则重漏
    if (random && !all) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    // all=1 只是取消默认 200 题截断；显式 limit 仍然生效（分块拉取要用）
    if (limit) list = list.slice(offset, offset + limit);
    else if (!all) list = list.slice(offset, offset + Math.min(200, list.length));

    return json(res, 200, {
      total: builtinN + sharedN, builtin: builtinN, shared: sharedN,
      matched, questions: list
    });
  }

  /* ---- 多人刷题房间：轮询同步，固定 20 题 × 30 秒 ---- */
  if (p === '/api/rooms' && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录后创建房间' });
    const b = await readBody(req, 4096);
    const questions = roomQuestions(b.subject, b.kp);
    if (questions.length < ROOM_QUESTION_COUNT) {
      return json(res, 400, { error: `当前范围只有 ${questions.length} 题，至少需要 ${ROOM_QUESTION_COUNT} 题` });
    }
    const code = roomCode();
    rooms.set(code, {
      code, hostUid: me.id, phase: 'lobby', index: 0,
      questions, players: {}, submissions: {}, lastRound: null,
      subject: b.subject || '', kp: b.kp || '',
      createdAt: Date.now(), lastActiveAt: Date.now()
    });
    const room = rooms.get(code);
    room.players[me.id] = { uid: me.id, name: me.username, score: 0, correct: 0, history: [], joinedAt: Date.now() };
    return json(res, 200, roomState(room, me.id, true));
  }

  const roomMatch = p.match(/^\/api\/rooms\/([A-Z0-9]{6})(?:\/(join|start|answer|leave))?$/);
  if (roomMatch) {
    if (!me) return json(res, 401, { error: '请先登录后使用多人模式' });
    const code = roomMatch[1];
    const action = roomMatch[2] || '';
    const room = rooms.get(code);
    if (!room) return json(res, 404, { error: '房间不存在或已结束' });
    room.lastActiveAt = Date.now();

    if (action === 'join' && method === 'POST') {
      if (room.phase !== 'lobby') return json(res, 409, { error: '房间已经开始，不能加入' });
      if (!room.players[me.id] && Object.keys(room.players).length >= ROOM_MAX_PLAYERS) {
        return json(res, 409, { error: `房间已满（最多 ${ROOM_MAX_PLAYERS} 人）` });
      }
      room.players[me.id] ||= { uid: me.id, name: me.username, score: 0, correct: 0, history: [], joinedAt: Date.now() };
      return json(res, 200, roomState(room, me.id, true));
    }
    if (!room.players[me.id]) return json(res, 403, { error: '你不在这个房间里' });

    if (action === 'start' && method === 'POST') {
      if (room.hostUid !== me.id) return json(res, 403, { error: '只有房主可以开始' });
      if (room.phase !== 'lobby') return json(res, 409, { error: '房间已经开始' });
      room.phase = 'question';
      room.questionStartedAt = Date.now();
      room.deadline = room.questionStartedAt + ROOM_SECONDS * 1000;
      return json(res, 200, roomState(room, me.id, true));
    }
    if (action === 'answer' && method === 'POST') {
      if (room.phase !== 'question') return json(res, 409, { error: '当前不是答题阶段', state: roomState(room, me.id) });
      const b = await readBody(req, 4096);
      if (Number(b.index) !== room.index) return json(res, 409, { error: '题目已切换', state: roomState(room, me.id) });
      if (room.submissions[me.id]) return json(res, 200, roomState(room, me.id));
      if (Date.now() > room.deadline) return json(res, 409, { error: '本题已超时', state: roomState(room, me.id) });

      // 分数只由服务端按答案判定，不接受客户端传来的分数
      const picks = Array.isArray(b.picks)
        ? b.picks.filter(x => ['A', 'B', 'C', 'D'].includes(x)).slice(0, 4)
        : [];
      const base = roomBaseScore(room.questions[room.index], picks);
      room.submissions[me.id] = { uid: me.id, base, picks, at: Date.now() };
      const player = room.players[me.id];
      player.history ||= [];
      player.history.push({ index: room.index, base, picks: picks.slice() });
      return json(res, 200, roomState(room, me.id));
    }
    if (action === 'leave' && (method === 'POST' || method === 'DELETE')) {
      delete room.players[me.id];
      delete room.submissions[me.id];
      if (room.hostUid === me.id || !Object.keys(room.players).length) rooms.delete(code);
      else return json(res, 200, { ok: true });
      return json(res, 200, { ok: true });
    }
    if (!action && method === 'GET') return json(res, 200, roomState(room, me.id));
  }

  /* ---- 卷子详情：解析 + 原卷扫描图，错题标红 ---- */
  const explainPaperMatch = p.match(/^\/api\/paper\/([^/]+)\/explain$/);
  if (explainPaperMatch && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    if (!AR_KEY) return json(res, 503, { error: '服务端未配置模型密钥（AR_KEY）' });
    const key = cleanPaperLabel(decodeURIComponent(explainPaperMatch[1]));
    const paper = db.papers.find(x => x.uid === me.id && (String(x.id) === key || cleanPaperLabel(x.code) === key));
    if (!paper) return json(res, 404, { error: '没有这份卷子' });
    const b = await readBody(req, 4096);
    let notes = { solutions: {}, images: {} };
    try { notes = JSON.parse(fs.readFileSync(paperSolutionsFile(), 'utf8')); } catch (e) {}
    const list = paperSolutionList(notes, paper);
    const all = list.filter(s => s.question && s.question.stem).map(s => ({
      qno: String(s.qno), stem: String(s.question.stem).slice(0, 1200),
      opts: Array.isArray(s.question.opts) ? s.question.opts.slice(0, 7) : [],
      ans: String(s.question.ans || '')
    }));
    if (!all.length) return json(res, 400, { error: '这份卷子没有可解析的题目' });
    // 整卷一次生成要一两分钟，容易撞网关超时；前端可按 part/parts 分批调用
    const parts = Math.min(Math.max(Number(b.parts) || 1, 1), 30);
    const part = Math.min(Math.max(Number(b.part) || 0, 0), parts - 1);
    const per = Math.ceil(all.length / parts);
    const questions = all.slice(part * per, part * per + per);
    if (!questions.length) {
      return json(res, 200, { ok: true, paperId: paper.id, generated: 0, total: all.length, part, parts, batch: 0 });
    }
    const prompt = `你是生物竞赛阅卷老师。请为下面整份卷子的每一道题生成解析。

要求：
- 必须覆盖输入中的全部题号，不能遗漏后面的题。
- text 是 40-100 字的总解析，说明判断标准和核心知识点。
- optEx 必须恰好 4 项，按 A、B、C、D 顺序逐项说明；选项不足 4 个时仍输出 4 项，缺少项写“该项不存在”。
- 正确项说明为什么正确，错误项指出具体错因。
- 严格以给出的标准答案为准，不要修改答案。
- 只输出 JSON，不要 markdown：{"solutions":[{"qno":"1","text":"总解析","optEx":["A．…","B．…","C．…","D．…"]}]}

【题目】
${JSON.stringify(questions)}`;
    let txt;
    try { txt = await callWithRetry(prompt, { model: AI_MODEL, maxTokens: 18000 }); }
    catch (e) { return json(res, 502, { error: '整卷解析生成失败：' + e.message }); }
    let obj;
    try { obj = parseJsonLoose(txt); }
    catch (e) { return json(res, 502, { error: '模型返回的整卷解析不是合法 JSON' }); }
    const generated = Array.isArray(obj.solutions) ? obj.solutions : [];
    const byNo = new Map(generated.map(x => [String(x.qno), x]));
    let count = 0;
    const merged = list.map(s => {
      const g = byNo.get(String(s.qno));
      if (!g) return s;
      const optEx = Array.isArray(g.optEx) ? g.optEx.slice(0, 4).map(x => String(x).slice(0, 500)) : [];
      if (!String(g.text || '').trim() && optEx.length < 4) return s;
      count++;
      return Object.assign({}, s, { text: String(g.text || '').slice(0, 1200), optEx, explainedAt: Date.now() });
    });
    notes.solutions[String(paper.id)] = merged;
    if (!writePaperSolutionsFile(notes)) return json(res, 500, { error: '解析文件写入失败' });
    return json(res, 200, { ok: true, paperId: paper.id, generated: count, total: all.length, part, parts, batch: questions.length });
  }

  const explainOneMatch = p.match(/^\/api\/paper\/([^/]+)\/explain-one$/);
  if (explainOneMatch && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    if (!AR_KEY) return json(res, 503, { error: '服务端未配置模型密钥（AR_KEY）' });
    const key = cleanPaperLabel(decodeURIComponent(explainOneMatch[1]));
    const paper = db.papers.find(x => x.uid === me.id && (String(x.id) === key || cleanPaperLabel(x.code) === key));
    if (!paper) return json(res, 404, { error: '没有这份卷子' });
    const b = await readBody(req, 4096);
    const qno = String(b.qno || '').trim();
    let notes = { solutions: {}, images: {} };
    try { notes = JSON.parse(fs.readFileSync(paperSolutionsFile(), 'utf8')); } catch (e) {}
    const list = paperSolutionList(notes, paper);
    const index = list.findIndex(s => String(s.qno) === qno);
    if (index < 0 || !list[index].question || !list[index].question.stem) {
      return json(res, 404, { error: '没有找到这道题的题干' });
    }
    const s = list[index], q = s.question;
    const opts = Array.isArray(q.opts) ? q.opts : [];
    const ans = String(q.ans || '');
    const prompt = `你是生物竞赛阅卷老师。请为下面这道题生成解析。
题号：${qno}
题干：${String(q.stem).slice(0, 1600)}
选项：${opts.map((o, i) => `${'ABCD'[i]}．${o}`).join('\n')}
标准答案：${ans || '四项全错'}
要求：总解析 40-100 字；optEx 恰好 4 项，按 A、B、C、D 顺序逐项说明，正确项说明理由，错误项指出具体错因；严格以标准答案为准。只输出 JSON：
{"text":"总解析","optEx":["A．…","B．…","C．…","D．…"]}`;
    let txt;
    try { txt = await callWithRetry(prompt, { model: AI_MODEL }); }
    catch (e) { return json(res, 502, { error: '单题解析生成失败：' + e.message }); }
    let obj;
    try { obj = parseJsonLoose(txt); }
    catch (e) { return json(res, 502, { error: '模型返回的单题解析不是合法 JSON' }); }
    const optEx = Array.isArray(obj.optEx) ? obj.optEx.slice(0, 4).map(x => String(x).slice(0, 500)) : [];
    const text = String(obj.text || '').slice(0, 1200);
    if (!text && optEx.length < 4) return json(res, 502, { error: '模型没有返回完整解析' });
    list[index] = Object.assign({}, s, { text, optEx, explainedAt: Date.now() });
    notes.solutions[String(paper.id)] = list;
    if (!writePaperSolutionsFile(notes)) return json(res, 500, { error: '解析文件写入失败' });
    return json(res, 200, { ok: true, paperId: paper.id, qno, text, optEx });
  }

  const deletePaperMatch = p.match(/^\/api\/paper\/([^/]+)$/);
  if (deletePaperMatch && method === 'DELETE') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const key = cleanPaperLabel(decodeURIComponent(deletePaperMatch[1]));
    const paper = db.papers.find(x => x.uid === me.id &&
      (String(x.id) === key || cleanPaperLabel(x.code) === key));
    if (!paper) return json(res, 404, { error: '没有这份卷子' });
    const errorIds = new Set(db.errors.filter(e => e.uid === me.id && e.paper === paper.id).map(e => e.id));
    const oldErrorCount = errorIds.size;
    db.errors = db.errors.filter(e => !(e.uid === me.id && e.paper === paper.id));
    const oldBankCount = db.bank.length;
    db.bank = db.bank.filter(q => !errorIds.has(q.fromError));
    db.papers = db.papers.filter(x => x !== paper);
    try {
      const file = paperSolutionsFile();
      const notes = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (notes.solutions) {
        delete notes.solutions[String(paper.id)];
        if (!db.papers.some(x => x.uid === me.id && x.code === paper.code)) delete notes.solutions[paper.code];
      }
      if (notes.paperNames) {
        delete notes.paperNames[String(paper.id)];
        if (!db.papers.some(x => x.uid === me.id && x.code === paper.code)) delete notes.paperNames[paper.code];
      }
      if (notes.images) delete notes.images[paper.code];
      writePaperSolutionsFile(notes);
    } catch (e) { console.error('delete paper solutions:', e.message); }
    save();
    return json(res, 200, { ok: true, paperId: paper.id, deletedErrors: oldErrorCount, deletedGenerated: oldBankCount - db.bank.length });
  }

  if (p.startsWith('/api/paper/') && method === 'GET') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const code = decodeURIComponent(p.slice('/api/paper/'.length));
    let notes = { solutions: {}, images: {} };
    try { notes = JSON.parse(fs.readFileSync(paperSolutionsFile(), 'utf8')); }
    catch (e) {}
    savePaperSolutions(notes);

    const pp = db.papers.find(x => x.uid === me.id &&
      (cleanPaperLabel(x.code) === code || String(x.id) === code));
    if (!pp) return json(res, 404, { error: '没有这份卷子' });

    const wrong = db.errors.filter(e => e.uid === me.id && e.paper === pp.id &&
      !isClearlyCorrectAnswer(e.yourAns, e.stdAns))
      .map(e => ({
        id: e.id, qno: String(e.qno || ''), yourAns: e.yourAns, stdAns: e.stdAns,
        type: e.type || '', kp: e.kp, kpName: kpNameOf(e.kp), note: e.note,
        generated: e.generated || null,
        genQuestions: db.bank.filter(q => q.fromError === e.id).map(q => ({
          id: 'b' + q.id, stem: q.stem, opts: q.opts, ans: q.ans,
          ex: q.ex || '', optEx: q.optEx || []
        }))
      }));
    const wrongNos = new Set(wrong.map(e => e.qno));
    const errorByQno = new Map(wrong.map(e => [e.qno, e]));

    const sols = paperSolutionList(notes, pp).map(s => ({
      qno: String(s.qno), text: s.text || '', optEx: Array.isArray(s.optEx) ? s.optEx : [], question: s.question || null,
      wrong: wrongNos.has(String(s.qno)), error: errorByQno.get(String(s.qno)) || null
    }));
    // 解析里没覆盖到的错题也列出来
    const covered = new Set(sols.map(s => s.qno));
    wrong.forEach(e => {
      if (!covered.has(e.qno)) sols.push({
        qno: e.qno, text: '', wrong: true,
        question: { stem: e.stem || '', opts: e.opts || [], ans: e.stdAns || '', yourAns: e.yourAns || '' },
        error: e
      });
    });
    sols.sort((a, b) => Number(a.qno) - Number(b.qno));

    return json(res, 200, {
      paper: {
        id: pp.id, code: pp.code, name: paperDisplayName(pp, notes), subject: pp.subject,
        date: pp.date || '', scope: pp.scope || '',
        items: pp.items, wrong: pp.wrong, score: pp.score, max: pp.max, pct: pp.pct
      },
      solutions: sols,
      images: (notes.images[pp.code] || []).map(f => '/papers/imgs/' + f),
      wrongList: wrong
    });
  }

  /* ---- 由笔记生成题目 ---- */
  if (p === '/api/notes/books' && method === 'GET') {
    if (!me) return json(res, 401, { error: '请先登录' });
    return json(res, 200, {
      generatedAt: NOTES.generatedAt || '',
      books: (NOTES.books || []).map(b => ({
        id: b.id, name: b.name, url: b.url,
        chapters: b.chapters.map(c => ({ id: c.id, title: c.title, chars: c.chars }))
      }))
    });
  }

  if (p === '/api/notes/generate' && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    if (!AR_KEY) return json(res, 503, { error: '服务端未配置模型密钥（AR_KEY）' });
    const b = await readBody(req, 8192);
    const book = (NOTES.books || []).find(x => x.id === b.bookId);
    if (!book) return json(res, 404, { error: '没有这本书' });
    const chapter = book.chapters.find(c => c.id === b.chapterId);
    if (!chapter) return json(res, 404, { error: '没有这一章' });

    // 每次只生成一小批，前端循环调用，避免反代超时
    const want = Math.min(Math.max(Number(b.count) || 5, 1), 10);
    const part = Math.max(Number(b.part) || 0, 0);
    const parts = Math.min(Math.max(Number(b.parts) || 4, 1), 8);
    const batch = /^nb\d+$/.test(String(b.batch || '')) ? String(b.batch) : ('nb' + Date.now());

    const prepared = db.notePool.filter(x => x.bookId === book.id && x.chapterId === chapter.id);
    if (prepared.length >= want) {
      const picked = prepared.slice(0, want);
      const pickedIds = new Set(picked.map(x => x.id));
      db.notePool = db.notePool.filter(x => !pickedIds.has(x.id));
      const created = noteBankRecords(picked, {
        uid: me.id, author: me.username, batch, book: book.name,
        chapter: chapter.title, subject: NOTE_SUBJECT[book.id] || 'both'
      });
      db.bank.push(...created);
      save();
      return json(res, 200, {
        ok: true, batch, part: 0, parts: 1, count: created.length,
        prepared: true, book: book.name, chapter: chapter.title,
        questions: created.map(q => ({
          id: 'b' + q.id, k: q.kp, type: 'multi', stem: q.stem,
          opts: q.opts, ans: q.ans, ex: q.ex, optEx: q.optEx,
          subject: q.subject, source: 'note'
        }))
      });
    }

    const chunks = noteChunks(chapter.text, 4200);
    const seg = chunks[part % chunks.length] || '';
    const subject = NOTE_SUBJECT[book.id] || 'both';
    const kpList = KPS.map(k => `${k} = ${KP_NAME[k]}`).join('\n');

    const prompt = `你是全国中学生生物学联赛（CBO）的命题老师。下面是学生的笔记中「${chapter.title}」一章的内容（第 ${part + 1}/${parts} 段）。请据此出 ${want} 道不定项选择题。

【笔记内容】
${seg}
——————————————

【知识点】优先从下面这些 id 里选一个，填在每题的 kp 字段：
${kpList}
如果都不合适，用 kp_new 给一个新名称（8 字以内），并用 kp_subject 标明归属：cell / plant / both。

【出题要求】
- 只考笔记里出现过的内容，不要引入笔记之外的细节。
- 每题恰好 4 个选项（A、B、C、D），正确项 0-4 个，允许四项全错（ans 为空数组）。
- 错误项要似是而非：绝对化表述、方向颠倒、相邻概念互换、条件缺失。
- 解析 40-70 字，点明最关键的一句判据。
- 逐项解析：正确项说明"为什么对"，错误项说明"错在哪一句"，每项 30-60 字。
「A．正确。……」「B．错误。……」

只输出 JSON，不要 markdown 代码块，不要解释文字：
{"questions":[{"stem":"题干","opts":["A","B","C","D"],"ans":["A","C"],"ex":"总解析","optEx":["A．正确。…","B．错误。…","C．正确。…","D．错误。…"],"kp":"leaf","kp_new":"","kp_subject":"plant"}]}`;

    let txt;
    try { txt = await callWithRetry(prompt, { model: AI_MODEL, mockCount: want, mockTag: chapter.title }); }
    catch (err) { return json(res, 502, { error: '模型调用失败：' + err.message }); }

    let obj;
    try { obj = parseJsonLoose(txt); }
    catch (err) { return json(res, 502, { error: '模型返回的不是合法 JSON' }); }

    const qs = (Array.isArray(obj.questions) ? obj.questions : []).filter(validQuestion).slice(0, want);
    if (!qs.length) return json(res, 502, { error: '这一批没有生成有效题目' });

    const now = Date.now();
    const created = qs.map(q => {
      let kp = String(q.kp || '').trim();
      if (!KPS.includes(kp) && !db.kps.some(k => k.id === kp)) {
        const nm = String(q.kp_new || '').trim();
        kp = nm ? findOrCreateKp(nm, q.kp_subject || subject) : '';
      }
      if (!kp) kp = 'method';
      return {
        id: ++db.seq.b, uid: me.id, author: me.username,
        kp, subject: kpSubject(kp) || subject,
        stem: String(q.stem).slice(0, 600),
        opts: q.opts.map(o => String(o).slice(0, 300)),
        ans: q.ans,
        ex: String(q.ex || '').slice(0, 600),
        optEx: (Array.isArray(q.optEx) ? q.optEx : []).slice(0, 4).map(x => String(x).slice(0, 400)),
        createdAt: now, source: 'note', fromError: 0, batch,
        fromNote: { book: book.name, chapter: chapter.title }
      };
    });
    db.bank.push(...created);
    save();

    return json(res, 200, {
      ok: true, batch, part, parts, count: created.length,
      book: book.name, chapter: chapter.title,
      questions: created.map(q => ({
        id: 'b' + q.id, k: q.kp, type: 'multi', stem: q.stem,
        opts: q.opts, ans: q.ans, ex: q.ex, optEx: q.optEx,
        subject: q.subject, source: 'note'
      }))
    });
  }

  if (p.startsWith('/api/') && !me) return json(res, 401, { error: '未登录' });

  /* ---- 拍照导入 ---- */
  if (p === '/api/import' && method === 'POST') {
    const b = await readBody(req, 26 * 1024 * 1024);
    const rawFiles = Array.isArray(b.files) ? b.files : (Array.isArray(b.images) ? b.images : []);
    const files = rawFiles.filter(x => typeof x === 'string' && /^data:(image\/|application\/pdf)/.test(x));
    if (files.length < 1) return json(res, 400, { error: '请至少上传一张图片或一份 PDF' });
    if (files.length > 8) return json(res, 400, { error: '最多 8 个文件' });
    const answers = String(b.answers || '').trim().slice(0, 4000);
    if (!answers) return json(res, 400, { error: '请填写你的答案（按题号写，如 1.ABD 2.AC）' });
    if (!AR_KEY) return json(res, 503, { error: '服务端未配置模型密钥（AR_KEY）' });

    const kpList = KPS.map(k => `${k} = ${KP_NAME[k]}`).join('\n');
    const prompt = `你是全国中学生生物学联赛（CBO）的阅卷老师。用户上传了试卷（含题目与标准答案）的图片或 PDF，另外用文字给出了他自己填的答案。

请先完整读取卷子中的题号、标准答案和题目内容，再逐题对照学生答案。
必须覆盖所有题号，尤其不能在第 23 题后停止，也不能因为题目较多而只输出前面的题。

【学生填的答案（以此为准，不要改动他的作答）】
${answers}
——————————————

【知识点】优先从下面这些 id 里选一个：
${kpList}

如果现有 id 都不合适，不要硬套，改用 kp_new 字段给一个新名称（8 字以内，如"光合作用""细胞信号转导"），并用 kp_subject 标明归属：cell（细胞生物学）/ plant（植物学）/ both（跨学科）。

【输出要求】
- questions：必须列出图片中能辨认的全部题目（包括答对的题），每题包含 no、完整 stem、按顺序排列的 opts 和标准答案 ans；不要因为答对就省略题目。
- formatted：根据卷子识别出的标准答案和学生填写的答案，按题号输出全部能确定的题目。每题包含 no、yourAns、stdAns、wrong，以及完整 stem 和 opts。wrong 只有在两组答案明确不一致时才为 true。
- errors：只列 formatted 中 wrong=true 的全部题目，不设 20 题上限；每道错题必须带 no、完整 stem、opts、yourAns、stdAns。analysis 留空，解析由后续流程补充。
- stem：完整题干，尽量照录原文；opts：按题目顺序保存全部选项数组，无法辨认时填 []。
- yourAns / stdAns：字母串，如 ABD；若该项为空或四项全错，写 "无"。
- kp：上面列出的 id 之一；若都不合适则留空，并填 kp_new 与 kp_subject。
- 注意：标准答案通常在卷首的"题号/答案"表格里；选项可能到 A–G；"FFFFF"表示该项全错。
- type：错型，只能填 miss（漏选）/ extra（多选）/ both（漏+多）/ dir（方向反）/ blank（全否）/ concept（概念）之一。
- analysis：本次先留空，不要为了填写解析而省略后面的题目。
- 辨认不出的题直接跳过，绝对不要编造题目。
- total：这份卷子的总题数（看卷首题号表或最后一题编号）。
- correct：完全答对的题数（= total − 答错题数）。

只输出 JSON，不要 markdown 代码块，不要解释文字：
{"total":40,"correct":25,"questions":[{"no":"1","stem":"完整题干","opts":["选项 A","选项 B"],"ans":"AB"}],"formatted":[{"no":"1","yourAns":"AC","stdAns":"AB","wrong":true,"stem":"完整题干","opts":["选项 A","选项 B"]}],"errors":[{"no":"1","stem":"完整题干","opts":["选项 A","选项 B"],"yourAns":"AC","stdAns":"AB","analysis":""}]}`;

    // 视觉输入也使用笔记出题的同一模型；环境变量只控制是否启用视觉输入。
    const useVision = process.env.AR_USE_VISION === '1';
    let content;

    if (useVision) {
      content = [{ type: 'input_text', text: prompt }];
      files.forEach((src, i) => {
        if (src.startsWith('data:application/pdf')) {
          content.push({ type: 'input_file', filename: 'upload-' + (i + 1) + '.pdf', file_data: src });
        } else {
          content.push({ type: 'input_image', image_url: src });
        }
      });
    } else {
      let ocrText = '';
      try {
        const r = await ocrAll(files);
        if (!r.ok) {
          const why = r.err && /未安装/.test(r.err)
            ? '服务器未安装 OCR 组件（tesseract），请重新运行 install.sh 安装'
            : (r.err || '没能从文件里读出文字');
          return json(res, 502, { error: '文字识别失败：' + why });
        }
        ocrText = r.text;
      } catch (e) { return json(res, 502, { error: '文字识别失败：' + e.message }); }
      // Chat Completions 兼容层要求 messages[].content 是字符串；OCR 模式不需要多模态数组。
      content = prompt +
        '\n\n【下面是 OCR 识别出的原始文本，可能有错字、串行或漏字，请结合生物学术语自行纠正后再判断】\n' +
        '------------------------------\n' + ocrText + '\n------------------------------';
    }

    let txt;
    try {
      txt = await callWithRetry([{ role: 'user', content }], { model: AI_MODEL, maxTokens: 18000 });
    } catch (err) {
      const hint = useVision
        ? '（视觉输入调用失败，可改用文本模式：设置 AR_USE_VISION=0 后重启）'
        : '（文本模型调用失败，检查 AR_KEY 与网络）';
      return json(res, 502, { error: '识别失败：' + err.message + hint });
    }

    let obj;
    try { obj = parseJsonLoose(txt); }
    catch (e) { return json(res, 502, { error: '模型返回的不是合法 JSON' }); }

    const rawQuestions = Array.isArray(obj.questions) ? obj.questions : [];
    const questionByNo = new Map(rawQuestions.map(q => [String(q.no ?? q.qno ?? ''), q]));
    const formatted = Array.isArray(obj.formatted) ? obj.formatted.filter(x => x && x.wrong) : [];
    const raw = Array.isArray(obj.errors) && obj.errors.length ? obj.errors : formatted;
    const picked = [];
    const seen = new Set(db.errors.filter(e => e.uid === me.id && e.stem)
      .map(e => e.stem.replace(/\s/g, '').slice(0, 40)));
    for (const it of raw.slice(0, 100)) {
      const sourceQ = questionByNo.get(String(it.no ?? it.qno ?? '')) || {};
      const stem = String(it.stem || sourceQ.stem || '').trim();
      const opts = Array.isArray(it.opts) && it.opts.length ? it.opts
        : (Array.isArray(sourceQ.opts) ? sourceQ.opts : []);
      const stdAns = it.stdAns || sourceQ.ans || '';
      if (stem.length < 4) continue;
      if (isClearlyCorrectAnswer(it.yourAns, stdAns)) continue;
      const fingerprint = stem.replace(/\s/g, '').slice(0, 40);
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);
      const subj = b.subject === 'cell' ? 'cell' : 'plant';
      let kp = KPS.includes(it.kp) ? it.kp : null;
      if (!kp && it.kp_new) {
        const sub = ['cell', 'plant', 'both'].includes(it.kp_subject) ? it.kp_subject : subj;
        kp = findOrCreateKp(it.kp_new, sub);
      }
      if (!kp) kp = 'method';
      picked.push({
        id: ++db.seq.e, uid: me.id,
        qno: String(it.no || ''),
        type: ['miss','extra','both','dir','blank','concept'].includes(it.type) ? it.type : '',
        subject: subj,
        kp,
        stem: stem.slice(0, 1200),
        opts: opts.slice(0, 7).map(x => String(x).slice(0, 500)),
        yourAns: String(it.yourAns || '无').slice(0, 40),
        stdAns: String(stdAns || '无').slice(0, 40),
        note: String(it.analysis || '').slice(0, 800),
        createdAt: Date.now()
      });
    }
    if (!picked.length) return json(res, 200, {
      ok: true, added: 0, summary: null,
      error: '这些错题之前已经录过了，没有新增'
    });

    const summary = buildSummary(obj.total, picked);
    const today = new Date();
    const stamp = String(today.getMonth() + 1).padStart(2, '0') + String(today.getDate()).padStart(2, '0');
    const importBase = '导入 ' + stamp;
    const sameDayImports = db.papers.filter(x => x.uid === me.id &&
      (x.code === importBase || x.code.startsWith(importBase + '（'))).length;
    const importLabel = sameDayImports ? `${importBase}（${sameDayImports + 1}）` : importBase;
    const paper = {
      id: ++db.seq.p, uid: me.id,
      code: importLabel, name: importLabel,
      subject: b.subject === 'cell' ? 'cell' : 'plant',
      date: today.toLocaleDateString('zh-CN'),
      items: summary ? summary.total : picked.length,
      full: summary ? summary.correct : 0,
      wrong: picked.length,
      score: summary ? summary.score : null,
      max: summary ? summary.max : null,
      pct: summary ? summary.pct : 0,
      est: false, source: 'import', scope: '拍照导入 · AI 识别',
      createdAt: Date.now()
    };
    db.papers.push(paper);
    picked.forEach(e => { e.paper = paper.id; });
    db.errors.push(...picked); save();

    // 将整卷题目（不只错题）持久化到解析文件，避免卷子详情只剩答案和错因。
    const errorByNo = new Map(picked.map(e => [String(e.qno), e]));
    const importedSolutions = rawQuestions.length ? rawQuestions.map(q => {
      const qno = String(q.no ?? q.qno ?? '');
      const err = errorByNo.get(qno);
      return {
        qno,
        question: {
          stem: String(q.stem || '').slice(0, 1200),
          opts: Array.isArray(q.opts) ? q.opts.slice(0, 7).map(x => String(x).slice(0, 500)) : [],
          ans: String(q.ans || (err && err.stdAns) || '').slice(0, 40)
        },
        text: err ? err.note : ''
      };
    }).filter(s => s.qno) : picked.map(e => ({
      qno: e.qno,
      question: { stem: e.stem, opts: e.opts || [], ans: e.stdAns || '' },
      text: e.note || ''
    }));
    try {
      const solutionFile = paperSolutionsFile();
      let solutionNotes = { solutions: {}, images: {} };
      try { solutionNotes = JSON.parse(fs.readFileSync(solutionFile, 'utf8')); } catch (ignore) {}
      solutionNotes.solutions ||= {};
      solutionNotes.images ||= {};
      solutionNotes.solutions[String(paper.id)] = importedSolutions;
      if (!writePaperSolutionsFile(solutionNotes)) throw new Error('解析文件写入失败');
    } catch (e) { console.error('save imported questions:', e.message); }

    return json(res, 200, { ok: true, added: picked.length, summary, paperId: paper.id,
      errors: picked.map(e => ({
        id: e.id, kp: e.kp, kpName: kpNameOf(e.kp), qno: e.qno, type: e.type,
        stem: e.stem, yourAns: e.yourAns, stdAns: e.stdAns, note: e.note
      })) });
  }

  /* ---- 错题 ---- */
  if (p === '/api/overview' && method === 'GET') {
    const myPapers = db.papers.filter(x => x.uid === me.id).sort((a, b) => (a.id - b.id));
    const myErrors = db.errors.filter(x => x.uid === me.id);
    const byType = {}, bySub = { plant: 0, cell: 0, mix: 0 }, byMod = {}, byPaper = {};
    myErrors.forEach(e => {
      if (e.type) byType[e.type] = (byType[e.type] || 0) + 1;
      bySub[e.subject] = (bySub[e.subject] || 0) + 1;
      byMod[e.kp] = (byMod[e.kp] || 0) + 1;
      if (e.paper) byPaper[e.paper] = (byPaper[e.paper] || 0) + 1;
    });
    const items = myPapers.reduce((s2, x) => s2 + (x.items || 0), 0);
    const full = myPapers.reduce((s2, x) => s2 + (x.full || 0), 0);
    return json(res, 200, {
      papers: myPapers,
      errors: myErrors.length,
      stats: { items, full, errors: myErrors.length, byType, bySub, byMod, byPaper }
    });
  }

  if (p === '/api/errors' && method === 'GET') {
    // 每条错题带上：AI 生成的知识点总结 + 该错题生成出来的题（含逐项解析）
    const genByErr = new Map();
    db.bank.forEach(q => {
      if (!q.fromError) return;
      const arr = genByErr.get(q.fromError) || [];
      arr.push({
        id: 'b' + q.id, stem: q.stem, opts: q.opts, ans: q.ans,
        ex: q.ex || '', optEx: q.optEx || []
      });
      genByErr.set(q.fromError, arr);
    });

    const list = db.errors.filter(e => e.uid === me.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(e => {
        const pp = e.paper ? db.papers.find(x => x.id === e.paper) : null;
        return { id: e.id, subject: e.subject, kp: e.kp, kpName: kpNameOf(e.kp),
                 paper: e.paper || null, paperCode: pp ? cleanPaperLabel(pp.name || pp.code) : '', qno: e.qno || '',
                 type: e.type || '', stem: e.stem, yourAns: e.yourAns, stdAns: e.stdAns,
                 note: e.note, createdAt: e.createdAt,
                 generated: e.generated || null,
                 hasGen: !!e.generated,
                 genQuestions: genByErr.get(e.id) || [] };
      });
    return json(res, 200, { errors: list });
  }

  if (p === '/api/errors' && method === 'POST') {
    const b = await readBody(req);
    const stem = String(b.stem || '').trim();
    if (stem.length < 4) return json(res, 400, { error: '题干太短' });
    if (isClearlyCorrectAnswer(b.yourAns, b.stdAns)) {
      return json(res, 400, { error: '你的答案与标准答案一致，不需要录入错题' });
    }
    const kp = (KPS.includes(b.kp) || db.kps.some(k => k.id === b.kp)) ? b.kp : 'method';
    // 自动归卷：指定卷名/卷号时优先复用，否则归到当天的“手动录入”卷
    let paper = null;
    const paperName = cleanPaperLabel(b.paperName).slice(0, 120);
    const paperId2 = Number(b.paperId || 0);
    if (paperId2) paper = db.papers.find(x => x.id === paperId2 && x.uid === me.id) || null;
    if (!paper && paperName) {
      paper = db.papers.find(x => x.uid === me.id &&
        (cleanPaperLabel(x.name) === paperName || cleanPaperLabel(x.code) === paperName)) || null;
      if (!paper) {
        paper = {
          id: ++db.seq.p, uid: me.id, code: paperName.slice(0, 40),
          name: paperName.slice(0, 80), subject: b.subject === 'cell' ? 'cell' : 'plant',
          source: ['website', 'note'].includes(String(b.source || '')) ? String(b.source) : 'manual',
          items: 0, full: 0, wrong: 0, score: 0, max: 0, pct: 0,
          est: true, scope: '手动录入', note: '', createdAt: Date.now()
        };
        db.papers.push(paper);
      }
    }
    if (!paper) {
      const autoName = '手动录入 ' + new Date().toISOString().slice(5, 10);
      paper = db.papers.find(x => x.uid === me.id && x.name === autoName);
      if (!paper) {
        paper = {
          id: ++db.seq.p, uid: me.id, code: autoName, name: autoName,
          subject: b.subject === 'cell' ? 'cell' : 'plant',
          source: ['website', 'note'].includes(String(b.source || '')) ? String(b.source) : 'manual',
          items: 0, full: 0, wrong: 0, score: 0, max: 0, pct: 0,
          est: true, scope: '手动录入', note: '', createdAt: Date.now()
        };
        db.papers.push(paper);
      }
    }

    const e = {
      id: ++db.seq.e, uid: me.id,
      paper: paper.id,
      subject: b.subject === 'cell' ? 'cell' : 'plant',
      kp, qno: String(b.qno || '').slice(0, 30), stem: stem.slice(0, 1200),
      opts: Array.isArray(b.opts) ? b.opts.slice(0, 7).map(x => String(x).slice(0, 500)) : [],
      yourAns: String(b.yourAns || '').slice(0, 40),
      stdAns: String(b.stdAns || '').slice(0, 40),
      note: String(b.note || '').slice(0, 800),
      source: String(b.source || paper.source || 'manual').slice(0, 40),
      createdAt: Date.now()
    };
    db.errors.push(e);
    const qnoNumber = Number(e.qno);
    if (Number.isFinite(qnoNumber) && qnoNumber > 0) paper.items = Math.max(Number(paper.items) || 0, qnoNumber);
    paper.wrong = (paper.wrong || 0) + 1;
    save();
    syncErrorSolution(paper, e);
    return json(res, 200, { ok: true, id: e.id, paperId: paper.id, paperName: paper.name });
  }

  const delMatch = p.match(/^\/api\/errors\/(\d+)$/);
  if (delMatch && method === 'DELETE') {
    const id = Number(delMatch[1]);
    const idx = db.errors.findIndex(e => e.id === id && e.uid === me.id);
    if (idx < 0) return json(res, 404, { error: '没有这条错题' });
    db.errors.splice(idx, 1);
    // 连带清掉这道错题生成的练习题，避免题库里留孤儿
    db.bank = db.bank.filter(q => q.fromError !== id);
    save();
    return json(res, 200, { ok: true });
  }

  const editMatchDel = p.match(/^\/api\/errors\/(\d+)$/);

  /* 单条错题详情：题目、选项、逐项解析、总结 */
  if (editMatchDel && method === 'GET') {
    const id = Number(editMatchDel[1]);
    const e = db.errors.find(x => x.id === id && x.uid === me.id);
    if (!e) return json(res, 404, { error: '没有这条错题' });
    const pp = e.paper ? db.papers.find(x => x.id === e.paper) : null;
    const genQuestions = db.bank.filter(q => q.fromError === e.id).map(q => ({
      id: 'b' + q.id, stem: q.stem, opts: q.opts, ans: q.ans,
      ex: q.ex || '', optEx: q.optEx || []
    }));
    return json(res, 200, {
      error: {
        id: e.id, subject: e.subject, kp: e.kp, kpName: kpNameOf(e.kp),
        paper: e.paper || null, paperCode: pp ? cleanPaperLabel(pp.name || pp.code) : '', qno: e.qno || '',
        type: e.type || '', stem: e.stem, yourAns: e.yourAns, stdAns: e.stdAns,
        note: e.note, createdAt: e.createdAt,
        generated: e.generated || null, hasGen: !!e.generated,
        genQuestions
      }
    });
  }

  if (editMatchDel && method === 'PATCH') {
    const id = Number(editMatchDel[1]);
    const e = db.errors.find(x => x.id === id && x.uid === me.id);
    if (!e) return json(res, 404, { error: '没有这条错题' });
    const b = await readBody(req);
    if (typeof b.yourAns === 'string') e.yourAns = b.yourAns.slice(0, 40);
    if (typeof b.stdAns  === 'string') e.stdAns  = b.stdAns.slice(0, 40);
    if (typeof b.note    === 'string') e.note    = b.note.slice(0, 800);
    if (typeof b.stem    === 'string' && b.stem.trim().length >= 4) e.stem = b.stem.trim().slice(0, 1200);
    if (b.kp && (KPS.includes(b.kp) || db.kps.some(k => k.id === b.kp))) e.kp = b.kp;
    save();
    const paper = e.paper ? db.papers.find(x => x.id === e.paper && x.uid === me.id) : null;
    syncErrorSolution(paper, e);
    return json(res, 200, { ok: true });
  }

  /* ---- 生成 ---- */
  const genMatch = p.match(/^\/api\/generate\/(\d+)$/);
  if (genMatch && method === 'POST') {
    if (!AR_KEY) return json(res, 503, { error: '服务端未配置模型密钥（AR_KEY）' });
    const id = Number(genMatch[1]);
    const e = db.errors.find(x => x.id === id && x.uid === me.id);
    if (!e) return json(res, 404, { error: '没有这条错题' });

    const prompt = `你是全国中学生生物学联赛（CBO）的教练。学生做错了一道题，请据此生成一份知识点总结和几道针对性的新题。

【学生错题】
学科：${e.subject === 'cell' ? '细胞生物学' : '植物学'}
知识点：${kpNameOf(e.kp)}
题干：${e.stem}
学生的答案：${e.yourAns || '（未填）'}
标准答案：${e.stdAns || '（未填）'}
学生的备注：${e.note || '（无）'}

【任务】
1. 先判断他错在哪一项、属于哪类错误（漏选／多选／方向判反／概念缺失／相邻概念混淆）。
2. 写一段 120-200 字的知识点总结，直接针对这个错点，不要泛泛复述教材。
3. 列出 3-5 条必须记住的判据，每条一句话。
4. 出 3 道新的不定项选择题，用来验证他是否真的补上了这个点。

【命题要求】
- 每题恰好 4 个选项（A、B、C、D），正确项 0-4 个，允许四项全错（ans 为空数组）。
- 错误项要似是而非：绝对化表述、方向颠倒、相邻概念互换、条件缺失。
- 解析 40-70 字，点明最关键的一句判据。

【解析要求】
每题除总解析外，还要逐项写解析：正确项说明"为什么对"，错误项说明"错在哪一句"，每项 30-60 字，句式参照官方解析：
「A．正确。细胞膜可通过膜蛋白与细胞骨架连接，如 integrin、spectrin/ankyrin 体系。」
「B．错误。把"没有促进"当成"发生抑制"，两者不是一回事。」
四项必须都写，顺序对应 A、B、C、D。

只输出 JSON，不要 markdown 代码块，不要解释文字：
{"analysis":"错在哪一项、属于哪类错误","summary":"知识点总结","points":["判据1","判据2","判据3"],"questions":[{"stem":"题干","opts":["A","B","C","D"],"ans":["A","C"],"ex":"总解析","optEx":["A．正确。…","B．错误。…","C．正确。…","D．错误。…"]}]}`;

    let txt;
    try { txt = await callWithRetry(prompt, { model: AI_MODEL }); }
    catch (err) { return json(res, 502, { error: '模型调用失败：' + err.message }); }

    let obj;
    try { obj = parseJsonLoose(txt); }
    catch (err) { return json(res, 502, { error: '模型返回的不是合法 JSON' }); }

    const qs = (Array.isArray(obj.questions) ? obj.questions : []).filter(validQuestion).slice(0, 5);
    if (!qs.length) return json(res, 502, { error: '模型没有生成有效题目' });

    const now = Date.now();
    const created = qs.map(q => ({
      id: ++db.seq.b, uid: me.id, author: me.username,
      kp: e.kp, subject: e.subject,
      stem: q.stem.slice(0, 600),
      opts: q.opts.map(o => String(o).slice(0, 300)),
      ans: q.ans, ex: String(q.ex || '').slice(0, 600),
      optEx: (Array.isArray(q.optEx) ? q.optEx : []).slice(0, 4).map(x => String(x).slice(0, 400)),
      createdAt: now, source: 'ai', fromError: e.id
    }));
    db.bank.push(...created);

    e.generated = {
      analysis: String(obj.analysis || '').slice(0, 500),
      summary: String(obj.summary || '').slice(0, 1200),
      points: (Array.isArray(obj.points) ? obj.points : []).slice(0, 8).map(x => String(x).slice(0, 200)),
      questionIds: created.map(q => q.id),
      at: now
    };
    save();
    return json(res, 200, { ok: true, generated: e.generated, questions: created });
  }

  if (p === '/api/update' && method === 'POST') {
    const r = await checkUpdate(true);
    return json(res, r.ok ? 200 : 502, r);
  }

  if (p === '/api/print/pdf' && method === 'POST') {
    if (!CHROME_BIN) return json(res, 503, { error: '服务器未安装 Chromium，无法直接生成 PDF' });
    if (pdfBusy) return json(res, 429, { error: '正在生成另一份 PDF，请稍后重试' });
    pdfBusy = true;
    res.on('close', () => { pdfBusy = false; });
    const b = await readBody(req, 8192);
    const q = new URLSearchParams();
    ['mode', 'kp', 'subject', 'from', 'limit', 'per', 'batch', 'paper', 'random'].forEach(k => {
      if (b[k] != null && b[k] !== '') q.set(k, String(b[k]));
    });
    if (b.ans) q.set('ans', '1');
    q.set('pdf', '1');
    q.set('t', PDF_TOKEN);

    const target = `http://127.0.0.1:${PORT}/print.html?${q.toString()}`;
    const out = path.join(os.tmpdir(), 'print-' + Date.now() + '-' + process.pid + '.pdf');
    try {
      await sh(CHROME_BIN, [
        '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
        '--disable-dev-shm-usage', '--hide-scrollbars',
        '--print-to-pdf-no-header', '--virtual-time-budget=10000',
        '--print-to-pdf=' + out, target
      ], 90000);
      if (!fs.existsSync(out)) throw new Error('没有生成文件');
      const buf = fs.readFileSync(out);
      if (buf.length < 1000) throw new Error('生成的文件异常');
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="practice.pdf"',
        'Content-Length': buf.length
      });
      return res.end(buf);
    } catch (e) {
      return json(res, 502, { error: '生成 PDF 失败：' + e.message });
    } finally {
      try { if (fs.existsSync(out)) fs.unlinkSync(out); } catch (e) {}
    }
  }

  if (p === '/api/print/answers/pdf' && (method === 'POST' || method === 'GET')) {
    if (!CHROME_BIN) return json(res, 503, { error: '服务器未安装 Chromium，无法直接生成 PDF' });
    if (pdfBusy) return json(res, 429, { error: '正在生成另一份 PDF，请稍后重试' });
    pdfBusy = true;
    res.on('close', () => { pdfBusy = false; });
    const b = method === 'GET'
      ? Object.fromEntries(url.searchParams.entries())
      : await readBody(req, 8192);
    const q = new URLSearchParams();
    ['kp', 'subject', 'from', 'limit', 'batch', 'paper', 'random'].forEach(k => {
      if (b[k] != null && b[k] !== '') q.set(k, String(b[k]));
    });
    q.set('mode', 'answers');
    q.set('pdf', '1');
    q.set('t', PDF_TOKEN);

    const target = `http://127.0.0.1:${PORT}/print.html?${q.toString()}`;
    const out = path.join(os.tmpdir(), 'answers-' + Date.now() + '-' + process.pid + '.pdf');
    try {
      await sh(CHROME_BIN, [
        '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
        '--disable-dev-shm-usage', '--hide-scrollbars',
        '--print-to-pdf-no-header', '--virtual-time-budget=10000',
        '--print-to-pdf=' + out, target
      ], 90000);
      if (!fs.existsSync(out)) throw new Error('没有生成文件');
      const buf = fs.readFileSync(out);
      if (buf.length < 1000) throw new Error('生成的文件异常');
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="answers.pdf"',
        'Content-Length': buf.length
      });
      return res.end(buf);
    } catch (e) {
      return json(res, 502, { error: '生成答案解析 PDF 失败：' + e.message });
    } finally {
      try { if (fs.existsSync(out)) fs.unlinkSync(out); } catch (e) {}
    }
  }

  /* 从备份恢复：只追加没有的数据，按内容指纹去重，绝不覆盖现有记录 */
  if (p === '/api/import-backup' && method === 'POST') {
    if (!me) return json(res, 401, { error: '未登录' });
    const b = await readBody(req, 30 * 1024 * 1024);
    let data;
    try {
      data = typeof b.data === 'string' ? JSON.parse(b.data) : b.data;
    } catch (e) { return json(res, 400, { error: '备份文件不是合法 JSON' }); }
    if (!data || typeof data !== 'object') return json(res, 400, { error: '备份格式不对' });
    const counts = ['papers', 'errors', 'bank', 'customKps'].map(k =>
      Array.isArray(data[k]) ? data[k].length : 0);
    if (counts.some(n => n > 5000)) return json(res, 400, { error: '备份文件条目过多，最多 5000 条/类' });

    const added = { papers: 0, errors: 0, bank: 0, kps: 0 };
    const now = Date.now();

    // 自定义知识点：按名字匹配，避免重复
    const kpMap = {};
    for (const k of (Array.isArray(data.customKps) ? data.customKps : []).filter(x => x && typeof x === 'object')) {
      const name = String(k.name || '').trim().slice(0, 20);
      if (name.length < 2) continue;
      const hit = db.kps.find(x => x.name === name);
      if (hit) { kpMap[k.id] = hit.id; continue; }
      const id = 'k' + (++db.seq.k);
      db.kps.push({ id, name, builtin: false, subject: k.subject || 'both', createdAt: now });
      kpMap[k.id] = id;
      added.kps++;
    }

    // 卷：按 code 去重；保留原 code 便于和错题对应
    const paperMap = {};
    for (const pp of (Array.isArray(data.papers) ? data.papers : []).filter(x => x && typeof x === 'object')) {
      const code = cleanPaperLabel(pp.code || '').slice(0, 40);
      if (!code) continue;
      const hit = db.papers.find(x => x.uid === me.id && x.code === code);
      if (hit) { paperMap[pp.id] = hit.id; continue; }
      const id = ++db.seq.p;
      db.papers.push({
        id, uid: me.id, code,
        name: cleanPaperLabel(pp.name || pp.code || '').slice(0, 120),
        subject: pp.subject || '', date: pp.date || '', items: pp.items || 0,
        wrong: pp.wrong || 0, score: pp.score ?? null, max: pp.max ?? null,
        pct: pp.pct ?? null, est: !!pp.est, scope: pp.scope || '',
        createdAt: pp.createdAt || now
      });
      paperMap[pp.id] = id;
      added.papers++;
    }

    // 错题：卷码 + 题号 + 你的答案 + 标准答案 作为指纹
    for (const e of (Array.isArray(data.errors) ? data.errors : []).filter(x => x && typeof x === 'object')) {
      const qno = String(e.qno || '').trim().slice(0, 20);
      const yourAns = String(e.yourAns || '').slice(0, 40);
      const stdAns = String(e.stdAns || '').slice(0, 40);
      const code = cleanPaperLabel(e.paperCode || '').slice(0, 40);
      const pid = paperMap[e.paper] || (code
        ? (db.papers.find(x => x.uid === me.id && x.code === code) || {}).id
        : 0) || 0;
      const stem = String(e.stem || '').slice(0, 1200);
      // 空壳记录不恢复：至少要有题干，或题号+答案
      if (stem.length < 2 && !(qno && (yourAns || stdAns))) continue;
      const fp = x => String(x.stem || '').slice(0, 60);
      const dup = db.errors.some(x => x.uid === me.id && String(x.qno) === qno &&
        String(x.yourAns || '') === yourAns && String(x.stdAns || '') === stdAns &&
        x.paper === pid && fp(x) === fp({ stem }));
      if (dup) continue;
      const newErrId = ++db.seq.e;
      db.errors.push({
        id: newErrId, uid: me.id, paper: pid || null, qno,
        subject: e.subject || '', kp: kpMap[e.kp] || (KPS.includes(e.kp) ? e.kp : 'method'),
        stem,
        yourAns, stdAns, type: e.type || '',
        note: String(e.note || '').slice(0, 800),
        generated: e.generated || null,
        createdAt: e.createdAt || now
      });
      // 该错题的 AI 练习题也一并恢复，并重新挂到新 id 上
      if (e.generated && Array.isArray(e.genQuestions)) {
        for (const gq of e.genQuestions) {
          const gs = String(gq.stem || '').trim().slice(0, 600);
          if (gs.length < 4) continue;
          db.bank.push({
            id: ++db.seq.b, uid: me.id, author: me.username,
            kp: kpMap[e.kp] || (KPS.includes(e.kp) ? e.kp : 'method'),
            subject: e.subject || '', stem: gs,
            opts: (gq.opts || []).slice(0, 4).map(o => String(o).slice(0, 300)),
            ans: (gq.ans || []).filter(a => 'ABCD'.includes(a)),
            ex: String(gq.ex || '').slice(0, 600),
            optEx: (gq.optEx || []).slice(0, 4).map(x => String(x).slice(0, 400)),
            createdAt: e.createdAt || now, source: 'restored', fromError: newErrId
          });
          added.bank++;
        }
      }
      added.errors++;
    }

    // 题库题：题干前 60 字 + 选项首项 作为指纹
    for (const q of (Array.isArray(data.bank) ? data.bank : []).filter(x => x && typeof x === 'object')) {
      const stem = String(q.stem || '').trim().slice(0, 600);
      if (stem.length < 4) continue;
      const key = stem.slice(0, 60);
      const opt0 = String((q.opts || [])[0] || '').slice(0, 30);
      if (db.bank.some(x => String(x.stem || '').slice(0, 60) === key &&
          String((x.opts || [])[0] || '').slice(0, 30) === opt0)) continue;
      db.bank.push({
        id: ++db.seq.b, uid: me.id, author: me.username,
        kp: kpMap[q.kp] || (KPS.includes(q.kp) ? q.kp : 'method'),
        subject: q.subject || '', stem,
        opts: (q.opts || []).slice(0, 4).map(o => String(o).slice(0, 300)),
        ans: (q.ans || []).filter(a => 'ABCD'.includes(a)),
        ex: String(q.ex || '').slice(0, 600),
        optEx: (q.optEx || []).slice(0, 4).map(x => String(x).slice(0, 400)),
        createdAt: q.createdAt || now,
        source: q.source || 'restored', fromError: 0
      });
      added.bank++;
    }

    save();
    return json(res, 200, { ok: true, added });
  }

  if (p === '/api/export' && method === 'GET') {
    const data = {
      exportedAt: new Date().toISOString(),
      user: { id: me.id, username: me.username },
      papers: db.papers.filter(x => x.uid === me.id),
      errors: db.errors.filter(x => x.uid === me.id).map(e => Object.assign({}, e, {
        // 顺带带上该错题生成的题目，恢复后解析和练习不丢
        genQuestions: db.bank.filter(q => q.fromError === e.id).map(q => ({
          stem: q.stem, opts: q.opts, ans: q.ans, ex: q.ex || '', optEx: q.optEx || []
        }))
      })),
      bank: db.bank.filter(x => x.uid === me.id),
      attempts: db.attempts.filter(x => x.uid === me.id),
      customKps: db.kps.filter(k => !k.builtin)
    };
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="bio-review.json"; filename*=UTF-8\'\'' + encodeURIComponent('bio-review-' + me.username + '.json')
    });
    return res.end(JSON.stringify(data, null, 2));
  }

  if (p === '/api/attempts' && method === 'POST') {
    const b = await readBody(req, 4096);
    const total = Math.max(1, Math.min(200, Number(b.total) || 1));
    const score = Math.max(0, Math.min(total * 2, Number(b.score) || 0));
    const rec = {
      id: ++db.seq.a, uid: me.id,
      title: String(b.title || '练习').slice(0, 60),
      kp: String(b.kp || '').slice(0, 30),
      total, score,
      correct: Math.max(0, Math.min(total, Number(b.correct) || 0)),
      createdAt: Date.now()
    };
    db.attempts.push(rec); save();
    return json(res, 200, { ok: true, id: rec.id });
  }

  if (p === '/api/attempts' && method === 'GET') {
    const list = db.attempts.filter(a => a.uid === me.id)
      .sort((x, y) => y.createdAt - x.createdAt).slice(0, 30);
    const sum = list.reduce((m, a) => {
      m.score += a.score; m.max += a.total * 2; m.sets++;
      return m;
    }, { score: 0, max: 0, sets: 0 });
    return json(res, 200, {
      attempts: list,
      summary: {
        sets: sum.sets,
        avg: sum.max ? Math.round(sum.score / sum.max * 1000) / 10 : 0,
        totalQ: list.reduce((m, a) => m + a.total, 0)
      }
    });
  }

  if (p === '/api/summaries' && method === 'GET') {
    const list = db.errors.filter(e => e.uid === me.id && e.generated)
      .sort((a, b) => b.generated.at - a.generated.at)
      .map(e => ({ id: e.id, kp: e.kp, kpName: kpNameOf(e.kp), stem: e.stem, generated: e.generated }));
    return json(res, 200, { summaries: list });
  }

  /* ---- 共享题库 ---- */
  if (p === '/api/meta' && method === 'GET') {
    const counts = {};
    db.bank.forEach(q => { counts[q.kp] = (counts[q.kp] || 0) + 1; });
    return json(res, 200, { kps: db.kps.map(k => ({
      id: k.id, name: k.name, builtin: !!k.builtin,
      subject: k.subject || 'both', bank: counts[k.id] || 0
    })) });
  }

  return json(res, 404, { error: 'no such api' });
}

/* ---------------- 启动 ---------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  // 基础安全头
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  try {
    /* ---- 访问密码闸门 ---- */
    const isLocal = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    const pdfBypass = isLocal && url.searchParams.get('t') === PDF_TOKEN;

    if (GATE_PASS && !pdfBypass) {
      if (url.pathname === '/api/gate' && req.method === 'POST') {
        const ip = clientIp(req);
        const rec = gateFails.get(ip);
        if (rec && rec.n >= 8 && rec.until > Date.now()) {
          return json(res, 429, { error: '尝试次数过多，请 10 分钟后再试' });
        }
        const b = await readBody(req, 4096);
        if (String(b.pass || '') !== GATE_PASS) {
          const cur = rec && rec.until > Date.now() ? rec : { n: 0, until: Date.now() + 10 * 60 * 1000 };
          cur.n++;
          gateFails.set(ip, cur);
          return json(res, 401, { error: '密码不正确' });
        }
        gateFails.delete(ip);
        return json(res, 200, { ok: true }, {
          'Set-Cookie': `gate=${GATE_TOKEN}; Path=/; HttpOnly; Max-Age=2592000; SameSite=Lax${cookieSecure(req)}`
        });
      }
      if (url.pathname === '/gate') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(gatePage());
      }
      const passed = parseCookies(req).gate === GATE_TOKEN;
      if (!passed) {
        if (url.pathname.startsWith('/api/')) return json(res, 401, { error: '需要访问密码' });
        if (!url.pathname.startsWith('/assets/')) {
          res.writeHead(302, { Location: '/gate' });
          return res.end();
        }
      }
    }

    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end('method not allowed'); }
    return serveStatic(req, res, decodeURIComponent(url.pathname), url.search);
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: e.message });
    else res.end();
  }
});

/* 老库里种子卷被写入了迁移时刻，这里清掉，让“导入时间”只反映真实导入 */
function cleanSeedTimes() {
  let n = 0;
  db.papers.forEach(p => {
    if (p.createdAt && (!p.scope || !/导入|手动录入/.test(p.scope))) {
      delete p.createdAt; n++;
    }
  });
  if (n) { save(); console.log('[clean] seed papers createdAt cleared:', n); }
}
function repairCorrectErrorRecords() {
  const removed = db.errors.filter(e => isClearlyCorrectAnswer(e.yourAns, e.stdAns));
  if (!removed.length) return;
  const affected = new Set(removed.map(e => e.paper).filter(Boolean));
  db.errors = db.errors.filter(e => !isClearlyCorrectAnswer(e.yourAns, e.stdAns));
  affected.forEach(pid => {
    const paper = db.papers.find(p => p.id === pid);
    if (!paper || !Number(paper.items)) return;
    const errors = db.errors.filter(e => e.paper === pid);
    const got = (Number(paper.items) - errors.length) * 2 +
      errors.reduce((sum, e) => sum + scoreQuestion(e.yourAns, e.stdAns).score, 0);
    paper.wrong = errors.length;
    paper.full = Math.max(0, Number(paper.items) - errors.length);
    paper.max = Number(paper.items) * 2;
    paper.score = Math.round(got * 10) / 10;
    paper.pct = paper.max ? Math.round(got / paper.max * 1000) / 10 : 0;
  });
  save();
  console.log('[repair] removed correct error records:', removed.length);
}
cleanSeedTimes();
migrateSeed();
repairCorrectErrorRecords();
snapshot();
setInterval(snapshot, 6 * 60 * 60 * 1000);
if (NOTE_PREGEN_ENABLED) {
  console.log('note pre-generation enabled:', 'every', NOTE_PREGEN_INTERVAL, 'ms, target', NOTE_PREGEN_COUNT, 'per chapter');
  setTimeout(() => { runHourlyAIJobs(); }, 15000);
  setInterval(() => { runHourlyAIJobs(); }, NOTE_PREGEN_INTERVAL);
}
setInterval(() => {
  const now = Date.now();
  const cutoff = now - 2 * 60 * 60 * 1000;
  for (const [code, room] of rooms) {
    if ((room.lastActiveAt || room.createdAt) < cutoff) rooms.delete(code);
  }
  // 限流 Map 只增不减，定期清掉过期的，避免长期运行内存缓慢上涨
  for (const m of [loginFails, gateFails, explainFails]) {
    for (const [k, r] of m) {
      if ((r.until && r.until <= now) || (r.since && now - r.since > 2 * 60 * 60 * 1000)) m.delete(k);
    }
  }
}, 10 * 60 * 1000);

function flushDb() { save(); }
process.on('SIGTERM', () => { flushDb(); server.close(() => process.exit(0)); });
process.on('SIGINT',  () => { flushDb(); server.close(() => process.exit(0)); });

if (AUTO_UPDATE) {
  setTimeout(() => { checkUpdate(false); }, 60 * 1000);
  setInterval(() => { checkUpdate(false); }, 5 * 60 * 1000);
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`bio-review listening on 127.0.0.1:${PORT}  users=${db.users.length} bank=${db.bank.length}`);
});
