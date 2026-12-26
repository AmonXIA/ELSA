/* ==========================================================
   ELSA v55 · 手绘彩铅儿童插画界面层
   参考：蜡笔向日葵放射菜单 / S 形棋盘闯关路径 / pastel 标签导航
   只做视觉与导航重构；PROFILES / 题库 / 题型 / 音频 / 答题逻辑不改
   ========================================================== */
(function () {
  var pid = (typeof PROFILE_ID !== 'undefined') ? PROFILE_ID : 'elsa';
  var isShawn = pid === 'shawn';
  var profile = (typeof PROFILES !== 'undefined' && PROFILES[pid]) ? PROFILES[pid] : null;
  if (!profile) return;

  document.body.classList.add('ux-on', isShawn ? 'ux-shawn' : 'ux-elsa');

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function getStats() { try { return typeof loadStats === 'function' ? loadStats() : { points: 0, diamonds: 0, days: {} }; } catch (e) { return { points: 0, diamonds: 0, days: {} }; } }
  function getStreak() { try { return typeof computeStreak === 'function' ? computeStreak() : 0; } catch (e) { return 0; } }
  function childDisplayName() { try { return typeof childName === 'function' ? childName() : profile.name; } catch (e) { return profile.name; } }
  function todayBook() {
    try {
      var ti = typeof listenTodayIndex === 'function' ? listenTodayIndex() : 1;
      return (LISTEN_ARTICLES.filter(function (x) { return x.n === ti; })[0]) || LISTEN_ARTICLES[0];
    } catch (e) { return LISTEN_ARTICLES[0]; }
  }
  function doneBooks() {
    try { return Object.keys(typeof listenDoneMap === 'function' ? listenDoneMap() : {}).length; } catch (e) { return 0; }
  }
  function sentPair(a, idx) {
    try {
      var en = typeof listenSents === 'function' ? listenSents(a.en) : a.en.split(/(?<=[.!?])\s+/);
      var zh = LISTEN_SENT_ZH && LISTEN_SENT_ZH[String(a.n)] ? LISTEN_SENT_ZH[String(a.n)] : [];
      return { en: en[idx] || '', zh: zh[idx] || '' };
    } catch (e) { return { en: '', zh: '' }; }
  }
  /* 关卡必须进入「标签所写」的模块：直接取 PROFILES 里该模块自己的 act，
     避免地图里手写一份动作、和左侧栏/数据配置不一致（点「英语语法」却进数学计算的根因）。 */
  function modAct(id) {
    var m = profile.modules.filter(function (x) { return x.id === id; })[0];
    return m ? m.act : "showPage('dashboard')";
  }
  /* Elsa 前三关属于同一篇绘本的三个环节：打开绘本后定位到跟读面板的对应动作 */
  window.uxIslandStep = function (step, n) {
    try { openListenArticle(n); } catch (e) { return; }
    var panel = document.getElementById('shadow-panel');
    if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    var row = document.querySelector('#shadow-panel .sh-row');
    if (row) row.classList.add('on');
    if (step === 'listen') {
      try { if (window.ElsaShadowing) window.ElsaShadowing.playSentence(0); } catch (e) {}
      if (typeof toast === 'function') toast('🔊 正在播放原版童声第 1 句');
    } else if (step === 'compare') {
      var btn = document.querySelector('#shadow-panel .sh-btn-rec') || document.querySelector('#shadow-panel .sh-btn-cmp');
      if (btn) { btn.style.outline = '3px solid #58CC02'; setTimeout(function () { btn.style.outline = ''; }, 2200); }
      if (typeof toast === 'function') toast('🎤 先点「我跟读」录音，再点「回放对比」');
    } else {
      if (typeof toast === 'function') toast('📖 每句都有中文意思，点句子可单句听原声');
    }
  };

  /* ===== 装饰泡泡 ===== */
  var deco = document.createElement('div');
  deco.className = 'ux-deco';
  deco.innerHTML = '<div class="ux-sun"></div><div class="ux-bubble-a"></div><div class="ux-bubble-b"></div>';
  document.body.insertBefore(deco, document.body.firstChild);

  /* ===== 手绘 SVG 片段 ===== */
  var CAM_SVG = '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">' +
    '<rect x="3" y="9" width="26" height="18" rx="5" fill="#f2a4a8" stroke="#7a5a58" stroke-width="1.6"/>' +
    '<path d="M11 9l2-3h6l2 3" fill="#f2a4a8" stroke="#7a5a58" stroke-width="1.6" stroke-linejoin="round"/>' +
    '<circle cx="16" cy="18" r="6" fill="#fff6e6" stroke="#7a5a58" stroke-width="1.6"/>' +
    '<circle cx="16" cy="18" r="3" fill="#b5626a"/><circle cx="25" cy="13" r="1.3" fill="#7a5a58"/></svg>';
  var PEN_SVG = '<svg viewBox="0 0 34 44" xmlns="http://www.w3.org/2000/svg">' +
    '<g transform="rotate(38 17 22)"><rect x="4" y="4" width="26" height="34" rx="12" fill="#f4a6ac" stroke="#dd8d95" stroke-width="2"/>' +
    '<rect x="4" y="4" width="26" height="9" rx="4.5" fill="#e8949b"/>' +
    '<path d="M4 34h26l-13 8z" fill="#9ec98f" stroke="#83b079" stroke-width="1.5"/>' +
    '<rect x="8" y="16" width="18" height="2" rx="1" fill="#fff" opacity=".55"/></g></svg>';
  function sunSvg() {
    var p = '', i;
    for (i = 0; i < 8; i++) {
      p += '<path d="M50 50 C 40 34, 42 12, 50 5 C 58 12, 60 34, 50 50 Z" fill="#ffd45e" stroke="#e9b744" stroke-width="1.4" transform="rotate(' + (i * 45) + ' 50 50)"/>';
    }
    return '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">' + p +
      '<circle cx="50" cy="50" r="15" fill="#a5713f" stroke="#8a5c30" stroke-width="1.4"/>' +
      '<circle cx="45" cy="46" r="1.4" fill="#7d5228"/><circle cx="54" cy="49" r="1.4" fill="#7d5228"/>' +
      '<circle cx="50" cy="56" r="1.4" fill="#7d5228"/><circle cx="55" cy="43" r="1.2" fill="#7d5228"/>' +
      '<path d="M50 65 C 50 80, 50 86, 50 95" stroke="#7baa68" stroke-width="3" fill="none" stroke-linecap="round"/>' +
      '<path d="M50 82 C 40 76, 32 78, 30 86 C 38 92, 46 90, 50 82 Z" fill="#8fc07b" stroke="#6ea162" stroke-width="1.2"/>' +
      '<path d="M50 86 C 60 80, 68 82, 70 90 C 62 96, 54 94, 50 86 Z" fill="#a5cf90" stroke="#6ea162" stroke-width="1.2"/></svg>';
  }
  var TRAIL_D = 'M 300 60 C 150 60, 90 150, 150 230 C 215 315, 340 300, 340 400 ' +
    'C 340 500, 110 470, 110 570 C 110 670, 300 640, 310 740 C 315 810, 240 850, 200 870';
  function trailSvg() {
    return '<svg class="hd-trail-svg" viewBox="0 0 400 900" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="' + TRAIL_D + '" stroke="#e3be82" stroke-width="68" stroke-linecap="round"/>' +
      '<path d="' + TRAIL_D + '" stroke="#fffaec" stroke-width="60" stroke-linecap="round"/>' +
      '<path d="' + TRAIL_D + '" stroke="#f7d68f" stroke-width="60" stroke-dasharray="34 34" stroke-linecap="butt"/>' +
      '<path d="' + TRAIL_D + '" stroke="#f6b9b8" stroke-width="60" stroke-dasharray="34 1400" stroke-dashoffset="102" stroke-linecap="butt"/>' +
      '<path d="' + TRAIL_D + '" stroke="#f6b9b8" stroke-width="60" stroke-dasharray="34 1400" stroke-dashoffset="510" stroke-linecap="butt"/>' +
      '<path d="' + TRAIL_D + '" stroke="#dfbd83" stroke-width="60" stroke-dasharray="1.6 32.4" stroke-linecap="butt" opacity=".45"/>' +
      '<path d="' + TRAIL_D + '" stroke="#fff" stroke-width="2" stroke-dasharray="7 13" opacity=".5"/>' +
      '</svg>';
  }
  function crayon(color, label, left, top, act, extra, station) {
    return '<button type="button" class="hd-crayon hd-' + color + (extra ? ' ' + extra : '') + '"' +
      (station != null ? ' data-station="' + station + '"' : '') +
      ' style="left:' + left + '%;top:' + top + '%" onclick="' + act + '">' +
      '<span class="hd-cap"></span><span class="hd-body">' + esc(label) + '</span><span class="hd-tip"></span></button>';
  }

  /* ===== 顶部 Elsa / Shawn 胶囊 ===== */
  var switcher = document.createElement('div');
  switcher.className = 'hd-switch';
  switcher.innerHTML = '<span class="hd-cam">' + CAM_SVG + '</span>' +
    '<button type="button" data-p="elsa" class="' + (isShawn ? '' : 'active') + '" onclick="switchProfile(\'elsa\')">Elsa</button>' +
    '<button type="button" data-p="shawn" class="' + (isShawn ? 'active' : '') + '" onclick="switchProfile(\'shawn\')">Shawn</button>';

  /* ===== pastel 标签导航 ===== */
  var chipDefs = isShawn
    ? [
        { t: '闯关地图 · 首页', k: 'home', a: "showPage('dashboard')" },
        { t: '数学计算', k: 'sx-calc', a: modAct('sx-calc') },
        { t: '数学思维', k: 'sx-math', a: modAct('sx-math') },
        { t: '英语语法', k: 'sx-eng', a: modAct('sx-eng') },
        { t: '道法背诵', k: 'sx-df', a: modAct('sx-df') },
        { t: '阅读', k: 'read', a: modAct('read') },
        { t: '运动', k: 'sport', a: modAct('sport') },
        { t: '家长看板', k: 'parent', a: 'ParentBoard.open()' }
      ]
    : [
        { t: '闯关地图 · 首页', k: 'home', a: "showPage('dashboard')" },
        { t: '阅读', k: 'read', a: modAct('read') },
        { t: '运动', k: 'sport', a: modAct('sport') },
        { t: '做家务', k: 'chore', a: modAct('chore') },
        { t: '计算小练', k: 'calc', a: modAct('calc') },
        { t: '思维小练', k: 'think', a: modAct('think') },
        { t: '家长看板', k: 'parent', a: 'ParentBoard.open()' }
      ];
  var nav = document.createElement('div');
  nav.className = 'hd-chips';
  nav.innerHTML = chipDefs.map(function (c, i) {
    return '<button type="button" class="hd-chip c' + (i % 6) + '" data-ux="' + esc(c.k) + '" onclick="' + c.a + '">' + esc(c.t) + '</button>';
  }).join('');

  function setActive(key) {
    nav.querySelectorAll('.hd-chip').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-ux') === key);
    });
  }
  setActive('home');

  /* 包裹原有导航函数，同步标签高亮（不改其业务行为） */
  ['showPage', 'openModule'].forEach(function (fn) {
    var orig = window[fn];
    if (typeof orig === 'function') {
      window[fn] = function () {
        var r = orig.apply(this, arguments);
        try {
          if (fn === 'showPage') setActive(arguments[0] === 'dashboard' ? 'home' : arguments[0]);
          else setActive(arguments[0]);
        } catch (e) {}
        return r;
      };
    }
  });

  /* ===== 手写标题 ===== */
  var head = document.createElement('div');
  head.className = 'hd-head';
  if (isShawn) {
    head.innerHTML = '<h1 class="hd-title hd-head-en">Shawn\'s daily practice</h1>' +
      '<div class="hd-sub">初一 · 45 分钟专注刷题 · 一题一题过' +
      '<span id="ux-timer-text" style="margin-left:12px;color:#b0791f">45:00 剩余</span>' +
      '<button type="button" class="hd-chip c1" style="margin-left:8px" onclick="uxToggleFocus()">开始专注</button></div>';
  } else {
    head.innerHTML = '<h1 class="hd-title">磨耳朵 · 每日绘本跟读</h1>' +
      '<div class="hd-sub">Elsa · 英文绘本阅读跟读专区 · 原版固定童声音频</div>';
  }

  /* ===== 向日葵放射菜单（Elsa / Shawn 共用，应用到所有档案与所有入口） ===== */
  var PAL_ELSA = { p0:'#ffe487', p1:'#ffd35c', p2:'#f4bb44', q0:'#ffe897', q1:'#f8c655',
    c0:'#fff3c9', c1:'#ffe29a', c2:'#eec26a', line:'#e6b043', hatch:'#e8ae35', dot:'#a97b3e' };
  var PAL_SHAWN = { p0:'#eff7ff', p1:'#bcdcf7', p2:'#8fc2ec', q0:'#f3f9ff', q1:'#a9d0f0',
    c0:'#fff3d8', c1:'#ffe4ae', c2:'#eec681', line:'#7fb0dd', hatch:'#d9b877', dot:'#a97b3e' };
  function makeFlower(petals, coreImg, pal) {
    var PETAL_D = 'M300 300 C 232 252, 226 96, 300 34 C 374 96, 368 252, 300 300 Z';
    var step = 360 / petals.length;
    var svgPetals = '';
    for (var pi = 0; pi < petals.length; pi++) {
      svgPetals += '<g transform="rotate(' + (pi * step) + ' 300 300)">' +
        '<path class="hd-petal" fill="url(#hdPetal)" d="' + PETAL_D + '"/>' +
        '<path d="' + PETAL_D + '" fill="url(#hdHatch)" opacity=".75" stroke="none"/></g>';
    }
    var labels = '';
    petals.forEach(function (p, i) {
      var ang = (-90 + i * step) * Math.PI / 180;
      var lx = 50 + 27.5 * Math.cos(ang), ly = 50 + 27.5 * Math.sin(ang);
      labels += '<button type="button" class="hd-petal-label" style="left:' + lx.toFixed(2) + '%;top:' + ly.toFixed(2) + '%" onclick="' + p.a + '">' + esc(p.t) + '</button>';
    });
    var el = document.createElement('div');
    el.className = 'hd-flower' + (isShawn ? ' hd-flower-blue' : '');
    el.innerHTML =
      '<svg viewBox="0 0 600 600" xmlns="http://www.w3.org/2000/svg">' +
        '<defs>' +
          '<linearGradient id="hdPetal" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0" stop-color="' + pal.p0 + '"/><stop offset=".55" stop-color="' + pal.p1 + '"/><stop offset="1" stop-color="' + pal.p2 + '"/>' +
          '</linearGradient>' +
          '<linearGradient id="hdPetal2" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0" stop-color="' + pal.q0 + '"/><stop offset="1" stop-color="' + pal.q1 + '"/>' +
          '</linearGradient>' +
          '<radialGradient id="hdCore">' +
            '<stop offset="0" stop-color="' + pal.c0 + '"/><stop offset=".7" stop-color="' + pal.c1 + '"/><stop offset="1" stop-color="' + pal.c2 + '"/>' +
          '</radialGradient>' +
          '<pattern id="hdHatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(28)">' +
            '<path d="M0 0V9" stroke="' + pal.hatch + '" stroke-width="1.1" opacity=".38"/>' +
            '<path d="M4.5 0V9" stroke="#fff9e2" stroke-width="1.1" opacity=".45"/>' +
          '</pattern>' +
          '<pattern id="hdDots" width="13" height="13" patternUnits="userSpaceOnUse">' +
            '<circle cx="3" cy="4" r="1.7" fill="' + pal.dot + '" opacity=".7"/>' +
            '<circle cx="9.5" cy="10" r="1.4" fill="#d6a267" opacity=".8"/>' +
          '</pattern>' +
        '</defs>' +
        '<g class="hd-petals">' + svgPetals + '</g>' +
        '<circle cx="300" cy="300" r="108" fill="url(#hdCore)" stroke="' + pal.line + '" stroke-width="3"/>' +
        '<circle cx="300" cy="300" r="104" fill="url(#hdHatch)" opacity=".45"/>' +
        '<circle cx="300" cy="300" r="104" fill="url(#hdDots)" opacity=".35"/>' +
        '<circle cx="300" cy="300" r="104" fill="none" stroke="' + pal.c2 + '" stroke-width="2" stroke-dasharray="7 8" opacity=".8"/>' +
      '</svg>' +
      '<img class="hd-flower-core" src="' + coreImg + '" alt="">' + labels;
    return el;
  }
  /* 花瓣 = 主菜单；外圈小蜡笔 = 其余全部模块与常用功能，两个档案都覆盖 */
  var flowerPetals = isShawn ? [
    { t: '首页', a: "showPage('dashboard')" },
    { t: '数学计算', a: modAct('sx-calc') },
    { t: '数学思维', a: modAct('sx-math') },
    { t: '英语语法', a: modAct('sx-eng') },
    { t: '道法背诵', a: modAct('sx-df') },
    { t: '45分钟闯关', a: 'Tutor.startFocus()' },
    { t: '阅读', a: modAct('read') },
    { t: '运动', a: modAct('sport') }
  ] : [
    { t: '首页', a: "showPage('dashboard')" },
    { t: '口算练习', a: "showPage('paper')" },
    { t: '磨耳朵', a: "showPage('listen')" },
    { t: '阅读', a: modAct('read') },
    { t: '运动', a: modAct('sport') },
    { t: '做家务', a: modAct('chore') },
    { t: '计算小练', a: modAct('calc') },
    { t: '思维小练', a: modAct('think') }
  ];
  var flowerSeeds = isShawn ? [
    { t: '历史背诵', a: modAct('sx-ls') },
    { t: '地理背诵', a: modAct('sx-dl') },
    { t: '生物背诵', a: modAct('sx-sw') },
    { t: '英语词组', a: modAct('sx-oral') },
    { t: '语文', a: modAct('sx-chin') },
    { t: '打卡记录', a: 'uxOpenCheckins()' },
    { t: '错题本', a: 'openWrongBook()' },
    { t: '成绩 / 试卷', a: "ExamTracker.open('submit')" },
    { t: '小狐狸答疑', a: 'Tutor.open()' }
  ] : [
    { t: '口算练习', a: "showPage('paper')" },
    { t: '全部绘本', a: "showPage('listen')" },
    { t: '打卡记录', a: 'uxOpenCheckins()' },
    { t: '错题本', a: 'openWrongBook()' },
    { t: '成绩 / 试卷', a: "ExamTracker.open('submit')" },
    { t: '小狐狸答疑', a: 'Tutor.open()' }
  ];
  var coreImg = isShawn ? './assets/shawn-core.png?v=67' : './assets/elsa-core.png?v=67';
  var flower = makeFlower(flowerPetals, coreImg, isShawn ? PAL_SHAWN : PAL_ELSA);
  var seedBar = document.createElement('div');
  seedBar.className = 'hd-flower-seeds';
  seedBar.innerHTML = flowerSeeds.map(function (p) {
    return '<button type="button" class="hd-seed" onclick="' + p.a + '">' + esc(p.t) + '</button>';
  }).join('');

  /* ===== S 形棋盘闯关路径 ===== */
  var book = todayBook();
  var n = book.n;
  var trail = document.createElement('div');
  trail.id = 'hd-trail';
  trail.className = 'hd-trail';
  var heroImg = coreImg;
  var t = trailSvg();
  if (isShawn) {
    t += '<img class="hd-mascot hd-bear" id="hd-mascot" style="left:59%;top:12%" src="' + heroImg + '" alt="Shawn 小熊">';
    t += '<div class="hd-bubble hd-start" style="left:80%;top:19%" onclick="Tutor.startFocus()">START</div>';
    t += '<button type="button" class="hd-dot-step" data-station="1" style="left:36%;top:40%" onclick="' + modAct('sx-calc') + '"><i></i>第一站</button>';
    t += crayon('blue', '数学计算', 52, 50, modAct('sx-calc'), null, 2);
    t += crayon('rose', '数学思维', 29, 61, modAct('sx-math'), null, 3);
    t += crayon('yellow', '英语语法', 39, 72, modAct('sx-eng'), null, 4);
    t += crayon('green', '45分钟闯关', 55, 82, 'Tutor.startFocus()', null, 5);
  } else {
    t += crayon('green', 'START', 56, 4, "showPage('listen')", 'hd-start-crayon', 0);
    t += '<img class="hd-mascot" id="hd-mascot" style="left:49%;top:16%" src="' + heroImg + '" alt="Elsa 小兔">';
    t += '<div class="hd-bubble" style="left:78%;top:24%">今天读<br>(' + esc(book.title) + ')</div>';
    t += '<button type="button" class="hd-dot-step" data-station="1" style="left:34%;top:41%" onclick="uxIslandStep(\'listen\',' + n + ')"><i></i>听原声</button>';
    t += crayon('blue', '逐句跟读', 48, 51, "uxIslandStep('read'," + n + ")", null, 2);
    t += crayon('rose', '录音对比', 28, 61, "uxIslandStep('compare'," + n + ")", null, 3);
    t += crayon('yellow', '计算小练', 38, 71, modAct('calc'), null, 4);
    t += crayon('green', '思维小练', 56, 81, modAct('think'), null, 5);
    t += '<div class="hd-book-card" data-station="6" style="left:47%;top:92%" onclick="openListenArticle(' + n + ')">' + PEN_SVG + '<span>' + esc(book.title) + '</span></div>';
  }
  t += '<div class="hd-step-label" id="hd-step-label"></div>';
  t += '<div class="hd-sun-badge">' + sunSvg() + '</div>';
  trail.innerHTML = t;

  /* ===== 卡通形象随打卡进度沿 S 形路径逐站前进 =====
     站点 = 路径上的蜡笔/圆点节点，done() 读的都是真实打卡数据：
     今天完成的模块（stats.days[today].modules）、逐句跟读记录、听完打卡、专注计时。 */
  var STATIONS = isShawn ? [
    { name: '出发啦', x: 48, y: 16, done: function () { return true; } },
    { name: '第一站', x: 36, y: 40, done: function (s) { return s.md('sx-calc'); } },
    { name: '数学计算', x: 52, y: 50, done: function (s) { return s.md('sx-calc'); } },
    { name: '数学思维', x: 29, y: 61, done: function (s) { return s.md('sx-math'); } },
    { name: '英语语法', x: 39, y: 72, done: function (s) { return s.md('sx-eng'); } },
    { name: '45分钟闯关', x: 55, y: 82, done: function (s) { return s.focusDone; } }
  ] : [
    { name: '出发啦', x: 38, y: 20, done: function () { return true; } },
    { name: '听原声', x: 34, y: 41, done: function (s) { return s.md('listen') || s.shadowAny; } },
    { name: '逐句跟读', x: 48, y: 51, done: function (s) { return s.shadowAny || s.bookDoneToday; } },
    { name: '录音对比', x: 28, y: 61, done: function (s) { return s.shadowAll || s.reward || s.bookDoneToday; } },
    { name: '计算小练', x: 38, y: 71, done: function (s) { return s.md('calc'); } },
    { name: '思维小练', x: 56, y: 81, done: function (s) { return s.md('think'); } },
    { name: '今日绘本', x: 47, y: 92, done: function (s) { return s.md('read') || s.bookDoneToday; } }
  ];
  function stationSignals() {
    var ts = new Date(); ts.setHours(0, 0, 0, 0); ts = ts.getTime();
    var listenDone = {}, shadowDone = {}, reward = {};
    try { listenDone = typeof listenDoneMap === 'function' ? listenDoneMap() : (JSON.parse(lsGet('listen_done_v1') || '{}') || {}); } catch (e) {}
    try { shadowDone = JSON.parse(lsGet('shadow_done_v1') || '{}') || {}; } catch (e) {}
    try { reward = JSON.parse(lsGet('shadow_reward_v1') || '{}') || {}; } catch (e) {}
    var pre = 'a' + book.n + ':';
    var sKeys = Object.keys(shadowDone).filter(function (k) { return k.indexOf(pre) === 0; });
    var total = 1;
    try { total = (typeof listenSents === 'function' ? listenSents(book.en) : []).length || 1; } catch (e) {}
    var focusDone = false;
    try { var f = Number(localStorage.getItem('ux_focus_45_shawn') || 0); focusDone = f > 0 && f <= Date.now() && f >= ts; } catch (e) {}
    return {
      md: function (id) { try { return typeof moduleDone === 'function' ? !!moduleDone(id) : false; } catch (e) { return false; } },
      shadowAny: sKeys.length > 0,
      shadowAll: sKeys.length >= total,
      reward: !!reward['a' + book.n],
      bookDoneToday: !!(listenDone['a' + book.n] && Number(listenDone['a' + book.n]) >= ts),
      focusDone: focusDone
    };
  }
  var uxLastStep = -1;
  window.uxMascotSync = function (announce) {
    var tr = document.getElementById('hd-trail');
    var img = document.getElementById('hd-mascot');
    var lab = document.getElementById('hd-step-label');
    if (!tr || !img) return;
    var s = stationSignals();
    var flags = STATIONS.map(function (st) { try { return !!st.done(s); } catch (e) { return false; } });
    var doneCount = flags.filter(Boolean).length;
    var max = STATIONS.length - 1;
    var step = Math.min(doneCount, max);
    var cur = STATIONS[step];
    /* 形象站在当前站点右上方一点，避免盖住按钮；定位只改 left/top，走 CSS 过渡 */
    var mx = Math.max(12, Math.min(82, cur.x + 11));
    var my = Math.max(6, Math.min(88, cur.y - 4));
    img.style.left = mx + '%';
    img.style.top = my + '%';
    if (lab) {
      lab.style.left = mx + '%';
      lab.style.top = Math.min(96, my + 10) + '%';
      lab.innerHTML = '<b>第 ' + (step + 1) + ' / ' + STATIONS.length + ' 站 · ' + esc(cur.name) + '</b>' +
        '<span>已打卡 ' + doneCount + ' / ' + STATIONS.length + ' 站' + (step >= max ? ' · 全部通关 🎉' : '') + '</span>';
    }
    tr.querySelectorAll('[data-station]').forEach(function (el) {
      var i = +el.getAttribute('data-station');
      el.classList.toggle('hd-station-done', !!flags[i]);
      el.classList.toggle('hd-station-current', i === step);
    });
    var changed = uxLastStep >= 0 && step > uxLastStep;
    uxLastStep = step;
    if (changed) {
      img.classList.remove('hd-hop');
      void img.offsetWidth;
      img.classList.add('hd-hop');
      if (announce !== false && typeof toast === 'function') {
        toast((isShawn ? '🐻 小熊' : '🐰 小兔') + '走到「' + cur.name + '」啦！已打卡 ' + doneCount + ' 站');
      }
    }
    return { step: step, doneCount: doneCount, station: cur.name };
  };

  /* ===== 今日焦点卡（功能按钮全部保留） ===== */
  var focus = document.createElement('div');
  focus.id = 'ux-focus';
  focus.className = 'ux-focus-grid';
  if (isShawn) {
    focus.innerHTML =
      '<div class="ux-card ux-blue">' +
        '<div class="ux-eyebrow">数学计算 · 一元一次方程 → 移项变号 <span class="ux-badge">易错回炉</span></div>' +
        '<div class="ux-big-q">3x − 7 ＝ 2x ＋ 5</div>' +
        '<div class="ux-book-meta">今日练习：数学计算 3 组 · 30 题 ＋ 数学思维 ＋ 英语语法与背诵，45 分钟一题一题过</div>' +
        '<div class="ux-handwrite">✏️ Apple Pencil 手写解题步骤，一键批改逐步解析（保持原有题型与作答方式）</div>' +
        '<div class="ux-actions">' +
          '<button type="button" class="ux-btn primary" onclick="Tutor.startFocus()">🎯 45分钟逐题闯关 →</button>' +
          '<button type="button" class="ux-btn" onclick="openWrongBook()">错题本 · 语音讲解</button>' +
          '<button type="button" class="ux-btn" onclick="Tutor.open()">🦊 问答答疑</button>' +
        '</div>' +
      '</div>' +
      '<div class="ux-side">' +
        '<div class="ux-card ux-cream">' +
          '<div class="ux-side-head"><span class="ux-mascot-box"><img class="ux-mascot" src="./assets/fox-teacher.png?v=67" alt="小狐狸老师"></span>' +
          '<div><div class="ux-side-title">小狐狸老师 · 解题思路卡</div><div class="ux-side-sub">流式语音讲题 · 可随时追问</div></div></div>' +
          '<ol class="ux-steps"><li>含 x 的项移到左边，记得变号</li><li>常数项移到右边，合并同类项</li><li>系数化 1，代回检验</li></ol>' +
          '<div class="ux-tipbox">先自己想 30 秒～ 答错自动由小狐狸流式语音讲解，还能一题一题追问。</div>' +
          '<div class="ux-links" style="margin-top:10px"><span onclick="Tutor.open()">🗣 语音追问</span><span onclick="Tutor.startFocus()">逐题闯关</span></div>' +
        '</div>' +
      '</div>';
  } else {
    var pair = sentPair(book, 0);
    var pair2 = sentPair(book, 1);
    var rateCur = (typeof listenRate === 'number') ? listenRate : 0.85;
    focus.innerHTML =
      '<div class="ux-card ux-cream">' +
        '<div class="ux-book-head">' +
          '<img class="ux-book-cover" src="' + esc(book.img) + '" alt="' + esc(book.title) + '">' +
          '<div style="flex:1;min-width:0">' +
            '<div class="ux-eyebrow">今日绘本 · #' + book.n + ' <span class="ux-badge">逐句中译</span></div>' +
            '<div class="ux-book-title">' + esc(book.title) + '</div>' +
            '<div class="ux-book-meta">' + (pair.en ? pair.en.split(/\s+/).length : 10) + ' 句 · 约 48 秒 · ' +
              '<span class="ux-voice">🎧 原版固定童声音频 · listen/audio/' + (book.n < 10 ? '0' + book.n : book.n) + '.mp3</span></div>' +
            '<div class="ux-rates">' +
              '<button type="button" class="ux-rate' + (Math.abs(rateCur - 0.7) < .01 ? ' on' : '') + '" onclick="listenSetRate(0.7);uxRefreshRates(0.7)">慢 0.7</button>' +
              '<button type="button" class="ux-rate' + (Math.abs(rateCur - 0.85) < .01 ? ' on' : '') + '" onclick="listenSetRate(0.85);uxRefreshRates(0.85)">中 0.85</button>' +
              '<button type="button" class="ux-rate' + (Math.abs(rateCur - 1) < .01 ? ' on' : '') + '" onclick="listenSetRate(1);uxRefreshRates(1)">快 1.0</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="ux-sent-box">' +
          '<div class="ux-eyebrow" style="margin-bottom:7px">逐句跟读 · 原句高亮 · 中文释义</div>' +
          '<div class="ux-sent-en">' + esc(pair.en) + '</div>' +
          '<div class="ux-sent-zh">' + esc(pair.zh) + '</div>' +
          (pair2.en ? '<div class="ux-sent-more">' + esc(pair2.en) + '<br>' + esc(pair2.zh) + '</div>' : '') +
        '</div>' +
        '<div class="ux-actions">' +
          '<button type="button" class="ux-btn primary" onclick="openListenArticle(' + book.n + ')">▶ 开始听读跟读</button>' +
          '<button type="button" class="ux-btn green" onclick="showPage(\'listen\')">📚 全部 100 本</button>' +
          '<button type="button" class="ux-btn" onclick="uxIslandStep(\'compare\',' + book.n + ')">🎙 录音对比</button>' +
        '</div>' +
      '</div>' +
      '<div class="ux-side"><div class="ux-card">' +
        '<div class="ux-side-head"><span class="ux-mascot-box"><img class="ux-mascot" src="' + coreImg + '" alt="彩铅小伙伴"></span>' +
        '<div><div class="ux-side-title">伴读小任务</div><div class="ux-side-sub">花园小兔陪你读</div></div></div>' +
        '<div class="ux-tipbox" style="margin-top:10px">' +
          (book.words && book.words.length ? '<b>生词：</b>' + esc(book.words.slice(0, 3).map(function (w) { return w[0]; }).join(' · ')) + '<br><br>' : '') +
          (book.q && book.q.length ? '<b>问答：</b>' + esc(book.q[0]) + (book.qZh && book.qZh[0] ? '<br>' + esc(book.qZh[0]) : '') : '先听童声，再逐句跟读～') +
        '</div>' +
      '</div></div>';
  }

  /* ===== 组装首页（顺序 = 参考图：胶囊 → 标签 → 标题 → 花盘 → 路径 → 卡片） ===== */
  var dash = document.getElementById('page-dashboard');
  if (dash) {
    [switcher, nav, head, flower, seedBar, trail, focus].forEach(function (el) {
      if (el) dash.appendChild(el);
    });
    /* Elsa 推荐书架（具体内容入口，与顶部标签的模块入口不重复） */
    if (!isShawn) {
      var shelf = document.createElement('div');
      shelf.id = 'ux-shelf';
      shelf.className = 'ux-shelf';
      var picks = [2, 6, 11, 100];
      var sHtml = '<span class="ux-shelf-lab">📚 今日书架</span>';
      picks.forEach(function (bn) {
        var a = LISTEN_ARTICLES.filter(function (x) { return x.n === bn; })[0];
        if (!a) return;
        sHtml += '<div class="ux-book-chip" onclick="openListenArticle(' + bn + ')">' +
          '<img src="' + esc(a.img) + '" alt=""><span><b>#' + bn + '</b><span>' + esc(a.title) + '</span></span></div>';
      });
      sHtml += '<div class="ux-more-chip" onclick="showPage(\'listen\')">查看全部 100 本 →</div>';
      shelf.innerHTML = sHtml;
      dash.appendChild(shelf);
    }
  }

  /* ===== 子页面顶部「回到闯关地图」：离开首页后仍随时能回到新界面 ===== */
  document.querySelectorAll('.page:not(#page-dashboard)').forEach(function (pg) {
    var bar = document.createElement('div');
    bar.className = 'ux-backbar';
    bar.innerHTML = '<button type="button" onclick="showPage(\'dashboard\')">← 回到闯关地图</button>' +
      '<button type="button" class="hd-mini-flower" onclick="uxGoFlower()">太阳花菜单</button>' +
      '<span>' + (isShawn ? 'Shawn · 45 分钟专注刷题' : 'Elsa · 英文绘本跟读专区') + '</span>';
    pg.insertBefore(bar, pg.firstChild);
  });
  /* 子页面也能一键回到向日葵放射菜单（所有页面共用） */
  window.uxGoFlower = function () {
    try { showPage('dashboard'); } catch (e) {}
    var f = document.querySelector('#page-dashboard .hd-flower');
    if (f && f.scrollIntoView) setTimeout(function () { f.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 80);
  };
  /* 花盘「📅 打卡记录」直达家长看板的全部打卡明细 */
  window.uxOpenCheckins = function () {
    try { if (window.ParentBoard) ParentBoard.open(); } catch (e) {}
    setTimeout(function () {
      var el = document.querySelector('#pb-content [data-checkins]');
      if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 160);
  };

  /* 阅读页标题增强 */
  var listenTip = document.querySelector('#page-listen .listen-tip');
  if (listenTip) {
    listenTip.innerHTML = '一天一篇，先听 <b>原版固定童声音频</b>（项目自带的 listen/audio/NN.mp3），再逐句看中文跟读对比。播放时原句高亮，每句可单独点听；不会用系统或在线语音替代。';
  }

  /* ===== 45 分钟专注倒计时 ===== */
  var FOCUS_KEY = 'ux_focus_45_shawn';
  window.uxToggleFocus = function () {
    var btn = document.querySelector('.hd-head button[onclick="uxToggleFocus()"]');
    var now = Date.now();
    var saved = 0;
    try { saved = Number(localStorage.getItem(FOCUS_KEY) || 0); } catch (e) {}
    if (saved > now) {
      try { localStorage.removeItem(FOCUS_KEY); } catch (e) {}
      if (btn) btn.textContent = '开始专注';
      uxTickFocus();
      if (typeof toast === 'function') toast('🎉 45 分钟专注完成！');
      return;
    }
    try { localStorage.setItem(FOCUS_KEY, String(now + 45 * 60 * 1000)); } catch (e) {}
    if (btn) btn.textContent = '暂停 / 结束';
    uxTickFocus();
    if (typeof toast === 'function') toast('⏱ 45 分钟专注开始，加油！');
  };
  function uxTickFocus() {
    var el = document.getElementById('ux-timer-text');
    if (!el) return;
    var saved = 0;
    try { saved = Number(localStorage.getItem(FOCUS_KEY) || 0); } catch (e) {}
    if (saved <= Date.now()) {
      el.textContent = '45:00 剩余';
      var btn = document.querySelector('.hd-head button[onclick="uxToggleFocus()"]');
      if (btn) btn.textContent = '开始专注';
      return;
    }
    var left = Math.ceil((saved - Date.now()) / 1000);
    el.textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0') + ' 剩余';
  }
  window.uxRefreshRates = function (r) {
    document.querySelectorAll('#ux-focus .ux-rate').forEach(function (b) {
      var t2 = b.textContent.indexOf('0.7') >= 0 ? 0.7 : (b.textContent.indexOf('0.85') >= 0 ? 0.85 : 1);
      b.classList.toggle('on', Math.abs(t2 - r) < 0.01);
    });
  };
  if (isShawn) { uxTickFocus(); setInterval(uxTickFocus, 1000); }

  /* ===== 打卡数据变化 → 立即让吉祥物前进一站 ===== */
  function wrapFn(obj, key) {
    if (!obj || typeof obj[key] !== 'function') return;
    var orig = obj[key];
    obj[key] = function () {
      var r = orig.apply(this, arguments);
      try { window.uxMascotSync(); } catch (e) {}
      return r;
    };
  }
  wrapFn(window, 'completeModule');
  wrapFn(window, 'listenMarkDone');
  wrapFn(window.ElsaShadowing, 'toggleDone');
  wrapFn(window.ElsaShadowing, 'playAll');
  try { window.addEventListener('storage', function () { window.uxMascotSync(); }); } catch (e) {}
  /* 兜底轮询：任何没走上述入口的打卡（如另一标签页、批改后自动记录）也能同步 */
  setInterval(function () { try { window.uxMascotSync(); } catch (e) {} }, 1500);
  window.uxMascotSync(false);
})();
