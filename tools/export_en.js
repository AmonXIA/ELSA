// 从 js/data-listen.js + js/data-listen-sentzh.js 导出音频生成所需数据 -> tools/listen_articles.json
// 原版 100 篇音频已存在，gen_audio.py 会跳过；新增 101+ 篇沿用同一 Ana 童声流水线。
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, 'js', f), 'utf8');
const obj = (src, name) => {
  const m = src.match(new RegExp('(?:const|var)\\s+' + name + '\\s*=\\s*(\\{[\\s\\S]*?\\}|\\[[\\s\\S]*?\\])\\s*;'));
  if (!m) throw new Error('not found: ' + name);
  return JSON.parse(m[1]);
};
const all = eval('(' + read('data-listen.js').replace(/^\/\*[\s\S]*?\*\/\s*const LISTEN_ARTICLES\s*=/, '').replace(/;\s*$/, '') + ')');
const zhSrc = read('data-listen-sentzh.js');
const sentZh = obj(zhSrc, 'LISTEN_SENT_ZH');
const merges = obj(zhSrc, 'LISTEN_SENT_MERGE');
const sents = (en, n) => {
  let arr = (String(en).match(/[^.!?]+[.!?]*/g) || []).map(s => s.trim()).filter(s => s.length > 1);
  const m = merges[String(n)];
  if (m) arr = arr.slice(0, m[0]).concat([arr.slice(m[0], m[1] + 1).join(' ')]).concat(arr.slice(m[1] + 1));
  return arr;
};
for (let i = 0; i < all.length; i++) {
  const a = all[i];
  if (a.n !== i + 1) throw new Error('order broken at ' + i);
  if (!a.img || !fs.existsSync(path.join(root, a.img))) throw new Error('missing book image: ' + a.img);
  const zh = sentZh[String(a.n)];
  const en = sents(a.en, a.n);
  if (!Array.isArray(zh) || zh.length !== en.length) {
    throw new Error('#' + a.n + ' 逐句中译数量 ' + (zh || []).length + ' ≠ 英文句数 ' + en.length);
  }
}
const out = all.map(a => ({
  n: a.n,
  title: a.title,
  img: a.img,
  en: a.en,
  zh: a.zh,
  sentZh: sentZh[String(a.n)]
}));
fs.writeFileSync(path.join(__dirname, 'listen_articles.json'), JSON.stringify(out));
console.log('ok, ' + out.length + ' articles exported with sentence-level Chinese');
