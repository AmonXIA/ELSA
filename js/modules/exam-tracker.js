/* ==========================================================
   v89 · 考试成绩 / 试卷错题 / 趋势分析（试卷照片可交给小狐狸流式语音讲解）
   - 趋势图的分数点可点击下钻：本次考试信息 + 关联的单元试卷 / 照片 / 错题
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
  var el = null, bound = false;

  function profileId() { try { return (typeof PROFILE_ID !== 'undefined') ? PROFILE_ID : 'elsa'; } catch (e) { return 'elsa'; } }
  /* 与首页向日葵中心一致的蜡笔彩绘卡通形象 */
  function coreFace() { return (profileId() === 'shawn' ? './assets/shawn-core.png' : './assets/elsa-core.png') + '?v=89'; }
  function key() { return KEY + '::' + profileId(); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function subjects() { return profileId() === 'shawn' ? SUBJECTS_SHAWN : SUBJECTS_ELSA; }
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
    catch (e) { toast('本机存储空间不足，请删掉几张试卷照片再试'); return false; }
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
      if (d) pendingImages.push(d);
    }
    var box = document.getElementById('et-files-preview');
    if (box) box.innerHTML = pendingImages.map(function (d, i) {
      return '<img class="et-thumb" src="' + d + '" alt="试卷第 ' + (i + 1) + ' 页" title="第 ' + (i + 1) + ' 页">';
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
        (imgs ? '<img class="et-thumb" style="width:52px;height:52px" src="' + x.images[0] + '" alt="试卷缩略图">' : '<span class="et-tag">无图</span>') +
        '<span class="et-main">' + esc(x.name) + '</span>' +
        '<span class="et-sub">' + esc(x.date) + ' · ' + esc(x.subject) + ' · ' + imgs + ' 页 · ' + w + ' 道错题' +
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
      '<div class="et-files" id="et-files-preview"></div></div>' +
      '<div style="margin-top:14px"><div class="et-field"><label>本卷错题（逐题录入，可留空）</label></div>' +
      '<div class="et-wrong-head"><span>题干</span><span>知识点</span><span>错因</span><span>正确答案</span><span></span></div>' +
      '<div id="et-wrong-rows">' + wrongRow() + '</div>' +
      '<div class="et-actions"><button type="button" class="et-btn" data-act="add-wrong-row">＋ 加一行错题</button></div></div>' +
      '<div class="et-actions"><button type="button" class="et-btn primary" data-act="submit-all">保存本次提交</button>' +
      '<button type="button" class="et-btn ghost" data-tab="trend">去看趋势分析</button></div>' +
      '<div class="et-hint">填了得分就记一次成绩；传了照片或录了错题就存一份试卷，两者都有时自动关联。' +
      '得分率 = 得分 ÷ 满分，填班级均分后趋势图会多一条蓝色对比虚线；知识点会汇总成薄弱点排行。</div></div>' +
      '<div class="et-card"><h3>提交记录 <em>共 ' + items.length + ' 条（成绩 ' + exams.length + ' · 试卷 ' + papers.length + '）</em></h3>' +
      '<div class="et-list">' + rows + '</div></div>';
  }
  function f(label, input) { return '<div class="et-field"><label>' + label + '</label>' + input + '</div>'; }

  function wrongRow() {
    return '<div class="et-wrong-row">' +
      '<input class="et-w-q" placeholder="题干 / 错在哪一步">' +
      '<input class="et-w-topic" placeholder="知识点，如：移项变号">' +
      '<input class="et-w-reason" placeholder="错因，如：粗心 / 不会">' +
      '<input class="et-w-answer" placeholder="正确答案">' +
      '<button type="button" class="et-x" data-remove-wrong-row="1" title="移除">✕</button></div>';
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
      '<div class="et-actions"><button type="button" class="et-btn primary" data-act="to-wrongbook">把这些错题加入错题本</button>' +
      '<button type="button" class="et-btn ghost" data-tab="submit">＋ 继续提交成绩 / 试卷</button></div></div>';
  }
  function kpi(v, label) { return '<div class="et-kpi"><b>' + esc(v) + '</b><span>' + esc(label) + '</span></div>'; }

  /* ===== 渲染 / 事件 ===== */
  function render() {
    if (!el) return;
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
        return '<img class="et-thumb" src="' + d + '" alt="试卷第 ' + (i + 1) + ' 页">';
      }).join('') + '<span class="et-sub">共 ' + pendingImages.length + ' 页</span>';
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
    var imgs = pendingImages.slice();
    var hasPaper = imgs.length > 0 || wrongs.length > 0;
    if (!hasScore && !hasPaper) { toast('填一下得分，或上传试卷照片 / 录入错题再保存'); return; }
    var snapshot = JSON.stringify(state);
    var examId = '';
    if (hasScore) {
      examId = uid('e');
      state.exams.push({
        id: examId, date: val('et-ex-date') || today(), name: name,
        subject: val('et-ex-subject') || '其他', score: Number(score), full: Number(full),
        classAvg: val('et-ex-avg') === '' ? '' : Number(val('et-ex-avg')), note: val('et-ex-note')
      });
    }
    if (hasPaper) {
      state.papers.push({
        id: uid('p'), date: val('et-ex-date') || today(), name: name,
        subject: val('et-ex-subject') || '其他', examId: examId,
        note: val('et-ex-note'), images: imgs, wrongs: wrongs
      });
    }
    if (!save()) { try { state = JSON.parse(snapshot); } catch (e) {} return; }
    pendingImages = [];
    render();
    toast('已保存 ' + (hasScore ? '成绩' : '') + (hasScore && hasPaper ? ' + ' : '') +
      (hasPaper ? '试卷（' + wrongs.length + ' 道错题）' : '') + '，去「趋势分析」看看变化');
  }
  function toWrongBook() {
    var list = [];
    state.papers.forEach(function (p) {
      (p.wrongs || []).forEach(function (w) { list.push({ q: w.q, answer: w.answer, topic: w.topic || '试卷错题' }); });
    });
    if (!list.length) { toast('还没有录入错题'); return; }
    try {
      if (typeof window.addWrongItems === 'function') { window.addWrongItems(list, false); return; }
    } catch (e) {}
    toast('错题本接口不可用');
  }
  /* 点趋势图上的分数 → 这次考试是哪个单元、对应哪份试卷 */
  function showExam(id) {
    var x = state.exams.filter(function (a) { return a.id === id; })[0];
    if (!x) return;
    var mine = state.papers.filter(function (p) { return p.examId === id; });
    function paperRow(p, attr) {
      var imgs = (p.images || []).length, w = (p.wrongs || []).length;
      return '<div class="et-row">' +
        (imgs ? '<img class="et-thumb" style="width:52px;height:52px" src="' + p.images[0] + '" alt="试卷缩略图">' : '<span class="et-tag">无图</span>') +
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
    var imgs = (p.images || []).map(function (d) { return '<img src="' + d + '" alt="试卷照片">'; }).join('');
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
        window.Tutor.openWithPhoto(pp.images[0], '这张试卷里我容易错的题，请先看图读题，再讲思路、关键步骤和最容易错的一个地方。');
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
  }
  function close() {
    if (el) el.classList.remove('show');
    var lb = document.getElementById('et-lightbox'); if (lb) lb.classList.remove('show');
  }
  window.ExamTracker = { open: open, close: close };
})();
