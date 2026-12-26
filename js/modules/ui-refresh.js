/* ==========================================================
   ELSA v36 · 儿童 App 炫彩界面层
   参考 Khan Academy Kids / Duolingo ABC / 伴鱼绘本 的视觉语言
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
      // listenTodayIndex() 返回的是数组下标，不是文章编号
      var ti = typeof listenTodayIndex === 'function' ? listenTodayIndex() : 0;
      return LISTEN_ARTICLES[ti] || LISTEN_ARTICLES[0];
    } catch (e) { return LISTEN_ARTICLES[0]; }
  }
  function doneBooks() {
    try {
      return Object.keys(typeof listenDoneMap === 'function' ? listenDoneMap() : {}).length;
    } catch (e) { return 0; }
  }
  function bookSentences(a) {
    try { return typeof listenSents === 'function' ? listenSents(a.en) : String(a.en).split(/(?<=[.!?])\s+/); }
    catch (e) { return []; }
  }
  function bookSentenceCount(a) { return bookSentences(a).length; }
  function bookDurationText(a) {
    try {
      var tm = (typeof LISTEN_TIMING !== 'undefined' && LISTEN_TIMING[String(a.n)]) || null;
      if (!tm || !tm.length) return '';
      var end = tm[tm.length - 1][1];
      if (!isFinite(end) || end <= 0) return '';
      return ' · 约 ' + Math.round(end) + ' 秒';
    } catch (e) { return ''; }
  }
  function homeQuestionHTML(book) {
    var pairs = [];
    if (typeof listenQuestionPairs === 'function') pairs = listenQuestionPairs(book);
    else pairs = (book.q || []).map(function (q, i) { return { q: q, zh: (book.qZh && book.qZh[i]) || '' }; });
    return pairs.map(function (p) { return esc(p.q) + (p.zh ? '<br>' + esc(p.zh) : ''); }).join('<br>');
  }
  function sentPair(a, idx) {
    try {
      var en = typeof listenSents === 'function' ? listenSents(a.en) : a.en.split(/(?<=[.!?])\s+/);
      var zh = LISTEN_SENT_ZH && LISTEN_SENT_ZH[String(a.n)] ? LISTEN_SENT_ZH[String(a.n)] : [];
      return { en: en[idx] || '', zh: zh[idx] || '' };
    } catch (e) { return { en: '', zh: '' }; }
  }

  /* ===== 装饰泡泡 ===== */
  var deco = document.createElement('div');
  deco.className = 'ux-deco';
  deco.innerHTML = '<div class="ux-sun"></div><div class="ux-bubble-a"></div><div class="ux-bubble-b"></div>';
  document.body.insertBefore(deco, document.body.firstChild);

  /* ===== 左侧学科轨道 ===== */
  var rail = document.createElement('aside');
  rail.className = 'ux-rail';
  var avatar = isShawn ? './assets/shawn-bear.png?v=44' : './assets/elsa-bunny.png?v=44';
  var streak = getStreak();
  var tabDefs = [
    { key: 'home', ico: '<img src="./assets/home-map.svg?v=44" alt="">', title: '闯关地图 · 首页', sub: '今日任务与书架', act: "showPage('dashboard')", hot: true }
  ];
  if (!isShawn) {
    tabDefs.push({ key: 'listen', ico: '🎧', title: '磨耳朵 · 绘本跟读', sub: '100+ 篇', act: "showPage('listen')", hot: true });
  }
  profile.modules.forEach(function (m) {
    if (!isShawn && m.id === 'listen') return; // 顶部已置顶「磨耳朵·绘本跟读」，避免重复入口
    tabDefs.push({ key: m.id, ico: m.icon, title: m.title, sub: m.sub, act: m.act });
  });
  if (isShawn) {
    tabDefs.push({ key: 'listen', ico: '🎧', title: '英文绘本跟读', sub: '100+ 篇', act: "showPage('listen')" });
  }
  var railHtml = '<div class="ux-rail-head" onclick="showPage(\'dashboard\')" title="回到今日闯关地图">' +
    '<img class="ux-avatar" src="' + avatar + '" alt="' + esc(profile.name) + '">' +
    '<div><div class="ux-rail-name">' + esc(profile.name) + '</div>' +
    '<div class="ux-rail-sub">' + (isShawn ? '初一' : '一年级') + ' · 每日练习</div></div></div>';
  railHtml += '<div class="ux-switch">' +
    '<button type="button" data-p="elsa" class="' + (isShawn ? '' : 'active') + '" onclick="switchProfile(\'elsa\')">Elsa</button>' +
    '<button type="button" data-p="shawn" class="' + (isShawn ? 'active' : '') + '" onclick="switchProfile(\'shawn\')">Shawn</button></div>';
  tabDefs.forEach(function (t) {
    railHtml += '<button type="button" class="ux-tab" data-ux="' + esc(t.key) + '" onclick="' + t.act + '">' +
      '<span class="ux-tab-ico">' + t.ico + '</span><span class="ux-tab-txt">' +
      '<div class="ux-tab-title">' + esc(t.title) + '</div>' +
      '<div class="ux-tab-sub">' + esc(t.sub) + '</div></span></button>';
  });
  railHtml += '<div class="ux-rail-spacer"></div><div class="ux-rail-foot">' +
    '<button type="button" class="ux-tab" data-ux="parent" onclick="ParentBoard.open()">' +
    '<span class="ux-tab-ico"><img src="./assets/parent-board.svg?v=44" alt=""></span><span class="ux-tab-txt"><div class="ux-tab-title">家长看板</div>' +
    '<div class="ux-tab-sub">专注 · 成长记录</div></span></button></div>';
  rail.innerHTML = railHtml;
  document.body.insertBefore(rail, document.body.firstChild.nextSibling || document.body.firstChild);

  function setActive(key) {
    rail.querySelectorAll('.ux-tab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-ux') === key);
    });
  }
  var dashActive = 'home';
  setActive(dashActive);

  /* 包裹原有导航函数，同步侧栏高亮（不改其业务行为） */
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

  /* ===== 仪表盘：炫彩大标题 + 焦点卡 + 闯关路径 ===== */
  var dash = document.getElementById('page-dashboard');
  if (dash) {
    var st = getStats();
    var totalStars = st.points || 0;
    var book = todayBook();
    var head = document.createElement('div');
    head.className = 'ux-head';
    if (isShawn) {
      head.innerHTML = '<div><span class="ux-crumb">初一 · 45 分钟专注刷题 · 保留全部成熟题库</span>' +
        '<h1 class="ux-title">稳扎稳打，练出解题路径</h1></div>' +
        '<div class="ux-pill"><span id="ux-timer-text">45:00 剩余</span>' +
        '<button type="button" onclick="uxToggleFocus()">开始专注</button></div>';
    } else {
      head.innerHTML = '<div><span class="ux-crumb">Elsa · 英文绘本阅读跟读专区</span>' +
        '<h1 class="ux-title">磨耳朵 · 每日绘本跟读</h1></div>' +
        '<div class="ux-pill"><span>书架共 100 本绘本</span></div>';
    }
    dash.insertBefore(head, dash.firstChild);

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
            '<div class="ux-side-head"><span class="ux-mascot-box"><img class="ux-mascot" src="./assets/fox-teacher.png?v=44" alt="小狐狸老师"></span>' +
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
              '<div class="ux-book-meta">' + bookSentenceCount(book) + ' 句' + bookDurationText(book) + ' · ' +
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
          '<div class="ux-side-head"><span class="ux-mascot-box"><img class="ux-mascot" src="./assets/elsa-bunny.png?v=44" alt="花园小兔伙伴"></span>' +
          '<div><div class="ux-side-title">伴读小任务</div><div class="ux-side-sub">花园小兔陪你读</div></div></div>' +
          '<div class="ux-tipbox" style="margin-top:10px">' +
            (book.words && book.words.length ? '<b>生词：</b>' + esc(book.words.slice(0, 3).map(function (w) { return w[0]; }).join(' · ')) + '<br><br>' : '') +
            (book.q && book.q.length ? '<b>问答：</b>' + homeQuestionHTML(book) : '先听童声，再逐句跟读～') +
          '</div>' +
        '</div></div>';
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

  /* ===== 闯关岛屿主视觉（开源项目 Pico English Island 的 Duolingo 岛屿地图手法） ===== */
    var island = document.createElement('div');
    island.id = 'ux-island';
    island.className = 'ux-island';
    var heroImg = isShawn ? './assets/shawn-bear.png?v=44' : './assets/elsa-bunny.png?v=44';
    var heroWord = isShawn ? '45 分钟，冲！' : '今天读《' + book.title + '》';
    function doneToday(id) { try { return typeof moduleDone === 'function' && moduleDone(id); } catch (e) { return false; } }
    function listenDoneToday() {
      try { return typeof listenDoneMap === 'function' && !!listenDoneMap()['a' + book.n]; } catch (e) { return false; }
    }
    function shadowDoneToday() {
      try {
        var m = JSON.parse(localStorage.getItem('shadow_done_v1::' + pid) || '{}') || {};
        var sents = bookSentences(book);
        return sents.length > 0 && sents.every(function (_, k) { return !!m['a' + book.n + ':' + k]; });
      } catch (e) { return false; }
    }
    // 关卡状态按今天的真实完成情况显示；每一关都能点进去，所以不再显示「锁定」
    var lv = isShawn
      ? [
          { x: 20, y: 72, ic: '➗', t: '数学计算', done: doneToday('sx-calc'), act: modAct('sx-calc') },
          { x: 37, y: 40, ic: '♟️', t: '数学思维', done: doneToday('sx-math'), act: modAct('sx-math') },
          { x: 55, y: 68, ic: '🔠', t: '英语语法', done: doneToday('sx-eng'), act: modAct('sx-eng') },
          { x: 73, y: 38, ic: '📖', t: '道法背诵', done: doneToday('sx-df'), act: modAct('sx-df') },
          { x: 90, y: 62, ic: '🦊', t: '小狐狸答疑', done: false, act: 'Tutor.open()' }
        ]
      : [
          { x: 20, y: 72, ic: '🌱', t: '听原声', done: listenDoneToday(), act: "uxIslandStep('listen'," + book.n + ")" },
          { x: 37, y: 40, ic: '📖', t: '逐句跟读', done: shadowDoneToday(), act: "uxIslandStep('read'," + book.n + ")" },
          { x: 55, y: 68, ic: '🎤', t: '录音对比', done: false, act: "uxIslandStep('compare'," + book.n + ")" },
          { x: 73, y: 38, ic: '➗', t: '计算小练', done: doneToday('calc'), act: modAct('calc') },
          { x: 90, y: 62, ic: '🧠', t: '思维小练', done: doneToday('think'), act: modAct('think') }
        ];
    if (isShawn) {
      ['sx-calc', 'sx-math', 'sx-eng', 'sx-df'].forEach(function (id, i) { lv[i].recheck = function () { return doneToday(id); }; });
    } else {
      lv[0].recheck = listenDoneToday;
      lv[1].recheck = shadowDoneToday;
      lv[3].recheck = function () { return doneToday('calc'); };
      lv[4].recheck = function () { return doneToday('think'); };
    }
    var currentSet = false;
    lv.forEach(function (n) {
      if (n.done) n.cls = 'done';
      else if (!currentSet) { n.cls = 'current'; currentSet = true; }
      else n.cls = 'todo';
    });
    var ih = '<div class="ux-island-sun"></div><div class="ux-cloud c1"></div><div class="ux-cloud c2"></div>' +
      '<svg class="ux-island-svg" viewBox="0 0 1000 330" preserveAspectRatio="none">' +
      '<path class="ux-road" d="M 200 240 C 300 240, 300 130, 370 132 S 480 230, 550 225 S 680 125, 730 126 S 850 205, 900 205"></path>' +
      '<path class="ux-road-line" d="M 200 240 C 300 240, 300 130, 370 132 S 480 230, 550 225 S 680 125, 730 126 S 850 205, 900 205"></path>' +
      '</svg>' +
      '<div class="ux-island-cap"><b>' + (isShawn ? '今日闯关路线 · 45 分钟' : '今日闯关路线 · 听 → 跟 → 练') + '</b>' +
      '<span>' + (isShawn ? '点关卡进入对应模块，一题一题过；45 分钟逐题闯关在下方卡片' : '点每一关进入对应环节：听 → 跟 → 比 → 练') + '</span></div>' +
      '<div class="ux-island-hero"><img src="' + heroImg + '" alt="伙伴"><div class="ux-hero-bubble">' + esc(heroWord) + '</div></div>';
    lv.forEach(function (n) {
      ih += '<button type="button" class="ux-level ' + n.cls + '" style="left:' + n.x + '%;top:' + n.y + '%" onclick="' + n.act + '">' +
        n.ic + '<small>' + esc(n.t) + '</small>' +
        (n.cls === 'done' ? '<span class="ux-lv-star">✓</span>' : '') + '</button>';
      if (n.cls === 'current') {
        ih += '<div class="ux-start-bubble" style="left:' + n.x + '%;top:calc(' + n.y + '% - 46px)" onclick="' + n.act + '">START</div>';
      }
    });
    island.innerHTML = ih;
    window.__uxIslandLevels = lv;
    island.querySelectorAll('.ux-level').forEach(function (b, i) { b.setAttribute('data-lv', String(i)); });
    dash.insertBefore(island, head.nextSibling);
    dash.insertBefore(focus, island.nextSibling);

    /* 今日学习路线：只放学习步骤，成长/天数/目标一律在家长看板 */
    var path = document.createElement('div');
    path.id = 'ux-path';
    path.className = 'ux-path';
    if (isShawn) {
      path.innerHTML = '<div class="ux-path-title">今日闯关路线 · 45 分钟一题一题过</div><div class="ux-path-row">' +
        '<div class="ux-node" onclick="' + modAct('sx-calc') + '"><span class="ux-node-no">1</span><span><div class="ux-node-t">数学计算</div><div class="ux-node-s">3 组 · 30 题</div></span></div>' +
        '<div class="ux-path-dash"></div>' +
        '<div class="ux-node" onclick="' + modAct('sx-math') + '"><span class="ux-node-no">2</span><span><div class="ux-node-t">数学思维</div><div class="ux-node-s">13 类 · 解题思路</div></span></div>' +
        '<div class="ux-path-dash"></div>' +
        '<div class="ux-node" onclick="' + modAct('sx-eng') + '"><span class="ux-node-no">3</span><span><div class="ux-node-t">英语语法</div><div class="ux-node-s">译林版 · 易错题库</div></span></div>' +
        '</div>';
    } else {
      path.innerHTML = '<div class="ux-path-title">今日跟读路线 · 听 → 跟 → 比</div><div class="ux-path-row">' +
        '<div class="ux-node" onclick="uxIslandStep(\'listen\',' + book.n + ')"><span class="ux-node-no">1</span><span><div class="ux-node-t">听原版音频</div><div class="ux-node-s">固定 MP3 · 不启用系统/在线语音</div></span></div>' +
        '<div class="ux-path-dash"></div>' +
        '<div class="ux-node" onclick="uxIslandStep(\'read\',' + book.n + ')"><span class="ux-node-no">2</span><span><div class="ux-node-t">逐句跟读</div><div class="ux-node-s">每句中文意思＋录音</div></span></div>' +
        '<div class="ux-path-dash"></div>' +
        '<div class="ux-node" onclick="uxIslandStep(\'compare\',' + book.n + ')"><span class="ux-node-no">3</span><span><div class="ux-node-t">回放对比</div><div class="ux-node-s">原版音频 vs 我的跟读</div></span></div>' +
        '</div>';
    }
    dash.insertBefore(path, focus.nextSibling);

    /* Elsa 推荐书架（具体内容入口，与左侧栏的模块入口不重复） */
    if (!isShawn) {
      var shelf = document.createElement('div');
      shelf.id = 'ux-shelf';
      shelf.className = 'ux-shelf';
      var picks = [2, 6, 11, 100];
      var sHtml = '<span class="ux-shelf-lab">📚 今日书架</span>';
      picks.forEach(function (n) {
        var a = LISTEN_ARTICLES.filter(function (x) { return x.n === n; })[0];
        if (!a) return;
        sHtml += '<div class="ux-book-chip" onclick="openListenArticle(' + n + ')">' +
          '<img src="' + esc(a.img) + '" alt=""><span><b>#' + n + '</b><span>' + esc(a.title) + '</span></span></div>';
      });
      sHtml += '<div class="ux-more-chip" onclick="showPage(\'listen\')">查看全部 100 本 →</div>';
      shelf.innerHTML = sHtml;
      dash.insertBefore(shelf, path.nextSibling);
    }
  }

  function subpageLabel(pg) {
    var who = isShawn ? 'Shawn' : 'Elsa';
    var t = pg.querySelector('.page-title');
    var name = t ? t.textContent.replace(/^[^\u4e00-\u9fffA-Za-z0-9]+/, '').trim() : '';
    if (pg.id === 'page-module') {
      var mt = document.getElementById('module-title');
      name = mt ? mt.textContent.replace(/^[^\u4e00-\u9fffA-Za-z0-9]+/, '').trim() : '';
    }
    return name ? who + ' · ' + name : who;
  }

  /* ===== 子页面顶部「回到闯关地图」：离开首页后仍随时能回到新界面 ===== */
  document.querySelectorAll('.page:not(#page-dashboard)').forEach(function (pg) {
    var bar = document.createElement('div');
    bar.className = 'ux-backbar';
    bar.innerHTML = '<button type="button" onclick="showPage(\'dashboard\')">← 回到闯关地图</button>' +
      '<span class="ux-backbar-label">' + esc(subpageLabel(pg)) + '</span>';
    pg.insertBefore(bar, pg.firstChild);
  });

  window.uxRefreshIsland = function () {
    var lv = window.__uxIslandLevels;
    var island = document.getElementById('ux-island');
    if (!lv || !island) return;
    // 重新读取今天的完成情况
    lv.forEach(function (n) { if (typeof n.recheck === 'function') n.done = n.recheck(); });
    var currentSet = false;
    lv.forEach(function (n) {
      if (n.done) n.cls = 'done';
      else if (!currentSet) { n.cls = 'current'; currentSet = true; }
      else n.cls = 'todo';
    });
    island.querySelectorAll('.ux-level').forEach(function (b) {
      var n = lv[+b.getAttribute('data-lv')];
      if (!n) return;
      b.classList.remove('done', 'current', 'todo', 'lock');
      b.classList.add(n.cls);
      var star = b.querySelector('.ux-lv-star');
      if (n.cls === 'done' && !star) b.insertAdjacentHTML('beforeend', '<span class="ux-lv-star">✓</span>');
      if (n.cls !== 'done' && star) star.remove();
    });
    var bubble = island.querySelector('.ux-start-bubble');
    var cur = lv.filter(function (n) { return n.cls === 'current'; })[0];
    if (bubble && cur) {
      bubble.style.left = cur.x + '%';
      bubble.style.top = 'calc(' + cur.y + '% - 46px)';
      bubble.setAttribute('onclick', cur.act);
    } else if (bubble && !cur) {
      bubble.style.display = 'none';
    }
  };
  (function () {
    var orig = window.showPage;
    if (typeof orig !== 'function') return;
    window.showPage = function () {
      var r = orig.apply(this, arguments);
      if (arguments[0] === 'dashboard') { try { window.uxRefreshIsland(); } catch (e) {} }
      return r;
    };
  })();

  function refreshBackbarLabels() {
    document.querySelectorAll('.page:not(#page-dashboard)').forEach(function (pg) {
      var lab = pg.querySelector('.ux-backbar-label');
      if (lab) lab.textContent = subpageLabel(pg);
    });
  }
  ['showPage', 'openModule'].forEach(function (fn) {
    var orig = window[fn];
    if (typeof orig === 'function') {
      window[fn] = function () {
        var r = orig.apply(this, arguments);
        try { refreshBackbarLabels(); setTimeout(refreshBackbarLabels, 120); } catch (e) {}
        return r;
      };
    }
  });

  /* 阅读页标题增强 */
  var listenTip = document.querySelector('#page-listen .listen-tip');
  if (listenTip) {
    listenTip.innerHTML = '一天一篇，先听 <b>原版固定童声音频</b>（项目自带的 listen/audio/NN.mp3），再逐句看中文跟读对比。播放时原句高亮，每句可单独点听；不会用系统或在线语音替代。';
  }

  /* ===== 45 分钟专注倒计时 ===== */
  var FOCUS_KEY = 'ux_focus_45_shawn';
  function focusBtn() { return document.querySelector('.ux-pill button[onclick="uxToggleFocus()"]'); }
  function focusSaved() { try { return Number(localStorage.getItem(FOCUS_KEY) || 0); } catch (e) { return 0; } }
  window.uxToggleFocus = function () {
    var btn = focusBtn();
    var now = Date.now();
    var saved = focusSaved();
    if (saved > now) {
      // 计时中再点一次是提前结束，不是完成
      try { localStorage.removeItem(FOCUS_KEY); } catch (e) {}
      if (btn) btn.textContent = '开始专注';
      uxTickFocus();
      if (typeof toast === 'function') toast('已结束本次专注');
      return;
    }
    try { localStorage.setItem(FOCUS_KEY, String(now + 45 * 60 * 1000)); } catch (e) {}
    if (btn) btn.textContent = '结束专注';
    uxTickFocus();
    if (typeof toast === 'function') toast('⏱ 45 分钟专注开始，加油！');
  };
  function uxTickFocus() {
    var el = document.getElementById('ux-timer-text');
    var saved = focusSaved();
    var btn = focusBtn();
    if (saved > 0 && saved <= Date.now()) {
      // 倒计时自然走完
      try { localStorage.removeItem(FOCUS_KEY); } catch (e) {}
      if (typeof toast === 'function') toast('🎉 45 分钟专注完成！');
      saved = 0;
    }
    if (saved <= Date.now()) {
      if (el) el.textContent = '45:00 剩余';
      if (btn) btn.textContent = '开始专注';
      return;
    }
    if (btn) btn.textContent = '结束专注';
    if (!el) return;
    var left = Math.ceil((saved - Date.now()) / 1000);
    el.textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0') + ' 剩余';
  }
  window.uxRefreshRates = function (r) {
    document.querySelectorAll('#ux-focus .ux-rate').forEach(function (b) {
      var t = b.textContent.indexOf('0.7') >= 0 ? 0.7 : (b.textContent.indexOf('0.85') >= 0 ? 0.85 : 1);
      b.classList.toggle('on', Math.abs(t - r) < 0.01);
    });
  };
  if (isShawn) { uxTickFocus(); setInterval(uxTickFocus, 1000); }
})();
