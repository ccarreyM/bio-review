#!/usr/bin/env node
/* 同步飞书笔记 → notes/notes.json
 *
 * 用法：
 *   FEISHU_APP_ID=cli_xxx FEISHU_APP_SECRET=xxx FEISHU_FOLDER_TOKEN=fldcnxxx \
 *   node sync-notes.js
 *
 * 前置条件（飞书开放平台）：
 *   1. 建一个企业自建应用，开通权限：
 *        drive:drive:readonly    查看云空间文件
 *        docx:document:readonly  读取文档内容
 *   2. 把「我的文件夹」整个共享给这个应用（添加协作者 → 应用 → 可阅读），
 *      或逐本书添加。否则会返回 permission denied。
 *   3. FEISHU_FOLDER_TOKEN 是文件夹链接里 /drive/folder/<token> 的那一段。
 *
 * 不带参数时只做干跑：列出能读到的书和章节数，不写文件。
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

const APP_ID = process.env.FEISHU_APP_ID || '';
const APP_SECRET = process.env.FEISHU_APP_SECRET || '';
const FOLDER = process.env.FEISHU_FOLDER_TOKEN || '';
const DRY = process.argv.includes('--dry');

const HOST = 'open.feishu.cn';

function req(method, p, body, token) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : '';
    const headers = { 'Content-Type': 'application/json; charset=utf-8' };
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
    if (token) headers['Authorization'] = 'Bearer ' + token;
    const r = https.request({ hostname: HOST, path: p, method, headers, timeout: 60000 }, res => {
      let s = '';
      res.on('data', d => s += d);
      res.on('end', () => {
        let j;
        try { j = JSON.parse(s); } catch (e) { return reject(new Error('返回不是 JSON: ' + s.slice(0, 200))); }
        if (j.code !== 0) return reject(new Error(`飞书接口 ${p} 返回 code=${j.code} ${j.msg || ''}`));
        resolve(j.data || j);
      });
    });
    r.on('error', reject);
    r.on('timeout', () => r.destroy(new Error('请求超时')));
    if (payload) r.write(payload);
    r.end();
  });
}

async function token() {
  const d = await req('POST', '/open-apis/auth/v3/tenant_access_token/internal', {
    app_id: APP_ID, app_secret: APP_SECRET
  });
  return d.tenant_access_token;
}

async function listFiles(tk, folderToken) {
  const out = [];
  let pageToken = '';
  for (let i = 0; i < 20; i++) {
    const q = folderToken ? `&folder_token=${encodeURIComponent(folderToken)}` : '';
    const pt = pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : '';
    const d = await req('GET', `/open-apis/drive/v1/files?page_size=200${q}${pt}`, null, tk);
    (d.files || []).forEach(f => out.push(f));
    if (!d.has_more || !d.next_page_token) break;
    pageToken = d.next_page_token;
  }
  return out;
}

async function rawContent(tk, docId) {
  const d = await req('GET', `/open-apis/docx/v1/documents/${docId}/raw_content?lang=0`, null, tk);
  return d.content || '';
}

function clean(text) {
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  text = text.replace(/<callout[^>]*>([\s\S]*?)<\/callout>/g,
    (m, inner) => inner.replace(/^#{1,6}\s+/gm, ''));
  text = text.replace(/<\/?callout[^>]*>/g, '');
  text = text.replace(/<title>[\s\S]*?<\/title>/g, '');
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

function splitChapters(md) {
  const out = [];
  let cur = null;
  for (const ln of md.split('\n')) {
    if (/^#\s+\S/.test(ln)) {
      if (cur) out.push(cur);
      cur = { title: ln.slice(1).trim().replace(/^\*+|\*+$/g, '').trim(), lines: [] };
    } else if (cur) cur.lines.push(ln);
  }
  if (cur) out.push(cur);
  return out;
}

const SUBJECT = (name) => /细胞/.test(name) ? 'cell' : /植物/.test(name) ? 'plant' : 'both';
const ID = (name) => /细胞/.test(name) ? 'cell' : /植物/.test(name) ? 'plant' : /普通/.test(name) ? 'general' : 'notes';

(async () => {
  if (!APP_ID || !APP_SECRET) {
    console.error('缺少 FEISHU_APP_ID / FEISHU_APP_SECRET');
    process.exit(1);
  }
  if (!FOLDER) {
    console.error('缺少 FEISHU_FOLDER_TOKEN（文件夹链接里 /drive/folder/ 后面那段）');
    process.exit(1);
  }

  const tk = await token();
  const files = await listFiles(tk, FOLDER);
  const docs = files.filter(f => f.type === 'docx');
  console.log('文件夹里找到', docs.length, '篇文档');

  const books = [];
  for (const f of docs) {
    process.stdout.write('  读取 ' + f.name + ' … ');
    let text = '';
    try {
      text = clean(await rawContent(tk, f.token));
    } catch (e) {
      console.log('失败：' + e.message);
      continue;
    }
    const bid = ID(f.name);
    const chapters = [];
    splitChapters(text).forEach((ch, i) => {
      const body = ch.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
      if (body.length < 120) return;
      chapters.push({ id: `${bid}-${i + 1}`, title: ch.title, chars: body.length, text: body });
    });
    console.log(chapters.length + ' 章, ' + text.length + ' 字');
    books.push({
      id: bid, name: f.name.replace(/\s*副本$/, ''), token: f.token,
      url: (f.url || ''), subject: SUBJECT(f.name), chapters
    });
  }

  const data = { generatedAt: new Date().toISOString(), books };
  const outPath = path.join(__dirname, 'notes', 'notes.json');
  const json = JSON.stringify(data, null, 0);
  console.log('合计', books.reduce((n, b) => n + b.chapters.length, 0), '章，',
    Math.round(Buffer.byteLength(json) / 1024), 'KB');

  if (DRY) { console.log('（干跑，未写入）'); return; }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, json);
  console.log('已写入', outPath);
})().catch(e => {
  console.error('同步失败：' + e.message);
  process.exit(1);
});
