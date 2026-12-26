/* ============================================================
 * 磨耳朵 · 逐句跟读 + 每句中文意思（v35）
 * 语音锁定：只播放项目自带的原版固定童声音频 listen/audio/NN.mp3（非 TTS 实时合成）
 *          逐句播放从 LISTEN_TIMING 对应区间截取同一段原版音频，不用系统/在线音色替代。
 * 图片保留：listen/NN.jpg 绘本封面原样显示，跟读面板同步展示。
 * 原数据不动：js/data-listen.js、js/data-listen-timing.js、listen/ 均不改写。
 * ============================================================ */
(function () {
  'use strict';

  var SHADOW_DONE_KEY = 'shadow_done_v1';
  var SHADOW_REWARD_KEY = 'shadow_reward_v1';
  var VOICE_LABEL = '原版固定童声音频 · listen/audio/NN.mp3';

  var shadowAudio = null;
  var shadowRecAudio = null;
  var shadowRecorder = null;
  var shadowRecIdx = -1;
  var shadowRecTimer = null;
  var shadowFallbackTimer = null;
  var shadowDoneTimer = null;
  /* 播放代次：每次新播放自增，旧 audio 的 loadedmetadata/seeked 回调据此失效，
     否则被 shadowStop 丢弃的实例还会自己 play()，连点就变成多路齐放。 */
  var shadowPlayToken = 0;
  var shadowLastTap = { i: -1, t: 0 };
  /* 自己录音的连播代次：与原版播放互斥，切换/停止时自增即可整体失效 */
  var shadowMyToken = 0;
  var shadowMyPlaying = false;
  var shadowMyGapTimer = null;
  var shadowRecs = {};
  var shadowCur = null;
  var shadowSents = [];

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function pad(n) { return String(n).padStart(2, '0'); }

  function shadowDoneMap() {
    try { return JSON.parse(lsGet(SHADOW_DONE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function shadowSaveDone(map) {
    try { localStorage.setItem(pk(SHADOW_DONE_KEY), JSON.stringify(map)); } catch (e) {}
  }
  function forceOriginalVoice() {
    try {
      LISTEN_USE_FILE = true;          // 只用项目自带的原版固定音频文件
      listenEngine = 'sys';            // 锁定：AI 设置的在线音色只给小狐狸答疑用，跟读不碰
    } catch (e) {}
  }

  /* 英文原句 + 逐句中译 + 原版音频时间轴，三者和现有 LISTEN_TIMING 1:1 对齐 */
  function getShadowSentences(a) {
    var n = a.n;
    var en = listenSents(a.en);
    var tm = (typeof LISTEN_TIMING !== 'undefined' && LISTEN_TIMING[n]) ? LISTEN_TIMING[n] : [];
    var timing = tm.map(function (x) { return [+x[0], +x[1]]; });
    var merge = (typeof LISTEN_SENT_MERGE !== 'undefined') && LISTEN_SENT_MERGE[String(n)];
    if (merge) {
      var i = merge[0], j = merge[1];
      en = en.slice(0, i).concat([en.slice(i, j + 1).join(' ')]).concat(en.slice(j + 1));
      if (timing.length > j) {
        timing = timing.slice(0, i).concat([[timing[i][0], timing[j][1]]]).concat(timing.slice(j + 1));
      }
    }
    var zh = (typeof LISTEN_SENT_ZH !== 'undefined' && LISTEN_SENT_ZH[String(n)]) || [];
    if (timing.length !== en.length) {
      // 新增绘本尚未提供时间轴时按句长估算，仍使用同一条原版 MP3
      var lens = en.map(function (s) { return Math.max(6, s.length); });
      var sum = lens.reduce(function (x, y) { return x + y; }, 0) || 1;
      var acc = 0;
      timing = lens.map(function (L) {
        var st = acc / sum * 48; acc += L;
        return [st, acc / sum * 48];
      });
    }
    return en.map(function (s, idx) {
      return {
        en: s,
        zh: zh[idx] || '（待补中文意思）',
        start: timing[idx] ? timing[idx][0] : 0,
        end: timing[idx] ? timing[idx][1] : 0
      };
    });
  }

  function shadowStop(silent) {
    shadowClearTimers();
    shadowPlayToken++;
    shadowStopMy(true);
    if (shadowRecorder) {
      try { shadowRecorder.onstop = null; shadowRecorder.stop(); } catch (e) {}
      shadowRecorder = null; shadowRecIdx = -1;
    }
    if (shadowAudio) {
      var oldA = shadowAudio;
      shadowAudio = null;
      try { oldA.pause(); oldA.src = ''; } catch (e) {}
    }
    if (shadowRecAudio) {
      var oldR = shadowRecAudio;
      shadowRecAudio = null;
      try { oldR.onended = oldR.onerror = null; oldR.pause(); oldR.src = ''; } catch (e) {}
    }
    shadowHighlight(-1);
    $$('.sh-btn-play, .sh-btn-rec, .sh-btn-cmp').forEach(function (b) { b.classList.remove('busy'); });
    if (!silent) toast('已停止跟读播放');
  }
  function shadowClearTimers() {
    if (shadowFallbackTimer) { clearTimeout(shadowFallbackTimer); shadowFallbackTimer = null; }
    if (shadowRecTimer) { clearTimeout(shadowRecTimer); shadowRecTimer = null; }
    if (shadowDoneTimer) { clearTimeout(shadowDoneTimer); shadowDoneTimer = null; }
    if (shadowMyGapTimer) { clearTimeout(shadowMyGapTimer); shadowMyGapTimer = null; }
  }
  function shadowHighlight(i) {
    $$('.ls-sent-wrap, .sh-row').forEach(function (el) {
      el.classList.toggle('on', i >= 0 && +el.getAttribute('data-i') === i);
    });
    $$('.sh-btn-play').forEach(function (b) {
      b.classList.toggle('busy', i >= 0 && +b.getAttribute('data-i') === i);
    });
  }

  /* 只从原版童声 MP3 的对应时间区间播放一句；绝不回退到系统或在线 TTS */
  function shadowPlaySentence(i, onDone, isCompare) {
    forceOriginalVoice();
    if (!shadowCur) return;
    var s = shadowSents[i];
    if (!s) return;
    /* 同一句 350ms 内连点只认第一次；回放对比内部调用不受限 */
    var now = Date.now();
    if (!isCompare && shadowLastTap.i === i && now - shadowLastTap.t < 350) return;
    shadowLastTap.i = i; shadowLastTap.t = now;
    shadowStop(true);
    var token = ++shadowPlayToken;
    shadowHighlight(i);
    var url = listenFileUrl(shadowCur.n);
    var audio = new Audio(url);
    shadowAudio = audio;
    audio.playbackRate = Math.max(0.5, Math.min(1.2, listenRate || 0.85));
    var begun = false, finished = false;
    function alive() { return token === shadowPlayToken && shadowAudio === audio && !finished; }
    function finish() {
      if (finished || token !== shadowPlayToken) return;
      finished = true;
      shadowClearTimers();
      try { audio.pause(); } catch (e) {}
      if (shadowAudio === audio) { try { audio.src = ''; } catch (e) {} shadowAudio = null; }
      shadowHighlight(-1);
      if (typeof onDone === 'function') onDone();
    }
    function begin() {
      if (begun || !alive()) return;
      begun = true;
      audio.play().catch(function (err) {
        if (!alive()) return;
        finished = true; shadowAudio = null; shadowHighlight(-1);
        toast('原版音频播放失败：' + (err && err.message ? err.message : '请点一下页面再试'));
      });
    }
    audio.addEventListener('loadedmetadata', function () {
      if (!alive()) return;
      try { audio.currentTime = s.start; } catch (e) {}
      if (s.start <= 0.01) begin();
    });
    audio.addEventListener('seeked', function () { if (alive()) begin(); });
    audio.addEventListener('timeupdate', function () {
      if (alive() && audio.currentTime >= s.end - 0.03) finish();
    });
    audio.addEventListener('ended', function () { if (alive()) finish(); });
    audio.addEventListener('error', function () {
      if (!alive()) return;
      finished = true; shadowAudio = null; shadowHighlight(-1);
      toast('原版固定音频缺失：' + url + '（跟读不使用其他音色替代，请把对应 MP3 放回 listen/audio/）');
    });
    audio.load();
    shadowFallbackTimer = setTimeout(function () { if (alive()) begin(); }, 800);
    if (!isCompare) {
      shadowDoneTimer = setTimeout(function () {
        // 超时兜底：一句最长不超过 30 秒
        if (alive()) finish();
      }, Math.max(8000, (s.end - s.start + 4) * 1000));
    }
  }

  function playShadowRec(i, onDone) {
    var rec = shadowRecs[i];
    if (!rec || !rec.url) {
      toast('还没有这一句的录音，先点「🎤 我跟读」');
      if (typeof onDone === 'function') onDone();
      return;
    }
    if (shadowRecAudio) {
      var old = shadowRecAudio;
      shadowRecAudio = null;
      try { old.onended = old.onerror = null; old.pause(); } catch (e) {}
    }
    var a = new Audio(rec.url);
    shadowRecAudio = a;
    function current() { return shadowRecAudio === a; }
    a.onended = function () {
      if (!current()) return;
      shadowRecAudio = null;
      if (typeof onDone === 'function') onDone();
    };
    a.onerror = function () {
      if (!current()) return;
      shadowRecAudio = null;
      toast('录音回放失败，请重新录一次');
      if (typeof onDone === 'function') onDone();
    };
    a.play().catch(function () {
      if (!current()) return;
      shadowRecAudio = null;
      if (typeof onDone === 'function') onDone();
    });
  }

  function stopRecording() {
    if (shadowRecTimer) { clearTimeout(shadowRecTimer); shadowRecTimer = null; }
    if (shadowRecorder && shadowRecorder.state !== 'inactive') {
      try { shadowRecorder.stop(); } catch (e) {}
    }
    shadowRecorder = null;
    shadowRecIdx = -1;
    $$('.sh-btn-rec').forEach(function (b) { b.classList.remove('busy'); b.textContent = '🎤 我跟读'; });
  }

  function shadowRecord(i) {
    if (shadowRecorder && shadowRecIdx === i) { stopRecording(); return; }
    shadowStop(true);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast('这台设备不支持网页录音，可以先用「▶ 听原声」逐句跟读');
      return;
    }
    var s = shadowSents[i];
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      var chunks = [];
      var mr;
      try { mr = new MediaRecorder(stream); } catch (e) {
        stream.getTracks().forEach(function (t) { t.stop(); });
        toast('录音初始化失败：' + e.message);
        return;
      }
      shadowRecorder = mr;
      shadowRecIdx = i;
      mr.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      mr.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        if (!chunks.length) return;
        var blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        if (shadowRecs[i] && shadowRecs[i].url) { try { URL.revokeObjectURL(shadowRecs[i].url); } catch (e) {} }
        shadowRecs[i] = { url: URL.createObjectURL(blob) };
        var row = $('.sh-row[data-i="' + i + '"]');
        if (row) row.classList.add('recorded');
        var btn = $('.sh-btn-rec[data-i="' + i + '"]');
        if (btn) { btn.classList.remove('busy'); btn.textContent = '🎤 重新录'; }
        shadowRefreshMyBtn();
        toast('第 ' + (i + 1) + ' 句录好了；点「🔁 回放对比」对比原版童声，全部录完可点「🎙 听我的完整录音」');
      };
      mr.start();
      var btn = $('.sh-btn-rec[data-i="' + i + '"]');
      if (btn) { btn.classList.add('busy'); btn.textContent = '⏹ 停止录音'; }
      var dur = Math.max(2.5, (s.end - s.start) / (listenRate || 0.85) + 2);
      shadowRecTimer = setTimeout(function () {
        if (shadowRecorder === mr) stopRecording();
      }, dur * 1000);
    }).catch(function () {
      toast('没拿到麦克风权限：在 Safari「设置 → 网站 → 麦克风」允许后重试');
    });
  }

  function shadowCompare(i) {
    shadowPlaySentence(i, function () {
      playShadowRec(i, function () {
        toast('刚才先听的是原版固定童声音频，再听的是你的跟读');
      });
    }, true);
  }

  /* 全部句子标记已跟读后，解锁「听完整篇」：播放同一条原版童声 MP3 的完整一遍 */
  function shadowLeftCount() {
    if (!shadowCur || !shadowSents.length) return 0;
    var map = shadowDoneMap();
    return shadowSents.filter(function (_, k) { return !map['a' + shadowCur.n + ':' + k]; }).length;
  }
  function shadowRefreshAllBtn() {
    var btn = document.getElementById('sh-all-btn');
    var box = document.getElementById('sh-all');
    if (!btn || !shadowCur) return;
    var left = shadowLeftCount();
    var txt = box ? box.querySelector('.sh-all-txt') : null;
    var mp3 = pad(shadowCur.n) + '.mp3';
    if (left === 0) {
      btn.className = 'sh-all-btn unlocked';
      btn.textContent = '🎧 听完整篇';
      if (txt) txt.textContent = '🎉 全部跟读完成！来听完整一遍原版童声（' + mp3 + '）';
      if (box) box.classList.add('unlocked');
    } else {
      btn.className = 'sh-all-btn locked';
      btn.textContent = '🔒 还差 ' + left + ' 句';
      if (txt) txt.textContent = '🎧 全部句子跟读完成后，解锁完整一遍原版童声（' + mp3 + '）';
      if (box) box.classList.remove('unlocked');
    }
  }
  function shadowPlayAll() {
    forceOriginalVoice();
    if (!shadowCur) return;
    var left = shadowLeftCount();
    if (left > 0) {
      toast('还差 ' + left + ' 句就解锁啦，把每句都点「⬜ 标记已跟读」');
      return;
    }
    shadowStop(true);
    var url = listenFileUrl(shadowCur.n);
    if (typeof listenPlayFile === 'function') {
      // 只播原版固定童声音频，失败也不回退系统/在线 TTS
      listenPlayFile(shadowCur, function () {
        toast('原版固定音频缺失：' + url + '（跟读不使用其他音色替代）');
      });
    }
  }

  /* ===== 录完以后，把自己每一句的录音按顺序连起来完整听一遍 =====
     只播 MediaRecorder 录下的 blob，绝不与原版童声 MP3 混音；
     没录的句子自动跳过；再点一次按钮即可停止。 */
  function shadowMyRecorded() {
    if (!shadowCur || !shadowSents.length) return [];
    return shadowSents.map(function (_, i) { return i; }).filter(function (i) {
      return !!(shadowRecs[i] && shadowRecs[i].url);
    });
  }
  function shadowMyMark(i) {
    $$('.sh-row, .ls-sent-wrap').forEach(function (el) {
      var on = i >= 0 && +el.getAttribute('data-i') === i;
      el.classList.toggle('on', on);
      el.classList.toggle('my-playing', on);
    });
    $$('.sh-btn-rec').forEach(function (b) {
      b.classList.toggle('busy', i >= 0 && +b.getAttribute('data-i') === i);
    });
  }
  function shadowRefreshMyBtn(info) {
    var btn = document.getElementById('sh-my-btn');
    var txt = document.getElementById('sh-my-txt');
    var box = document.getElementById('sh-my');
    if (!btn || !shadowCur) return;
    var list = shadowMyRecorded();
    var total = shadowSents.length;
    if (shadowMyPlaying) {
      btn.className = 'sh-my-btn playing';
      btn.textContent = '⏹ 停止我的录音';
      if (txt) txt.textContent = info
        ? '🔊 正在听我的完整录音：第 ' + info.cur + ' / ' + info.total + ' 段（绘本第 ' + (info.i + 1) + ' 句）'
        : '🔊 正在听我的完整录音…';
      if (box) box.classList.add('playing');
    } else if (list.length) {
      btn.className = 'sh-my-btn ready';
      btn.textContent = '🎙 听我的完整录音 (' + list.length + '/' + total + ')';
      if (txt) txt.textContent = '已录 ' + list.length + ' / ' + total + ' 句，把自己录的连起来完整听一遍' +
        (list.length === total ? '（🎉 全部录完啦）' : '（没录的句子自动跳过）');
      if (box) box.classList.remove('playing');
    } else {
      btn.className = 'sh-my-btn locked';
      btn.textContent = '🎙 还没有录音';
      if (txt) txt.textContent = '每句点「🎤 我跟读」录下来，之后就能把自己录的连起来完整听一遍';
      if (box) box.classList.remove('playing');
    }
  }
  function shadowStopMy(silent) {
    shadowMyToken++;
    if (shadowMyGapTimer) { clearTimeout(shadowMyGapTimer); shadowMyGapTimer = null; }
    var was = shadowMyPlaying;
    shadowMyPlaying = false;
    if (shadowRecAudio) {
      var old = shadowRecAudio;
      shadowRecAudio = null;
      try { old.onended = old.onerror = null; old.pause(); } catch (e) {}
    }
    shadowMyMark(-1);
    shadowRefreshMyBtn();
    if (was && !silent) toast('已停止我的录音回放');
  }
  function shadowPlayMyAll() {
    if (shadowMyPlaying) { shadowStopMy(); return; }
    var list = shadowMyRecorded();
    if (!list.length) { toast('还没有录音，先点每句的「🎤 我跟读」录下来'); return; }
    shadowStop(true);               // 停掉原版童声 / 回放对比，避免多路齐放
    var token = ++shadowMyToken;
    shadowMyPlaying = true;
    shadowRefreshMyBtn();
    var k = 0;
    function alive() { return token === shadowMyToken && shadowMyPlaying; }
    function done() {
      shadowMyPlaying = false;
      shadowMyMark(-1);
      shadowRefreshMyBtn();
      toast('🎧 你的完整跟读录音听完啦（共 ' + list.length + ' 句）');
    }
    function next() {
      if (!alive()) return;
      if (k >= list.length) { done(); return; }
      var i = list[k++];
      var rec = shadowRecs[i];
      if (!rec || !rec.url) { next(); return; }
      shadowRefreshMyBtn({ cur: k, total: list.length, i: i });
      shadowMyMark(i);
      var a = new Audio(rec.url);
      shadowRecAudio = a;
      var stepped = false;
      function step() {
        if (stepped || !alive()) return;
        stepped = true;
        if (shadowRecAudio === a) shadowRecAudio = null;
        try { a.onended = a.onerror = null; a.pause(); } catch (e) {}
        shadowMyGapTimer = setTimeout(function () { shadowMyGapTimer = null; next(); }, 130);
      }
      a.onended = step;
      a.onerror = step;
      a.play().catch(function () { step(); });
    }
    next();
  }

  function shadowToggleDone(i) {
    var map = shadowDoneMap();
    var key = 'a' + shadowCur.n + ':' + i;
    if (map[key]) delete map[key]; else map[key] = Date.now();
    shadowSaveDone(map);
    var btn = $('.sh-btn-done[data-i="' + i + '"]');
    if (btn) {
      btn.classList.toggle('done', !!map[key]);
      btn.textContent = map[key] ? '✅ 已跟读' : '⬜ 标记已跟读';
    }
    var total = shadowSents.length;
    var doneCount = shadowSents.filter(function (_, k) { return !!map['a' + shadowCur.n + ':' + k]; }).length;
    var prog = $('#shadow-progress');
    if (prog) prog.textContent = '本篇已跟读 ' + doneCount + ' / ' + total + ' 句';
    shadowRefreshAllBtn();
    if (doneCount === total) {
      toast('🎉 全部跟读完成！已解锁「🎧 听完整篇」');
      var rmap = {};
      try { rmap = JSON.parse(lsGet(SHADOW_REWARD_KEY) || '{}') || {}; } catch (e) {}
      if (!rmap['a' + shadowCur.n]) {
        rmap['a' + shadowCur.n] = Date.now();
        try { localStorage.setItem(pk(SHADOW_REWARD_KEY), JSON.stringify(rmap)); } catch (e) {}
        listenMarkDone(shadowCur.n);
        if (typeof completeModule === 'function') {
          completeModule('listen', '磨耳朵', 3, '逐句跟读《' + shadowCur.title + '》');
        }
      }
    }
  }

  /* 将逐句中文嵌入原阅读区，并把音频播放锁定到原版固定音频；封面图片原样保留 */
  function enhanceArticle(n) {
    var box = document.getElementById('listen-body');
    var a = LISTEN_ARTICLES.filter(function (x) { return x.n === n; })[0];
    if (!box || !a) return;
    forceOriginalVoice();
    shadowCur = a;
    shadowSents = getShadowSentences(a);

    // 确认绘本封面图片保留在原位
    var hero = $('.listen-hero', box);
    if (!hero) {
      var titleEl = $('.listen-title', box);
      if (titleEl) {
        var img = document.createElement('img');
        img.className = 'listen-hero';
        img.src = a.img;
        img.alt = '';
        (titleEl.parentNode || box).insertBefore(img, titleEl);
      }
    }

    var doneMap = shadowDoneMap();
    var textEl = $('.ls-text', box);
    if (textEl) {
      textEl.classList.add('ls-bilingual');
      textEl.innerHTML = shadowSents.map(function (s, i) {
        return '<div class="ls-sent-wrap" data-i="' + i + '">' +
          '<span class="ls-sent" data-i="' + i + '" onclick="window.ElsaShadowing.playSentence(' + i + ')">' + escapeHtml(s.en) + '</span>' +
          '<span class="ls-cn">' + escapeHtml(s.zh) + '</span></div>';
      }).join('');
    }

    var panel = document.createElement('div');
    panel.className = 'shadow-panel';
    panel.id = 'shadow-panel';
    panel.innerHTML =
      '<div class="sh-head">' +
        '<img class="sh-cover" src="' + a.img + '" alt="">' +
        '<div class="sh-head-txt">' +
          '<div class="sh-title">🗣 逐句跟读 · 每句中文意思</div>' +
          '<div class="sh-voice">🔒 ' + VOICE_LABEL + '　·　按原版音频逐句对齐</div>' +
          '<div class="sh-progress" id="shadow-progress">本篇已跟读 ' +
            shadowSents.filter(function (_, k) { return !!doneMap['a' + a.n + ':' + k]; }).length +
            ' / ' + shadowSents.length + ' 句</div>' +
        '</div>' +
      '</div>' +
      '<div class="sh-all" id="sh-all">' +
        '<span class="sh-all-txt">🎧 全部句子跟读完成后，解锁完整一遍原版童声（' + pad(a.n) + '.mp3）</span>' +
        '<button type="button" class="sh-all-btn locked" id="sh-all-btn" onclick="window.ElsaShadowing.playAll()">🔒 还差 ' + shadowSents.length + ' 句</button>' +
      '</div>' +
      '<div class="sh-my" id="sh-my">' +
        '<span class="sh-my-txt" id="sh-my-txt">每句点「🎤 我跟读」录下来，之后就能把自己录的连起来完整听一遍</span>' +
        '<button type="button" class="sh-my-btn locked" id="sh-my-btn" onclick="window.ElsaShadowing.playMyAll()">🎙 还没有录音</button>' +
      '</div>' +
      '<div class="sh-hint">点「▶ 听原声」听原版固定音频单句，点「🎤 我跟读」录音，再点「🔁 回放对比」；录完可点「🎙 听我的完整录音」把自己录的连起来听一遍。原版播放始终取自项目自带 ' +
      'listen/audio/' + pad(a.n) + '.mp3，不会用系统或在线语音合成替代。</div>' +
      '<div class="sh-list">' + shadowSents.map(function (s, i) {
        var key = 'a' + a.n + ':' + i;
        var done = !!doneMap[key];
        var rec = !!shadowRecs[i];
        return '<div class="sh-row' + (done ? ' done' : '') + (rec ? ' recorded' : '') + '" data-i="' + i + '">' +
          '<div class="sh-no">' + (i + 1) + '</div>' +
          '<div class="sh-body">' +
            '<div class="sh-en">' + escapeHtml(s.en) + '</div>' +
            '<div class="sh-zh">' + escapeHtml(s.zh) + '</div>' +
            '<div class="sh-btns">' +
              '<button class="sh-btn sh-btn-play" data-i="' + i + '" onclick="window.ElsaShadowing.playSentence(' + i + ')">▶ 听原声</button>' +
              '<button class="sh-btn sh-btn-rec" data-i="' + i + '" onclick="window.ElsaShadowing.record(' + i + ')">🎤 我跟读</button>' +
              '<button class="sh-btn sh-btn-cmp" data-i="' + i + '" onclick="window.ElsaShadowing.compare(' + i + ')">🔁 回放对比</button>' +
              '<button class="sh-btn sh-btn-done' + (done ? ' done' : '') + '" data-i="' + i + '" onclick="window.ElsaShadowing.toggleDone(' + i + ')">' +
                (done ? '✅ 已跟读' : '⬜ 标记已跟读') + '</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      }).join('') + '</div>';

    var firstSec = $('.listen-sec', box);
    /* 单篇内容包在 .listen-card 里，标题/小节都不是 #listen-body 的直接子节点，
       必须插到它们的真实父节点下，否则 insertBefore 抛错导致跟读面板不出现。 */
    if (firstSec) (firstSec.parentNode || box).insertBefore(panel, firstSec);
    else box.appendChild(panel);
    shadowRefreshAllBtn();
    shadowRefreshMyBtn();
  }

  window.ElsaShadowing = {
    stop: shadowStop,
    playSentence: shadowPlaySentence,
    playAll: shadowPlayAll,
    playMyAll: shadowPlayMyAll,
    refreshAllBtn: shadowRefreshAllBtn,
    record: shadowRecord,
    compare: shadowCompare,
    toggleDone: shadowToggleDone,
    getSentences: function () { return shadowSents; },
    voiceLabel: VOICE_LABEL,
    init: function () {
      if (this._inited) return;
      this._inited = true;
      var origOpen = window.openListenArticle;
      if (typeof origOpen === 'function') {
        window.openListenArticle = function (n) {
          shadowStop(true);
          Object.keys(shadowRecs).forEach(function (k) {
            try { if (shadowRecs[k] && shadowRecs[k].url) URL.revokeObjectURL(shadowRecs[k].url); } catch (e) {}
          });
          shadowCur = null; shadowSents = []; shadowRecs = {};
          forceOriginalVoice();
          origOpen(n);
          enhanceArticle(n);
        };
      }
      var origPaint = window.listenPaint;
      if (typeof origPaint === 'function') {
        window.listenPaint = function (updateBtn) {
          origPaint(updateBtn);
          var active = (typeof listenIdx !== 'undefined') ? listenIdx : -1;
          $$('.ls-sent-wrap').forEach(function (el) {
            el.classList.toggle('on', active >= 0 && +el.getAttribute('data-i') === active);
          });
        };
      }
      var origSpeakFrom = window.listenSpeakFrom;
      window.listenSpeakFrom = function (i) {
        if (shadowCur && shadowSents[i]) { shadowPlaySentence(i); return; }
        if (typeof origSpeakFrom === 'function') origSpeakFrom(i);
      };
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { window.ElsaShadowing.init(); });
  } else {
    window.ElsaShadowing.init();
  }
})();
