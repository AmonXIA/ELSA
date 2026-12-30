/* ==========================================================
   v100 · 考试成绩 / 试卷错题 / 趋势分析（试卷照片可交给小狐狸流式语音讲解）
   - 上传试卷照片可一键让小狐狸视觉识别错题，自动回填错题表，核对后保存
   - 提交时自动把本卷错题按科目整理进错题本（带知识点/正解、同题干去重），无需再点趋势页按钮
   - 趋势图上的分数点可点击下钻：本次考试信息 + 关联的单元试卷 / 照片 / 错题
   - 「成绩提交」与「试卷提交」合并成一个功能：一次填完成绩 + 试卷照片 + 错题自动关联
   - 只填得分 → 仅记成绩；只传照片/录错题 → 仅存试卷；两者都有 → 一次生成并关联
   - 趋势分析：得分率折线、班均对比、薄弱知识点、错题清单
   数据存本机 localStorage，按孩子命名空间隔离；不改动原有题库与打卡逻辑
   ========================================================== */
(function () {
  'use strict';
  var KEY = 'exam_tracker_v1';
  var SUBJECTS_ELSA = ['语文', '数学', '英语', '科学', '道德与法治', '其他'];
  var SUBJECTS_SHAWN = ['语文', '数学', '英语', '物理', '化学', '生物', '历史', '地理', '道德与法治', '其他'];
  var state = { exams: [], papers: [] };
  var tab = 'submit';
  var filterSubject = 'all';
  var pendingImages = [];
  var draftWrongs = null;   /* 未保存的错题行草稿，切页签 / 刷新弹层不丢 */
  var draftForm = null;     /* 一并保留考试名称、科目等表单字段 */
  var skipCapture = false;  /* 提交成功后跳过一次草稿抓取 */
  var FORM_IDS = ['et-ex-date', 'et-ex-name', 'et-ex-subject', 'et-ex-score', 'et-ex-full', 'et-ex-avg', 'et-ex-note'];
  var aiScanning = false;
  var el = null, bound = false;

  /* ===== 试卷照片存储（v99）：不再把 base64 塞进约 5MB 的 localStorage =====
     两种模式，⚙️ 里可切换：
       1) 配置了「照片存储接口」→ POST 到 NAS / Cloudflare 暴露的服务，state 里只存返回的 URL
       2) 未配置 → 存本机 IndexedDB（容量随磁盘配额，通常数百 MB～数 GB），state 里只存 idb:<id> 引用
     历史 base64 照片在 load() 之后自动迁到 IndexedDB，绝不丢失；渲染时统一用 imgSrc() 取真实地址。 */
  var IMG_DB = 'elsa_exam_img_v1', IMG_STORE = 'imgs', IMG_CFG = 'et_img_cfg_v1';
  var imgCache = {};
  function imgCfg() { try { return JSON.parse(localStorage.getItem(IMG_CFG) || '{}') || {}; } catch (e) { return {}; } }
  function openImgDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('IndexedDB 不可用')); return; }
      var r = indexedDB.open(IMG_DB, 1);
      r.onupgradeneeded = function () { if (!r.result.objectStoreNames.contains(IMG_STORE)) r.result.createObjectStore(IMG_STORE); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error || new Error('IndexedDB 打开失败')); };
    });
  }
  function imgTx(mode, fn) {
    return openImgDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(IMG_STORE, mode), st = tx.objectStore(IMG_STORE), req = null;
        try { req = fn(st); } catch (e) { reject(e); return; }
        if (req) { req.onsuccess = function () { resolve(req.result); }; req.onerror = function () { reject(req.error); }; }
        else tx.oncomplete = function () { resolve(); };
      });
    });
  }
  function idbPut(id, data) { return imgTx('readwrite', function (s) { return s.put({ data: data, t: Date.now() }, id); }); }
  function idbGet(id) { return imgTx('readonly', function (s) { return s.get(id); }); }
  function imgSrc(x) {
    if (!x) return '';
    if (String(x).indexOf('idb:') === 0) return imgCache[String(x).slice(4)] || '';
    return x;   /* https 外部 URL 或历史 data: */
  }
  async function storeImage(dataUrl) {
    var c = imgCfg();
    if (c.endpoint) {
      try {
        var res = await fetch(c.endpoint, {
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' },
            c.token ? { 'Authorization': 'Bearer ' + c.token } : {}),
          body: JSON.stringify({ name: uid('p') + '.jpg', data: dataUrl })
        });
        var j = await res.json();
        if (res.ok && j && j.url) return String(j.url);
        throw new Error((j && j.error) || ('HTTP ' + res.status));
      } catch (e) { toast('外部照片存储上传失败，已改存本机：' + (e && e.message ? e.message : e)); }
    }
    var id = uid('img');
    await idbPut(id, dataUrl);
    imgCache[id] = dataUrl;
    return 'idb:' + id;
  }
  /* load() 之后调用：迁移历史 base64，并把 idb: 引用读进内存缓存供同步渲染使用 */
  async function prepareImages() {
    var changed = false, ids = [];
    for (var i = 0; i < state.papers.length; i++) {
      var arr = state.papers[i].images || [];
      for (var j = 0; j < arr.length; j++) {
        var x = arr[j];
        if (typeof x !== 'string') continue;
        if (x.indexOf('data:image') === 0) {
          var id = uid('img');
          try { await idbPut(id, x); imgCache[id] = x; arr[j] = 'idb:' + id; changed = true; }
          catch (e) { /* 迁移失败就保留原 data:，绝不丢图 */ }
        } else if (x.indexOf('idb:') === 0 && !imgCache[x.slice(4)]) ids.push(x.slice(4));
      }
    }
    await Promise.all(ids.map(function (id) {
      if (imgCache[id]) return Promise.resolve();
      return idbGet(id).then(function (r) { if (r && r.data) imgCache[id] = r.data; }).catch(function () {});
    }));
    if (changed) save();
    return changed;
  }

  function profileId() { try { return (typeof PROFILE_ID !== 'undefined') ? PROFILE_ID : 'elsa'; } catch (e) { return 'elsa'; } }
  /* 与首页向日葵中心一致的蜡笔彩绘卡通形象 */
  function coreFace() { return (profileId() === 'shawn' ? './assets/shawn-core.png' : './assets/elsa-core.png') + '?v=100'; }
  function key() { return KEY + '::' + profileId(); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function subjects() { return profileId() === 'shawn' ? SUBJECTS_SHAWN : SUBJECTS_ELSA; }
  /* 试卷科目中文名 → 错题本分组 key，保证自动整理后分组准确（不靠题干猜） */
  function subjectKey(cn) {
    var s = String(cn || '');
    if (/语文/.test(s)) return 'chin';
    if (/数学/.test(s)) return 'math';
    if (/英语/.test(s)) return 'eng';
    if (/道德|道法|政治/.test(s)) return 'df';
    if (/历史/.test(s)) return 'ls';
    if (/地理/.test(s)) return 'dl';
    if (/生物/.test(s)) return 'sw';
    return 'other';
  }
  /* AI 识别沿用小狐狸答疑的 ⚙️ 接口设置，不需要用户再配一次 */
  function aiCfg() {
    try { if (typeof window.aiCfg === 'function') return window.aiCfg() || {}; } catch (e) {}
    try {
      var raw = localStorage.getItem('math_ai_cfg_v1') ||
        localStorage.getItem('math_ai_cfg_v1::' + profileId()) || '{}';
      return JSON.parse(raw) || {};
    } catch (e) { return {}; }
  }
  function aiEndpoint(u) {
    try { if (typeof window.aiEndpoint === 'function') return window.aiEndpoint(u); } catch (e) {}
    var x = (u || 'https://api.openai.com/v1/chat/completions').trim().replace(/\/+$/, '');
    if (/\/chat\/completions$/.test(x)) return x;
    if (/\/v\d+$/.test(x)) return x + '/chat/completions';
    if (/^https?:\/\/[^\/]+$/.test(x)) return x + '/v1/chat/completions';
    return x + '/chat/completions';
  }
  function toast(msg) { try { if (typeof window.toast === 'function') window.toast(msg); } catch (e) {} }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function load() {
    try {
      var v = localStorage.getItem(key());
      if (v === null && profileId() === 'elsa') v = localStorage.getItem(KEY);
      var d = v ? JSON.parse(v) : {};
      state = { exams: Array.isArray(d.exams) ? d.exams : [], papers: Array.isArray(d.papers) ? d.papers : [] };
    } catch (e) { state = { exams: [], papers: [] }; }
  }
  function save() {
    try { localStorage.setItem(key(), JSON.stringify(state)); return true; }
    catch (e) { toast('本机数据保存失败，建议到 ⚙️ 配置照片存储接口后再试'); return false; }
  }
  function rate(e) { var f = Number(e.full) || 0, s = Number(e.score) || 0; return f > 0 ? Math.round(s / f * 100) : 0; }
  function subjectOpts(sel) {
    return subjects().map(function (s) { return '<option value="' + esc(s) + '"' + (s === sel ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
  }
  /* ===== 图片压缩：避免 localStorage 被原图撑爆 ===== */
  function compress(file) {
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function (ev) {
        var img = new Image();
        img.onload = function () {
          var max = 900, w = img.width, h = img.height, k = Math.min(1, max / Math.max(w, h));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', 0.72));
        };
        img.onerror = function () { resolve(null); };
        img.src = ev.target.result;
      };
      reader.onerror = function () { resolve(null); };
      reader.readAsDataURL(file);
    });
  }
  async function onFiles(input) {
    var files = Array.prototype.slice.call(input.files || []).slice(0, 4);
    if (!files.length) return;
    for (var i = 0; i < files.length; i++) {
      var d = await compress(files[i]);
      if (d) pendingImages.push(await storeImage(d));
    }
    var box = document.getElementById('et-files-preview');
    if (box) box.innerHTML = pendingImages.map(function (d, i) {
      return '<img class="et-thumb" src="' + imgSrc(d) + '" alt="试卷第 ' + (i + 1) + ' 页" title="第 ' + (i + 1) + ' 页">';
    }).join('') + '<span class="et-sub">共 ' + pendingImages.length + ' 页（最多 4 页，自动压缩）</span>';
    input.value = '';
  }

  /* ===== 各页内容 ===== */
  /* 成绩提交 + 试卷提交合并成一个功能：一次填完，成绩与试卷自动关联 */
  function submitTab() {
    var exams = state.exams.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var papers = state.papers.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var items = exams.map(function (x) { return { kind: 'exam', date: x.date, x: x }; })
      .concat(papers.map(function (x) { return { kind: 'paper', date: x.date, x: x }; }));
    items.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var rows = items.length ? items.map(function (it) {
      var x = it.x;
      if (it.kind === 'exam') {
        var r = rate(x);
        return '<div class="et-row"><span class="et-tag">' + esc(x.subject) + '</span>' +
          '<span class="et-main">' + esc(x.name) + '</span>' +
          '<span class="et-sub">' + esc(x.date) + ' · ' + esc(x.score) + '/' + esc(x.full) +
          (x.classAvg ? ' · 班均 ' + esc(x.classAvg) : '') + (x.note ? ' · ' + esc(x.note) : '') + '</span>' +
          '<span class="et-rate ' + (r >= 85 ? 'good' : '') + '">' + r + '%</span>' +
          '<button type="button" class="et-x" data-del-exam="' + esc(x.id) + '" title="删除">✕</button></div>';
      }
      var w = (x.wrongs || []).length, imgs = (x.images || []).length;
      return '<div class="et-row">' +
        (imgs ? '<img class="et-thumb" style="width:52px;height:52px" src="' + imgSrc(x.images[0]) + '" alt="试卷缩略图">' : '<span class="et-tag">无图</span>') +
        '<span class="et-main">' + esc(x.name) + '</span>' +
        '<span class="et-sub">' + esc(x.date) + ' · ' + esc(x.subject) + ' · ' + imgs + ' 页 · ' + w + ' 道错题' +
        (x.wbAdded ? ' · <b>已入错题本 ' + esc(x.wbAdded) + ' 道</b>' : '') +
        (x.examId ? ' · 已关联成绩' : '') + (x.note ? ' · ' + esc(x.note) : '') + '</span>' +
        '<button type="button" class="et-btn ghost" data-view-paper="' + esc(x.id) + '">查看</button>' +
        '<button type="button" class="et-x" data-del-paper="' + esc(x.id) + '" title="删除">✕</button></div>';
    }).join('') : '<div class="et-empty">还没有提交记录，在上面填一次考试成绩 / 试卷吧～</div>';
    return '<div class="et-card"><h3>提交一次考试 <em>成绩 + 试卷 + 错题，一次搞定</em></h3>' +
      '<div class="et-grid">' +
        f('考试日期', '<input type="date" id="et-ex-date" value="' + today() + '">') +
        f('考试 / 试卷名称', '<input id="et-ex-name" placeholder="如：第三单元测 / 期中考试">') +
        f('科目', '<select id="et-ex-subject">' + subjectOpts('') + '</select>') +
        f('得分（选填）', '<input type="number" id="et-ex-score" placeholder="如 92；只想交试卷可留空" min="0" step="0.5">') +
        f('满分', '<input type="number" id="et-ex-full" value="100" min="1" step="1">') +
        f('班级均分（选填）', '<input type="number" id="et-ex-avg" placeholder="如 85" min="0" step="0.5">') +
        f('备注（选填）', '<input id="et-ex-note" placeholder="如：计算粗心、作文扣分">') +
      '</div>' +
      '<div style="margin-top:12px"><div class="et-field"><label>试卷照片（最多 4 页，自动压缩后存本机；可不传）</label>' +
      '<input type="file" class="et-file-input" id="et-pa-files" accept="image/*" multiple></div>' +
      '<div class="et-files" id="et-files-preview"></div>' +
      '<div class="et-actions"><button type="button" class="et-btn" data-act="ai-scan">🦊 让小狐狸从照片里自动找出错题</button>' +
      '<span class="et-hint" style="align-self:center">识别后自动填进下面的错题表，核对一下再保存</span></div>' +
      '<div class="et-ai-status" id="et-ai-status"></div></div>' +
      '<div style="margin-top:14px"><div class="et-field"><label>本卷错题（自动识别或逐题录入，可留空）</label></div>' +
      '<div class="et-wrong-head"><span>题干</span><span>知识点</span><span>错因</span><span>正确答案</span><span></span></div>' +
      '<div id="et-wrong-rows">' + wrongRow() + '</div>' +
      '<div class="et-actions"><button type="button" class="et-btn" data-act="add-wrong-row">＋ 加一行错题</button>' +
      '<span class="et-hint" style="align-self:center">保存时会按科目自动整理进错题本，并按知识点举一反三</span></div></div>' +
      '<div class="et-actions"><button type="button" class="et-btn primary" data-act="submit-all">保存本次提交</button>' +
      '<button type="button" class="et-btn ghost" data-tab="trend">去看趋势分析</button></div>' +
      '<div class="et-hint">填了得分就记一次成绩；传了照片或录了错题就存一份试卷，两者都有时自动关联。' +
      '本卷错题保存时会自动按科目整理进错题本（同题干不重复收录），知识点会汇总成薄弱点排行；' +
      '得分率 = 得分 ÷ 满分，填班级均分后趋势图会多一条蓝色对比虚线。</div></div>' +
      '<div class="et-card"><h3>提交记录 <em>共 ' + items.length + ' 条（成绩 ' + exams.length + ' · 试卷 ' + papers.length + '）</em></h3>' +
      '<div class="et-list">' + rows + '</div></div>';
  }
  function f(label, input) { return '<div class="et-field"><label>' + label + '</label>' + input + '</div>'; }

  function wrongRow(w) {
    w = w || {};
    function v(k, ph) { return 'value="' + esc(w[k] || '') + '" placeholder="' + ph + '"'; }
    return '<div class="et-wrong-row">' +
      '<input class="et-w-q" ' + v('q', '题干 / 错在哪一步') + '>' +
      '<input class="et-w-topic" ' + v('topic', '知识点，如：移项变号') + '>' +
      '<input class="et-w-reason" ' + v('reason', '错因，如：粗心 / 不会') + '>' +
      '<input class="et-w-answer" ' + v('answer', '正确答案') + '>' +
      '<button type="button" class="et-x" data-remove-wrong-row="1" title="移除">✕</button></div>';
  }
  function setAiStatus(msg, bad) {
    var box = document.getElementById('et-ai-status');
    if (box) { box.textContent = msg || ''; box.className = 'et-ai-status' + (msg ? ' show' : '') + (bad ? ' bad' : ''); }
  }
  /* 视觉模型只返回 JSON 数组；容错去掉 ```json 代码块与前后解释文字 */
  function parseWrongJson(text) {
    var t = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    var m = t.match(/\[[\s\S]*\]/);
    var arr;
    try { arr = JSON.parse(m ? m[0] : t); } catch (e) { return []; }
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (w) { return w && String(w.q || '').trim(); }).map(function (w) {
      return {
        q: String(w.q || '').trim().slice(0, 240),
        topic: String(w.topic || '').trim().slice(0, 40),
        reason: String(w.reason || '').trim().slice(0, 40),
        answer: String(w.answer === undefined || w.answer === null ? '' : w.answer).trim().slice(0, 160)
      };
    }).slice(0, 20);
  }
  /* 把本次（或历史）错题整理进 app.js 的错题本：带准确科目、知识点、正解，按题干去重 */
  function pushWrongs(wrongs, subjectCn, paperName) {
    if (!wrongs || !wrongs.length) return 0;
    var list = wrongs.map(function (w) {
      return {
        q: w.q, answer: w.answer || '',
        topic: w.topic || (subjectCn ? subjectCn + ' · 试卷错题' : '试卷错题'),
        subject: subjectKey(subjectCn), reason: w.reason || ''
      };
    });
    try {
      if (typeof window.addWrongItems === 'function') return window.addWrongItems(list, true) || 0;
    } catch (e) {}
    return 0;
  }
  /* 上传试卷照片后一键识别错题 → 回填错题表 → 保存时自动入库 */
  async function aiScan() {
    if (aiScanning) return;
    var imgs = pendingImages.slice(0, 4);
    if (!imgs.length) { toast('先上传试卷照片，再让小狐狸找错题'); return; }
    var c = aiCfg();
    if (!c.key) {
      try { if (typeof window.openAiSettings === 'function') window.openAiSettings(); } catch (e) {}
      toast('先在 ⚙️ 接口设置里填好接口地址与 API Key（和小狐狸答疑共用一份）');
      setAiStatus('没读到接口配置；也可以直接在下面逐题录入，不影响提交。', true);
      return;
    }
    var btn = el.querySelector('[data-act="ai-scan"]');
    aiScanning = true;
    if (btn) { btn.disabled = true; btn.textContent = '🦊 正在读试卷…'; }
    setAiStatus('正在看 ' + imgs.length + ' 页试卷，找打叉 / 扣分 / 红笔订正的题，稍等几秒…');
    try {
      var content = [{ type: 'text', text:
        '这是一份学生的试卷照片。请找出所有做错、被打叉、扣分或有红笔订正的题，' +
        '每题给出：q（题干或错在哪一步，简明）、topic（对应知识点）、reason（错因，如粗心/不会/概念混淆）、answer（正确答案）。' +
        '只输出一个 JSON 数组，形如 [{"q":"","topic":"","reason":"","answer":""}]，不要输出解释文字、不要 Markdown 代码块。' +
        '如果照片里看不出错题，输出 []。' }];
      imgs.forEach(function (d, i) {
        content.push({ type: 'text', text: '【试卷第 ' + (i + 1) + ' 页】' });
        content.push({ type: 'image_url', image_url: { url: imgSrc(d) } });
      });
      var body = {
        model: c.model || 'Qwen/Qwen3-VL-32B-Instruct', temperature: 0.2, max_tokens: 1600,
        messages: [{ role: 'system', content: '你是严谨的试卷错题整理助手，只输出 JSON 数组，不输出任何其它内容。' },
                   { role: 'user', content: content }]
      };
      var res = await fetch(aiEndpoint(c.url), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + c.key },
        body: JSON.stringify(body)
      });
      var raw = '';
      if (!res.ok) raw = await res.text().catch(function () { return ''; });
      if (!res.ok) {
        if (res.status === 402 || /balance is insufficient/i.test(raw)) throw new Error('账户余额不足（HTTP 402），充值后再试');
        if (res.status === 400 && /image|vision|multimodal|不支持图片/i.test(raw)) throw new Error('当前模型不支持看图片，请在 ⚙️ 接口设置里换成视觉模型');
        throw new Error('接口返回 HTTP ' + res.status + '：' + raw.slice(0, 180));
      }
      var j = await res.json();
      var text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
      var arr = parseWrongJson(text);
      if (!arr.length) { setAiStatus('没在照片里找到明显的错题（也可能模型没按 JSON 返回），可以在下面逐题录入后再保存。', true); toast('没识别出错题，试试手工录入'); return; }
      var rows = document.getElementById('et-wrong-rows');
      if (rows) {
        /* 先清掉空行，避免识别结果后面挂一串空输入框 */
        rows.querySelectorAll('.et-wrong-row').forEach(function (r) {
          var q = r.querySelector('.et-w-q');
          if (q && !String(q.value || '').trim()) r.remove();
        });
        arr.forEach(function (w) { rows.insertAdjacentHTML('beforeend', wrongRow(w)); });
      }
      setAiStatus('🦊 找到 ' + arr.length + ' 道错题并已填进下表，请核对题干、正确答案和上面的科目；点「保存本次提交」就会按科目自动整理进错题本。');
      toast('识别到 ' + arr.length + ' 道错题，核对后保存即可');
    } catch (e) {
      var msg = (e && e.message) ? e.message : String(e);
      setAiStatus('识别失败：' + msg + '。可以直接在下面逐题录入，不影响提交。', true);
      toast('自动识别没成功，可手工录入');
    } finally {
      aiScanning = false;
      if (btn) { btn.disabled = false; btn.textContent = '🦊 让小狐狸从照片里自动找出错题'; }
    }
  }
  function chartSvg(list) {
    var W = 600, H = 250, L = 42, R = 18, T = 18, B = 44;
    var iw = W - L - R, ih = H - T - B;
    var s = '<svg class="et-chart" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    [0, 25, 50, 75, 100].forEach(function (v) {
      var y = T + ih - ih * v / 100;
      s += '<line x1="' + L + '" y1="' + y + '" x2="' + (W - R) + '" y2="' + y + '" stroke="#efe3c9" stroke-width="1.5" stroke-dasharray="5 6"/>';
      s += '<text x="' + (L - 8) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11" font-weight="800" fill="#a08453">' + v + '</text>';
    });
    if (!list.length) return s + '<text x="300" y="130" text-anchor="middle" font-size="14" font-weight="800" fill="#a08453">还没有成绩，先提交一次考试吧</text></svg>';
    var n = list.length;
    function px(i) { return n === 1 ? L + iw / 2 : L + iw * i / (n - 1); }
    function py(v) { return T + ih - ih * Math.max(0, Math.min(100, v)) / 100; }
    var hasAvg = list.some(function (x) { return x.classAvg !== '' && x.classAvg !== undefined && x.classAvg !== null && Number(x.full) > 0; });
    if (hasAvg) {
      var ap = list.map(function (x, i) {
        var v = Number(x.classAvg) ? Math.round(Number(x.classAvg) / Number(x.full) * 100) : null;
        return v === null ? null : px(i).toFixed(1) + ',' + py(v).toFixed(1);
      }).filter(Boolean).join(' ');
      if (ap) s += '<polyline points="' + ap + '" fill="none" stroke="#8fb8dd" stroke-width="3" stroke-dasharray="8 7" stroke-linecap="round"/>';
    }
    var pts = list.map(function (x, i) { return px(i).toFixed(1) + ',' + py(rate(x)).toFixed(1); }).join(' ');
    s += '<polyline points="' + pts + '" fill="none" stroke="#e8a13c" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
    /* 每个分数点可点：查看这次考试对应的单元试卷、照片与错题 */
    list.forEach(function (x, i) {
      var cx = px(i).toFixed(1), cy = py(rate(x)).toFixed(1);
      s += '<g class="et-point" data-exam="' + esc(x.id) + '" tabindex="0" role="button" ' +
        'aria-label="' + esc(x.date + ' ' + x.name + ' ' + rate(x) + '%，点击查看试卷') + '">';
      s += '<circle class="et-hit" cx="' + cx + '" cy="' + cy + '" r="16" fill="transparent"/>';
      s += '<circle class="et-dot" cx="' + cx + '" cy="' + cy + '" r="6" fill="#fffdf5" stroke="#e8a13c" stroke-width="3"/>';
      s += '<text x="' + cx + '" y="' + (cy - 12) + '" text-anchor="middle" font-size="11" font-weight="900" fill="#b4575f">' + rate(x) + '%</text>';
      if (n <= 10 || i % 2 === 0) {
        s += '<text x="' + cx + '" y="' + (T + ih + 20) + '" text-anchor="middle" font-size="10" font-weight="800" fill="#8a7659">' + esc(String(x.date).slice(5)) + '</text>';
        s += '<text x="' + cx + '" y="' + (T + ih + 34) + '" text-anchor="middle" font-size="9" font-weight="700" fill="#a08453">' + esc(String(x.subject).slice(0, 3)) + '</text>';
      }
      s += '</g>';
    });
    return s + '</svg>';
  }
  function trendTab() {
    var all = state.exams.slice().sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    var list = filterSubject === 'all' ? all : all.filter(function (x) { return x.subject === filterSubject; });
    var avg = list.length ? Math.round(list.reduce(function (s, x) { return s + rate(x); }, 0) / list.length) : 0;
    var last = list.length ? rate(list[list.length - 1]) : 0;
    var prev = list.length > 1 ? rate(list[list.length - 2]) : null;
    var delta = prev === null ? null : last - prev;
    var max = list.length ? Math.max.apply(null, list.map(rate)) : 0;
    var min = list.length ? Math.min.apply(null, list.map(rate)) : 0;

    var wrongs = [];
    state.papers.forEach(function (p) {
      (p.wrongs || []).forEach(function (w) { wrongs.push({ q: w.q, topic: w.topic || '未标注', reason: w.reason, answer: w.answer, date: p.date, subject: p.subject, paper: p.name }); });
    });
    wrongs.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var topicCount = {};
    wrongs.forEach(function (w) { topicCount[w.topic] = (topicCount[w.topic] || 0) + 1; });
    var topics = Object.keys(topicCount).sort(function (a, b) { return topicCount[b] - topicCount[a]; }).slice(0, 6);
    var topN = topics.length ? topicCount[topics[0]] : 1;
    var bars = topics.length ? topics.map(function (t) {
      return '<div class="et-bar"><span class="et-bar-lab">' + esc(t) + '</span>' +
        '<span class="et-bar-track"><span class="et-bar-fill" style="width:' + Math.round(topicCount[t] / topN * 100) + '%"></span></span>' +
        '<span class="et-bar-num">' + topicCount[t] + '</span></div>';
    }).join('') : '<div class="et-empty">还没有标注知识点，提交时填一下「知识点」就能看到排行</div>';
    var wrongRows = wrongs.length ? '<div class="et-list et-scroll">' + wrongs.slice(0, 50).map(function (w) {
      return '<div class="et-row"><span class="et-tag">' + esc(w.subject) + '</span>' +
        '<span class="et-main">' + esc(w.q) + '</span>' +
        '<span class="et-sub">' + esc(w.topic) + (w.reason ? ' · ' + esc(w.reason) : '') +
        (w.answer ? ' · 正解 ' + esc(w.answer) : '') + ' · ' + esc(w.date) + '</span></div>';
    }).join('') + '</div>' : '<div class="et-empty">还没有录入错题，去「成绩 / 试卷提交」页逐题标注吧～</div>';

    var subjOpts = '<option value="all"' + (filterSubject === 'all' ? ' selected' : '') + '>全部科目</option>' +
      subjects().map(function (s) { return '<option value="' + esc(s) + '"' + (s === filterSubject ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('');
    var legend = '<div class="et-legend"><span><i style="background:#e8a13c"></i>得分率</span>' +
      '<span><i style="background:#8fb8dd"></i>班级均分（填了才有）</span></div>';
    return '<div class="et-card"><h3>趋势筛选</h3><div class="et-grid">' +
      f('科目', '<select id="et-filter-subject">' + subjOpts + '</select>') +
      '</div><div class="et-hint">切换科目会重新计算下面的全部指标；成绩按考试日期先后连成折线。</div></div>' +
      '<div class="et-kpis">' +
        kpi(list.length, '考试次数') + kpi(avg + '%', '平均得分率') +
        kpi((delta === null ? '—' : (delta > 0 ? '+' : '') + delta + '%'), '较上次变化') +
        kpi(min + '~' + max + '%', '最低 / 最高') + kpi(wrongs.length, '累计错题') +
      '</div>' +
      '<div class="et-card"><h3>得分率趋势 <em>' + esc(filterSubject === 'all' ? '全部科目' : filterSubject) + '</em></h3>' +
      '<div class="et-chart-wrap">' + chartSvg(list) + '</div>' + legend +
      '<div class="et-hint">点图上的分数圆点（或百分比），就能看这次考试是哪个单元、对应哪份试卷、照片和错题。</div></div>' +
      '<div class="et-card"><h3>薄弱知识点 Top 6 <em>来自试卷错题标注</em></h3><div class="et-bars">' + bars + '</div></div>' +
      '<div class="et-card"><h3>错题清单 <em>共 ' + wrongs.length + ' 道</em></h3>' + wrongRows +
      '<div class="et-actions"><button type="button" class="et-btn primary" data-act="to-wrongbook">补录历史试卷错题到错题本</button>' +
      '<button type="button" class="et-btn ghost" data-tab="submit">＋ 继续提交成绩 / 试卷</button></div>' +
      '<div class="et-hint">新提交的试卷会在保存时自动整理，不需要再点这个；这里只用于补录以前存过的旧试卷。</div></div>';
  }
  function kpi(v, label) { return '<div class="et-kpi"><b>' + esc(v) + '</b><span>' + esc(label) + '</span></div>'; }

  /* 弹层重绘前把录入中的错题行存成草稿，避免切页签后 AI 识别结果丢失 */
  function captureDraft() {
    if (!document.getElementById('et-wrong-rows')) return;
    var arr = collectWrongs();
    draftWrongs = arr.length ? arr : null;
    var d = {};
    FORM_IDS.forEach(function (id) { var x = document.getElementById(id); if (x) d[id] = x.value; });
    draftForm = d;
  }
  function restoreDraft() {
    var rows = document.getElementById('et-wrong-rows');
    if (rows && draftWrongs && draftWrongs.length) {
      rows.innerHTML = draftWrongs.map(function (w) { return wrongRow(w); }).join('');
    }
    if (draftForm) FORM_IDS.forEach(function (id) {
      var x = document.getElementById(id);
      if (x && draftForm[id] !== undefined && draftForm[id] !== '') x.value = draftForm[id];
    });
  }

  /* ===== 渲染 / 事件 ===== */
  function render() {
    if (!el) return;
    if (!skipCapture) captureDraft();
    skipCapture = false;
    el.innerHTML = '<div class="et-box" role="dialog" aria-label="考试成绩与试卷分析">' +
      '<div class="et-head"><img class="et-face" src="' + coreFace() + '" alt="">' +
      '<div><h2>考试成绩 · 试卷分析</h2><p>' + esc(profileId() === 'shawn' ? 'Shawn' : 'Elsa') +
      ' · 每次考试成绩 / 试卷照片 / 错题趋势，数据只存在本机</p></div>' +
      '<button type="button" class="et-close" data-act="close">✕ 关闭</button></div>' +
      '<div class="et-tabs">' +
      tabBtn('submit', '成绩 / 试卷提交') + tabBtn('trend', '趋势分析') +
      '</div><div id="et-body">' + (tab === 'trend' ? trendTab() : submitTab()) + '</div></div>';
    if (tab !== 'trend') {
      var box = document.getElementById('et-files-preview');
      if (box && pendingImages.length) box.innerHTML = pendingImages.map(function (d, i) {
        return '<img class="et-thumb" src="' + imgSrc(d) + '" alt="试卷第 ' + (i + 1) + ' 页">';
      }).join('') + '<span class="et-sub">共 ' + pendingImages.length + ' 页</span>';
      restoreDraft();
    }
  }
  function tabBtn(k, label) { return '<button type="button" class="et-tab' + (tab === k ? ' active' : '') + '" data-tab="' + k + '">' + label + '</button>'; }
  function ensure() {
    if (el) return;
    el = document.createElement('div');
    el.id = 'exam-tracker';
    document.body.appendChild(el);
    var lb = document.createElement('div');
    lb.className = 'et-lightbox'; lb.id = 'et-lightbox';
    lb.innerHTML = '<div class="et-lightbox-inner" id="et-lightbox-inner"></div>';
    document.body.appendChild(lb);
    lb.addEventListener('click', function (e) { if (e.target === lb) lb.classList.remove('show'); });
  }
  function bind() {
    if (bound || !el) return; bound = true;
    el.addEventListener('click', function (e) { if (e.target === el) close(); });
    el.addEventListener('click', onClick);
    el.addEventListener('change', function (e) {
      if (e.target.id === 'et-pa-files') onFiles(e.target);
      if (e.target.id === 'et-filter-subject') { filterSubject = e.target.value; render(); }
    });
    document.getElementById('et-lightbox').addEventListener('click', onLightboxClick);
  }
  function val(id) { var x = document.getElementById(id); return x ? String(x.value || '').trim() : ''; }
  function onClick(e) {
    var t = e.target.closest ? e.target.closest('[data-act],[data-tab],[data-exam],[data-del-exam],[data-del-paper],[data-view-paper],[data-remove-wrong-row]') : null;
    if (!t) return;
    if (t.hasAttribute('data-exam')) { showExam(t.getAttribute('data-exam')); return; }
    if (t.hasAttribute('data-tab')) {
      var nt = t.getAttribute('data-tab');
      tab = (nt === 'score' || nt === 'paper') ? 'submit' : nt;   // 兼容旧的 score / paper 入口
      render(); return;
    }
    if (t.hasAttribute('data-remove-wrong-row')) { var row = t.closest('.et-wrong-row'); if (row) row.remove(); return; }
    if (t.hasAttribute('data-del-exam')) {
      var eid = t.getAttribute('data-del-exam');
      state.exams = state.exams.filter(function (x) { return x.id !== eid; });
      state.papers.forEach(function (p) { if (p.examId === eid) p.examId = ''; });
      save(); render(); toast('已删除这次成绩'); return;
    }
    if (t.hasAttribute('data-del-paper')) {
      var pid = t.getAttribute('data-del-paper');
      state.papers = state.papers.filter(function (x) { return x.id !== pid; });
      save(); render(); toast('已删除这份试卷'); return;
    }
    if (t.hasAttribute('data-view-paper')) { showPaper(t.getAttribute('data-view-paper')); return; }
    var act = t.getAttribute('data-act');
    if (act === 'close') { close(); return; }
    if (act === 'add-wrong-row') {
      var rows = document.getElementById('et-wrong-rows');
      if (rows) rows.insertAdjacentHTML('beforeend', wrongRow());
      return;
    }
    if (act === 'ai-scan') { aiScan(); return; }
    if (act === 'submit-all') submitAll();
    if (act === 'to-wrongbook') toWrongBook();
  }
  function collectWrongs() {
    var wrongs = [];
    document.querySelectorAll('#et-wrong-rows .et-wrong-row').forEach(function (row) {
      var q = (row.querySelector('.et-w-q') || {}).value || '';
      if (!String(q).trim()) return;
      wrongs.push({
        q: String(q).trim(),
        topic: String((row.querySelector('.et-w-topic') || {}).value || '').trim(),
        reason: String((row.querySelector('.et-w-reason') || {}).value || '').trim(),
        answer: String((row.querySelector('.et-w-answer') || {}).value || '').trim()
      });
    });
    return wrongs;
  }
  /* 一次提交：填了得分就记成绩，传了照片 / 录了错题就存试卷，两者都有时自动关联 */
  function submitAll() {
    var name = val('et-ex-name');
    if (!name) { toast('先填一下考试 / 试卷名称'); return; }
    var score = val('et-ex-score'), full = val('et-ex-full');
    var hasScore = score !== '' && isFinite(Number(score)) && Number(full) > 0;
    if (score !== '' && !hasScore) { toast('得分或满分填得不对，检查后再保存'); return; }
    var wrongs = collectWrongs();
    var subjectCn = val('et-ex-subject') || '其他';
    var imgs = pendingImages.slice();
    var hasPaper = imgs.length > 0 || wrongs.length > 0;
    if (!hasScore && !hasPaper) { toast('填一下得分，或上传试卷照片 / 录入错题再保存'); return; }
    var snapshot = JSON.stringify(state);
    var examId = '';
    if (hasScore) {
      examId = uid('e');
      state.exams.push({
        id: examId, date: val('et-ex-date') || today(), name: name,
        subject: subjectCn, score: Number(score), full: Number(full),
        classAvg: val('et-ex-avg') === '' ? '' : Number(val('et-ex-avg')), note: val('et-ex-note')
      });
    }
    /* 提交即自动整理错题：按科目写入错题本，知识点作为举一反三的依据，同题干自动去重 */
    var wbAdded = wrongs.length ? pushWrongs(wrongs, subjectCn, name) : 0;
    if (hasPaper) {
      state.papers.push({
        id: uid('p'), date: val('et-ex-date') || today(), name: name,
        subject: subjectCn, examId: examId,
        note: val('et-ex-note'), images: imgs, wrongs: wrongs, wbAdded: wbAdded
      });
    }
    if (!save()) { try { state = JSON.parse(snapshot); } catch (e) {} return; }
    pendingImages = [];
    draftWrongs = null; draftForm = null; skipCapture = true;
    render();
    toast('已保存 ' + (hasScore ? '成绩' : '') + (hasScore && hasPaper ? ' + ' : '') +
      (hasPaper ? '试卷（' + wrongs.length + ' 道错题）' : '') +
      (wrongs.length ? '；' + (wbAdded ? '其中 ' + wbAdded + ' 道已自动整理进错题本（' + subjectCn + '）' : '错题本里已收录过，未重复添加') : '') +
      '，去「趋势分析」看看变化');
  }
  /* 旧试卷补录：新提交的试卷不需要再点这个 */
  function toWrongBook() {
    var list = [];
    state.papers.forEach(function (p) {
      (p.wrongs || []).forEach(function (w) {
        list.push({ q: w.q, answer: w.answer || '', topic: w.topic || (p.subject + ' · 试卷错题'), subject: subjectKey(p.subject) });
      });
    });
    if (!list.length) { toast('还没有录入错题'); return; }
    try {
      if (typeof window.addWrongItems === 'function') { window.addWrongItems(list, false); return; }
    } catch (e) {}
    toast('错题本接口不可用，刷新一下再试');
  }
  /* 点趋势图上的分数 → 这次考试是哪个单元、对应哪份试卷 */
  function showExam(id) {
    var x = state.exams.filter(function (a) { return a.id === id; })[0];
    if (!x) return;
    var mine = state.papers.filter(function (p) { return p.examId === id; });
    function paperRow(p, attr) {
      var imgs = (p.images || []).length, w = (p.wrongs || []).length;
      return '<div class="et-row">' +
        (imgs ? '<img class="et-thumb" style="width:52px;height:52px" src="' + imgSrc(p.images[0]) + '" alt="试卷缩略图">' : '<span class="et-tag">无图</span>') +
        '<span class="et-main">' + esc(p.name) + '</span>' +
        '<span class="et-sub">' + esc(p.date) + ' · ' + esc(p.subject) + ' · ' + imgs + ' 页 · ' + w + ' 道错题' +
        (p.note ? ' · ' + esc(p.note) : '') + '</span>' +
        '<button type="button" class="et-btn ghost" ' + attr + '="' + esc(p.id) + '">查看试卷</button></div>';
    }
    var mineHtml = mine.length ? mine.map(function (p) { return paperRow(p, 'data-lb-paper'); }).join('')
      : '<div class="et-empty">这次考试没有关联试卷；在「成绩 / 试卷提交」里把成绩和试卷一次提交就会自动关联</div>';
    var near = state.papers.filter(function (p) {
      return !p.examId && (p.date === x.date || p.subject === x.subject);
    }).slice(0, 4);
    var nearHtml = near.length ? '<h3 style="margin-top:14px">未关联的候选试卷（同日期 / 同科目）</h3><div class="et-list">' +
      near.map(function (p) { return paperRow(p, 'data-lb-paper'); }).join('') + '</div>' : '';
    document.getElementById('et-lightbox-inner').innerHTML =
      '<h3>' + esc(x.name) + ' <button type="button" class="et-close" data-lb="close" style="float:right">✕ 关闭</button></h3>' +
      '<div class="et-sub" style="margin-bottom:10px">' + esc(x.date) + ' · ' + esc(x.subject) + ' · ' +
      esc(x.score) + '/' + esc(x.full) + ' 分' +
      (x.classAvg !== '' && x.classAvg !== undefined && x.classAvg !== null ? ' · 班均 ' + esc(x.classAvg) : '') +
      (x.note ? ' · ' + esc(x.note) : '') + '</div>' +
      '<div class="et-kpis">' + kpi(rate(x) + '%', '得分率') + kpi(esc(x.score) + '/' + esc(x.full), '得分') +
      kpi((x.classAvg === '' || x.classAvg === undefined || x.classAvg === null ? '—' : esc(x.classAvg)), '班级均分') + '</div>' +
      '<h3 style="margin-top:14px">本次单元试卷 <em>共 ' + mine.length + ' 份</em></h3>' +
      '<div class="et-list">' + mineHtml + '</div>' + nearHtml;
    document.getElementById('et-lightbox').classList.add('show');
  }
  function showPaper(id) {
    var p = state.papers.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var imgs = (p.images || []).map(function (d) { return '<img src="' + imgSrc(d) + '" alt="试卷照片">'; }).join('');
    var ws = (p.wrongs || []).length ? (p.wrongs || []).map(function (w, i) {
      return '<div class="et-row"><span class="et-tag">#' + (i + 1) + '</span>' +
        '<span class="et-main">' + esc(w.q) + '</span><span class="et-sub">' +
        esc(w.topic || '未标注知识点') + (w.reason ? ' · ' + esc(w.reason) : '') +
        (w.answer ? ' · 正解 ' + esc(w.answer) : '') + '</span></div>';
    }).join('') : '<div class="et-empty">这份试卷还没有录入错题</div>';
    var back = p.examId ? '<button type="button" class="et-btn ghost" data-lb-exam="' + esc(p.examId) + '" style="float:right;margin-right:8px">← 返回考试详情</button>' : '';
    var tutorBtn = (p.images || []).length
      ? '<div class="et-actions"><button type="button" class="et-btn ghost" data-lb-tutor="' + esc(p.id) + '">让小狐狸讲这张试卷</button><span class="et-hint" style="align-self:center">看图流式语音讲解，可继续追问</span></div>'
      : '';
    document.getElementById('et-lightbox-inner').innerHTML =
      '<h3>' + esc(p.name) + back + ' <button type="button" class="et-close" data-lb="close" style="float:right">✕ 关闭</button></h3>' +
      '<div class="et-sub" style="margin-bottom:10px">' + esc(p.date) + ' · ' + esc(p.subject) +
      ' · ' + (p.images || []).length + ' 页 · ' + (p.wrongs || []).length + ' 道错题' + (p.note ? ' · ' + esc(p.note) : '') + '</div>' +
      tutorBtn + imgs + '<h3 style="margin-top:14px">本卷错题</h3><div class="et-list">' + ws + '</div>';
    document.getElementById('et-lightbox').classList.add('show');
  }
  function onLightboxClick(e) {
    var t = e.target.closest ? e.target.closest('[data-lb],[data-lb-paper],[data-lb-exam],[data-lb-tutor]') : null;
    if (!t) return;
    if (t.getAttribute('data-lb') === 'close') { document.getElementById('et-lightbox').classList.remove('show'); return; }
    if (t.hasAttribute('data-lb-paper')) { showPaper(t.getAttribute('data-lb-paper')); return; }
    if (t.hasAttribute('data-lb-tutor')) {
      var pp = state.papers.filter(function (x) { return x.id === t.getAttribute('data-lb-tutor'); })[0];
      if (pp && (pp.images || []).length && window.Tutor && window.Tutor.openWithPhoto) {
        document.getElementById('et-lightbox').classList.remove('show');
        close();
        window.Tutor.openWithPhoto(imgSrc(pp.images[0]), '这张试卷里我容易错的题，请先看图读题，再讲思路、关键步骤和最容易错的一个地方。');
      } else if (typeof toast === 'function') toast('小狐狸答疑还没加载好，刷新一下再试');
      return;
    }
    if (t.hasAttribute('data-lb-exam')) showExam(t.getAttribute('data-lb-exam'));
  }
  function open(tabName) {
    ensure(); bind(); load();
    if (tabName) tab = (tabName === 'score' || tabName === 'paper') ? 'submit' : tabName;
    render();
    el.classList.add('show');
    /* 历史照片迁移 / IndexedDB 缓存补齐后重绘一次，保证缩略图能立刻显示 */
    prepareImages().then(function () {
      if (el && el.classList.contains('show')) render();
    }).catch(function () {});
  }
  function close() {
    if (el) el.classList.remove('show');
    var lb = document.getElementById('et-lightbox'); if (lb) lb.classList.remove('show');
  }
  window.ExamTracker = {
    open: open, close: close,
    /* 完整备份：把本机 IndexedDB 里的试卷照片一起导出 / 导入，换设备不丢图 */
    exportImages: function () {
      return imgTx('readonly', function (s) { return s.getAllKeys(); }).then(function (keys) {
        return Promise.all((keys || []).map(function (k) {
          return idbGet(k).then(function (r) { return r && r.data ? { key: String(k), data: r.data } : null; })
            .catch(function () { return null; });
        }));
      }).then(function (a) { return a.filter(Boolean); }).catch(function () { return []; });
    },
    importImages: function (list) {
      return Promise.all((list || []).map(function (r) {
        if (!r || !r.key || !r.data) return Promise.resolve(0);
        return idbPut(String(r.key), r.data).then(function () { imgCache[String(r.key)] = r.data; return 1; })
          .catch(function () { return 0; });
      })).then(function (a) { return a.reduce(function (x, y) { return x + y; }, 0); });
    }
  };
})();
