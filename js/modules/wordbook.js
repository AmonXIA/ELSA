/* ===== 英语练习 · 点词查译 / 发音 / 单词本 =====
   只作用于孩子端英语题干、选项、阅读材料与绘本英文句子；
   不碰小狐狸答疑抽屉、不改判题逻辑、不碰绘本跟读的原版童声音频。 */
(function () {
  'use strict';

  var DICT = window.WORD_DICT || {};
  var KEY = 'wordbook_v1', AI_KEY = 'wordbook_ai_v1';
  var AREA = '#page-module,#page-listen,#page-calc,#page-paper,#page-think,#page-read,#page-sport,#page-chore,#page-dashboard,.tf-wrap,#tf-stage';
  var SKIP = 'script,style,input,textarea,select,[contenteditable="true"],.wb-w,.wb-pop,.wb-panel,#tutor-drawer,#wordbook-fab,.art-icon,code,pre,.no-wordtap';
  var WORD_RE = /[A-Za-z]+(?:'[A-Za-z]+)?/g;
  var IRREGULAR = {
    went: 'go', gone: 'go', children: 'child', feet: 'foot', teeth: 'tooth', men: 'man', women: 'woman',
    was: 'be', were: 'be', been: 'be', is: 'be', are: 'be', am: 'be', has: 'have', had: 'have',
    does: 'do', did: 'do', done: 'do', said: 'say', got: 'get', made: 'make', took: 'take',
    gave: 'give', saw: 'see', came: 'come', knew: 'know', thought: 'think', bought: 'buy',
    brought: 'bring', found: 'find', felt: 'feel', left: 'leave', kept: 'keep', told: 'tell',
    became: 'become', began: 'begin', ran: 'run', ate: 'eat', drank: 'drink', slept: 'sleep',
    wrote: 'write', built: 'build', won: 'win', lost: 'lose', sent: 'send', spent: 'spend',
    stood: 'stand', taught: 'teach', caught: 'catch', better: 'good', best: 'good', worse: 'bad', worst: 'bad'
  };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(m) { try { if (typeof window.toast === 'function') window.toast(m); } catch (e) {} }
  function bookKey() { try { return window.pk ? window.pk(KEY) : KEY; } catch (e) { return KEY; } }
  function loadBook() {
    try { var a = JSON.parse(localStorage.getItem(bookKey()) || '[]'); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function saveBook(a) { try { localStorage.setItem(bookKey(), JSON.stringify(a)); } catch (e) {} }
  function aiCache() {
    try { return JSON.parse(localStorage.getItem(AI_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function aiSave(word, t) {
    try { var c = aiCache(); c[word] = t; localStorage.setItem(AI_KEY, JSON.stringify(c)); } catch (e) {}
  }

  /* ---------- 查词：内置词典 → 词形还原 → 设备缓存的 AI 释义 ---------- */
  function lemmaTries(w) {
    var t = [];
    if (/ies$/.test(w)) t.push(w.slice(0, -3) + 'y');
    if (/(ches|shes|sses|xes|zes)$/.test(w)) t.push(w.slice(0, -2));
    if (/s$/.test(w) && !/(ss|us|is)$/.test(w)) t.push(w.slice(0, -1));
    if (/ing$/.test(w)) { t.push(w.slice(0, -3)); t.push(w.slice(0, -3) + 'e'); t.push(w.slice(0, -4)); }
    if (/ed$/.test(w)) { t.push(w.slice(0, -2)); t.push(w.slice(0, -1)); t.push(w.slice(0, -3) + 'y'); }
    if (/ly$/.test(w)) t.push(w.slice(0, -2));
    if (/er$/.test(w)) t.push(w.slice(0, -2));
    if (/est$/.test(w)) t.push(w.slice(0, -3));
    if (IRREGULAR[w]) t.push(IRREGULAR[w]);
    return t;
  }
  function lookup(word) {
    var w = String(word || '').toLowerCase().replace(/[^a-z']/g, '');
    if (!w) return { t: '', p: '', base: '' };
    var d = DICT[w], base = '';
    if (!d) {
      var tries = lemmaTries(w);
      for (var i = 0; i < tries.length; i++) {
        if (DICT[tries[i]]) { d = DICT[tries[i]]; base = tries[i]; break; }
      }
    }
    if (!d) {
      var c = aiCache();
      if (c[w]) d = { t: c[w], p: '' };
    }
    var t = d ? String(d.t || '') : '', p = d ? String(d.p || '') : '';
    if (base && t) t = t + '（' + base + ' 的变形）';
    return { t: t, p: p, base: base, w: w };
  }
  /* 词典里没有的词：用已配好的接口即时查一次中文意思，结果缓存在本机 */
  function aiGloss(word) {
    var c = {};
    try { c = (typeof window.aiCfg === 'function' ? window.aiCfg() : {}) || {}; } catch (e) {}
    if (!c.key) return Promise.resolve('');
    var url = '';
    try { url = typeof window.aiEndpoint === 'function' ? window.aiEndpoint(c.url) : String(c.url || ''); } catch (e) { url = String(c.url || ''); }
    if (!/^https?:/.test(url)) return Promise.resolve('');
    var body = {
      model: c.model || 'gpt-4o-mini', stream: false, max_tokens: 60, temperature: 0.1,
      messages: [{ role: 'user', content: '英文单词 "' + word + '" 最常用的中文意思是什么？只输出中文释义，不超过 12 个字，不要解释、不要音标、不要例句。' }]
    };
    return fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + c.key },
      body: JSON.stringify(body)
    }).then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (d) {
        var t = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content || '';
        t = String(t).replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/[#*`>\-]/g, '').trim().split(/[\n。；;]/)[0].slice(0, 20);
        if (/[A-Za-z]{4,}/.test(t) && !/[\u4e00-\u9fff]/.test(t)) t = '';
        if (t) aiSave(word, t);
        return t;
      }).catch(function () { return ''; });
  }

  /* ---------- 英文单词发音（本机 en 音色；与绘本原版童声音频互不影响） ---------- */
  function enVoice() {
    if (!('speechSynthesis' in window)) return null;
    var vs = [];
    try { vs = window.speechSynthesis.getVoices() || []; } catch (e) {}
    return vs.filter(function (v) { return /^en[-_]/i.test(v.lang || ''); })[0]
      || vs.filter(function (v) { return /English|en-US|en-GB/i.test(v.name || ''); })[0] || null;
  }
  function speak(word) {
    try {
      if (!('speechSynthesis' in window)) { toast('这个浏览器不支持朗读'); return; }
      var s = window.speechSynthesis;
      s.cancel(); s.resume();
      var u = new SpeechSynthesisUtterance(word);
      u.lang = 'en-US'; u.rate = 0.85; u.pitch = 1; u.volume = 1;
      var v = enVoice(); if (v) u.voice = v;
      s.speak(u);
    } catch (e) {}
  }

  /* ---------- 把英文文本里的每个词包成可点击的 span ---------- */
  function canWrap(node) {
    if (!node || node.nodeType !== 3) return false;
    var p = node.parentElement;
    if (!p) return false;
    try {
      if (p.closest(SKIP) || !p.closest(AREA)) return false;
    } catch (e) { return false; }
    var s = node.nodeValue || '';
    if (s.length < 3 || s.length > 4000) return false;
    var letters = (s.match(/[A-Za-z]/g) || []).length;
    var cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
    return letters >= 3 && cjk <= letters * 0.5;
  }
  function wrapNode(node) {
    var s = node.nodeValue, frag = document.createDocumentFragment(), end = 0, hit = 0, m;
    WORD_RE.lastIndex = 0;
    while ((m = WORD_RE.exec(s)) !== null) {
      if (m[0].length < 2) continue;
      frag.appendChild(document.createTextNode(s.slice(end, m.index)));
      var sp = document.createElement('span');
      sp.className = 'wb-w';
      sp.setAttribute('data-w', m[0].toLowerCase());
      sp.textContent = m[0];
      frag.appendChild(sp);
      end = m.index + m[0].length;
      hit++;
    }
    if (!hit) return;
    frag.appendChild(document.createTextNode(s.slice(end)));
    try { node.replaceWith(frag); } catch (e) {}
  }
  function enhance(root) {
    if (!root) return;
    var nodes = [];
    if (root.nodeType === 3) nodes.push(root);
    else if (root.nodeType === 1) {
      var tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (tw.nextNode()) nodes.push(tw.currentNode);
    }
    for (var i = 0; i < nodes.length; i++) if (canWrap(nodes[i])) wrapNode(nodes[i]);
  }

  /* ---------- 点词弹卡 ---------- */
  var pop = null;
  function closePop() { if (pop && pop.parentNode) pop.parentNode.removeChild(pop); pop = null; }
  function place(el, anchor) {
    var r = anchor.getBoundingClientRect();
    var w = el.offsetWidth || 260, h = el.offsetHeight || 150;
    var left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    var top = r.bottom + 10;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 10);
    el.style.left = left + 'px'; el.style.top = top + 'px';
  }
  function inBook(word) { return loadBook().some(function (x) { return x.w === word; }); }
  function toggleBook(word, info, anchor, opt) {
    var a = loadBook();
    var i = a.findIndex(function (x) { return x.w === word; });
    if (i >= 0) { a.splice(i, 1); toast('已从单词本移出：' + word); }
    else {
      a.push({ w: word, t: info.t || '', p: info.p || '', ts: Date.now() });
      toast('📖 已加入单词本：' + word);
    }
    saveBook(a);
    badge();
    openPop(word, anchor, opt);
  }
  function openPop(word, anchor, opt) {
    closePop();
    var info = lookup(word);
    var el = document.createElement('div');
    el.className = 'wb-pop';
    el.innerHTML =
      '<div class="wb-pop-top"><b>' + esc(word) + '</b>' +
        (info.p ? '<span class="wb-ph">' + esc(info.p) + '</span>' : '') +
        '<button type="button" class="wb-x" title="关闭">✕</button></div>' +
      '<div class="wb-mean" id="wb-mean">' + (info.t ? esc(info.t) : '<i>正在查这个词的意思…</i>') + '</div>' +
      '<div class="wb-btns">' +
        '<button type="button" class="wb-play">🔊 发音</button>' +
        '<button type="button" class="wb-add' + (inBook(word) ? ' on' : '') + '">' + (inBook(word) ? '✓ 已在单词本 · 移出' : '＋ 加入单词本') + '</button>' +
        (opt ? '<button type="button" class="wb-pick">✔ 选这个选项</button>' : '') +
      '</div>';
    document.body.appendChild(el);
    pop = el;
    place(el, anchor);
    el.querySelector('.wb-x').addEventListener('click', closePop);
    el.querySelector('.wb-play').addEventListener('click', function () { speak(word); });
    el.querySelector('.wb-add').addEventListener('click', function () { toggleBook(word, lookup(word), anchor, opt); });
    var pick = el.querySelector('.wb-pick');
    if (pick) pick.addEventListener('click', function () { closePop(); try { opt.click(); } catch (e) {} });
    if (!info.t) {
      aiGloss(word).then(function (t) {
        if (!pop || pop !== el) return;
        var box = el.querySelector('#wb-mean');
        if (box) box.textContent = t || '词典里暂时没有这个词，可以点「🔊 发音」听读，或加入单词本以后再补';
        place(el, anchor);
      });
    }
  }

  /* ---------- 单词本面板 ---------- */
  function badge() {
    var b = document.getElementById('wordbook-badge');
    if (b) { var n = loadBook().length; b.textContent = n ? String(n) : ''; b.style.display = n ? 'block' : 'none'; }
  }
  function panelHTML() {
    var a = loadBook().slice().reverse();
    var h = '<div class="wb-panel-head"><b>📖 我的单词本</b><span>' + a.length + ' 个词</span><button type="button" class="wb-panel-x">✕</button></div>';
    if (!a.length) h += '<div class="wb-empty">在英语练习里<b>点任意一个英文单词</b>，就能看中文意思、听发音，再点「＋ 加入单词本」收进来～</div>';
    else {
      h += '<div class="wb-list">';
      a.forEach(function (x) {
        /* 词典更新后，已收藏的词也显示最新释义，不残留旧版/AI 临时释义 */
        var cur = lookup(x.w);
        var t = cur.t || x.t || '';
        var p = cur.p || x.p || '';
        h += '<div class="wb-item"><div class="wb-i-main"><b>' + esc(x.w) + '</b>' +
          (p ? '<span class="wb-ph">' + esc(p) + '</span>' : '') +
          '<div class="wb-i-t">' + (esc(t) || '<i>暂无释义</i>') + '</div></div>' +
          '<div class="wb-i-btns"><button type="button" class="wb-i-play" data-w="' + esc(x.w) + '">🔊</button>' +
          '<button type="button" class="wb-i-del" data-w="' + esc(x.w) + '">✕</button></div></div>';
      });
      h += '</div>';
    }
    h += '<div class="wb-panel-foot"><button type="button" class="wb-export">导出</button>' +
      '<button type="button" class="wb-clear">清空</button>' +
      '<button type="button" class="wb-panel-close">关闭</button></div>';
    return h;
  }
  function openPanel() {
    var p = document.getElementById('wordbook-panel');
    if (!p) return;
    p.innerHTML = panelHTML();
    p.classList.add('show');
    p.querySelector('.wb-panel-x').onclick = closePanel;
    p.querySelector('.wb-panel-close').onclick = closePanel;
    p.querySelector('.wb-export').onclick = function () {
      var a = loadBook();
      if (!a.length) { toast('单词本还是空的'); return; }
      try {
        var blob = new Blob([JSON.stringify(a, null, 2)], { type: 'application/json' });
        var u = URL.createObjectURL(blob), link = document.createElement('a');
        link.href = u; link.download = '单词本.json'; link.click();
        setTimeout(function () { URL.revokeObjectURL(u); }, 1000);
      } catch (e) { toast('导出失败'); }
    };
    p.querySelector('.wb-clear').onclick = function () {
      if (!loadBook().length) return;
      if (window.confirm('确定清空单词本吗？此操作不可撤销。')) { saveBook([]); openPanel(); badge(); }
    };
    p.querySelectorAll('.wb-i-play').forEach(function (b) { b.onclick = function () { speak(b.getAttribute('data-w')); }; });
    p.querySelectorAll('.wb-i-del').forEach(function (b) {
      b.onclick = function () {
        var w = b.getAttribute('data-w');
        saveBook(loadBook().filter(function (x) { return x.w !== w; }));
        openPanel(); badge();
      };
    });
  }
  function closePanel() { var p = document.getElementById('wordbook-panel'); if (p) p.classList.remove('show'); }

  /* ---------- 启动 ---------- */
  function boot() {
    var fab = document.createElement('button');
    fab.type = 'button'; fab.id = 'wordbook-fab';
    fab.setAttribute('title', '我的单词本');
    fab.innerHTML = '📖<span id="wordbook-badge"></span>';
    document.body.appendChild(fab);
    var panel = document.createElement('div');
    panel.id = 'wordbook-panel'; panel.className = 'wb-panel';
    document.body.appendChild(panel);
    fab.addEventListener('click', function () {
      var p = document.getElementById('wordbook-panel');
      if (p && p.classList.contains('show')) closePanel(); else openPanel();
    });
    badge();

    /* 捕获阶段拦截：既打开释义弹卡，又阻止题干/选项/绘本句子原本的点击行为被误触发 */
    document.addEventListener('click', function (e) {
      var t = e.target;
      var sp = t && t.closest ? t.closest('.wb-w') : null;
      if (!sp) { if (!(t && t.closest && t.closest('.wb-pop,#wordbook-fab,#wordbook-panel'))) closePop(); return; }
      e.preventDefault(); e.stopPropagation();
      var opt = sp.closest('.mc-opt,.tf-opt');
      openPop(sp.getAttribute('data-w') || sp.textContent, sp, opt);
    }, true);

    enhance(document.body);
    try {
      new MutationObserver(function (recs) {
        recs.forEach(function (r) {
          if (r.type === 'characterData') enhance(r.target);
          else if (r.addedNodes) for (var i = 0; i < r.addedNodes.length; i++) enhance(r.addedNodes[i]);
        });
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    } catch (e) {}
    /* 音色列表异步补齐后再绑定一次（无需重启） */
    try { if ('speechSynthesis' in window && window.speechSynthesis.addEventListener) window.speechSynthesis.addEventListener('voiceschanged', function () {}); } catch (e) {}
  }

  window.WordBook = { lookup: lookup, speak: speak, enhance: enhance, open: openPanel, close: closePanel, book: loadBook };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
