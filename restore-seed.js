#!/usr/bin/env node
/* ===========================================================
   从 seed.json 恢复内置错题到指定账号
   用法：
     node restore-seed.js                # 恢复到 Yu1
     node restore-seed.js --user Yu1     # 指定账号
     node restore-seed.js --dry-run      # 只报告，不写入
   按「卷号 + 题号」去重，已存在的不会重复导入。
   =========================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const userArgIdx = args.indexOf('--user');
const USERNAME = (userArgIdx >= 0 ? args[userArgIdx + 1] : process.env.SEED_USER) || 'Yu1';
const PASSWORD = process.env.SEED_PASS || 'yu1bio2026';

function hashPwd(pwd, salt) {
  return crypto.scryptSync(pwd, salt, 64).toString('hex');
}

if (!fs.existsSync(DB_FILE)) {
  console.error('找不到数据库：' + DB_FILE);
  process.exit(1);
}
if (!fs.existsSync(path.join(ROOT, 'seed.json'))) {
  console.error('找不到 seed.json');
  process.exit(1);
}

const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'seed.json'), 'utf8'));

['users', 'papers', 'errors', 'bank', 'kps', 'attempts'].forEach(k => {
  if (!Array.isArray(db[k])) db[k] = [];
});
if (!db.seq || typeof db.seq !== 'object') db.seq = {};
['u', 'e', 'b', 'k', 'p', 'a'].forEach(k => {
  if (!Number.isFinite(db.seq[k])) db.seq[k] = 0;
});
function bumpSeq() {
  const map = { u: 'users', p: 'papers', e: 'errors', b: 'bank', a: 'attempts' };
  Object.keys(map).forEach(k => {
    const max = db[map[k]].reduce((m, x) => Math.max(m, Number(x && x.id) || 0), 0);
    if (db.seq[k] < max) db.seq[k] = max;
  });
}
bumpSeq();

/* 找账号，没有就建 */
let user = db.users.find(u => u.username.toLowerCase() === USERNAME.toLowerCase());
let createdUser = false;
if (!user) {
  const salt = crypto.randomBytes(16).toString('hex');
  user = {
    id: ++db.seq.u, username: USERNAME, salt,
    hash: hashPwd(PASSWORD, salt), createdAt: Date.now()
  };
  db.users.push(user);
  createdUser = true;
}

/* 卷：按 code 去重 */
const paperIdByCode = {};
let newPapers = 0;
(seed.papers || []).forEach(p => {
  let rec = db.papers.find(x => x.uid === user.id && x.code === p.code);
  if (!rec) {
    rec = Object.assign({}, p, { id: ++db.seq.p, uid: user.id, createdAt: Date.now() });
    db.papers.push(rec);
    newPapers++;
  }
  paperIdByCode[p.srcId || p.code] = rec.id;
});

/* 错题：按 卷号+题号 去重；无卷号的按题干指纹 */
const existing = new Set();
db.errors.filter(e => e.uid === user.id).forEach(e => {
  if (e.paper && e.qno) existing.add('p' + e.paper + ':q' + e.qno);
  else if (e.stem) existing.add('s' + e.stem.replace(/\s/g, '').slice(0, 30));
});

let newErrors = 0, skipped = 0;
(seed.errors || []).forEach(e => {
  const pid = paperIdByCode[e.srcId] || paperIdByCode[e.paperCode] || null;
  const key = (pid && e.qno) ? ('p' + pid + ':q' + e.qno) : ('s' + String(e.qno || ''));
  if (existing.has(key)) { skipped++; return; }
  existing.add(key);
  db.errors.push({
    id: ++db.seq.e, uid: user.id,
    paper: pid, qno: e.qno, subject: e.subject || 'plant',
    kp: e.kp || 'method', stem: '',
    yourAns: e.yourAns || '', stdAns: e.stdAns || '',
    type: e.type || '', note: e.note || '', createdAt: Date.now()
  });
  newErrors++;
});

/* 修复：已存在但 paper 为空的错题，按 题号+答案 反查所属卷 */
let relinked = 0;
if (!dryRun) {
  const mine = db.errors.filter(e => e.uid === user.id && !e.paper);
  mine.forEach(e => {
    const hit = (seed.errors || []).find(x =>
      String(x.qno) === String(e.qno) &&
      String(x.yourAns) === String(e.yourAns) &&
      String(x.stdAns) === String(e.stdAns));
    if (hit) {
      const pid = paperIdByCode[hit.srcId] || paperIdByCode[hit.paperCode];
      if (pid) { e.paper = pid; relinked++; }
    }
  });
}

console.log('账号：' + user.username + (createdUser ? '（新建，密码 ' + PASSWORD + '）' : '（已存在）'));
console.log('卷：新增 ' + newPapers + ' 份，已有 ' + (db.papers.filter(p => p.uid === user.id).length - newPapers) + ' 份');
console.log('错题：新增 ' + newErrors + ' 条，跳过重复 ' + skipped + ' 条');
if (relinked) console.log('已为 ' + relinked + ' 条旧错题补上所属卷');
console.log('当前该账号错题总数：' + db.errors.filter(e => e.uid === user.id).length);

if (dryRun) {
  console.log('\n--dry-run：未写入任何数据');
  process.exit(0);
}

if (fs.existsSync(DB_FILE)) {
  fs.copyFileSync(DB_FILE, DB_FILE + '.before-restore');
}
fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db));
fs.renameSync(DB_FILE + '.tmp', DB_FILE);
console.log('\n已写入。原文件备份在 db.json.before-restore');
console.log('如果服务正在运行，请重启：systemctl restart bio-review');
