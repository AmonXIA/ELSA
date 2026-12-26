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
  var SHADOW_DB = 'elsa_shadow_rec_v1';
  var SHADOW_STORE = 'recs';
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
  var shadowRecs = {};       /* key = 孩子 + 绘本 + 句序号 → { url: blobURL } */
  var shadowDb = null;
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

  /* ===== 跟读录音持久化（IndexedDB）=====
     以前录音只放在内存 blobURL 里：切绘本、点「已跟读」触发重绘、刷新页面都会丢。
     现在每段录音按「孩子 + 绘本 + 句序号」存成 ArrayBuffer（iPad Safari 也支持），
     重开页面自动读回来；用 ArrayBuffer 而不是 Blob 是为了兼容 Safari 的 structured clone。 */
  function recBase() {
    try { return pk('shadow_rec_v1'); } catch (e) { return 'shadow_rec_v1::elsa'; }
  }
  function bookPrefix(n) { return recBase() + '::a' + n + ':'; }
  function recKey(i) { return bookPrefix(shadowCur ? shadowCur.n : 0) + i; }
  function recKeyOf(n, i) { return bookPrefix(n) + i; }
  function openRecDb() {
    if (shadowDb) return Promise.resolve(shadowDb);
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('这台设备不支持本地录音存储')); return; }
      var r = indexedDB.open(SHADOW_DB, 1);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains(SHADOW_STORE)) db.createObjectStore(SHADOW_STORE);
      };
      r.onsuccess = function () { shadowDb = r.result; resolve(shadowDb); };
      r.onerror = function () { reject(r.error || new Error('录音库打开失败')); };
      r.onblocked = function () { reject(new Error('录音库被其他页面占用')); };
    });
  }
  function recTx(mode, fn) {
    return openRecDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(SHADOW_STORE, mode), out;
        try { out = fn(tx.objectStore(SHADOW_STORE)); } catch (e) { reject(e); return; }
        tx.oncomplete = function () { resolve(out); };
        tx.onerror = function () { reject(tx.error || new Error('录音存取失败')); };
        tx.onabort = function () { reject(tx.error || new Error('录音存取被中断')); };
      });
    });
  }
  function toArrayBuffer(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error || new Error('录音读取失败')); };
      fr.readAsArrayBuffer(blob);
    });
  }
  function saveRec(key, blob) {
    return toArrayBuffer(blob).then(function (buf) {
      return recTx('readwrite', function (store) {
        store.put({ buf: buf, type: blob.type || 'audio/webm', t: Date.now() }, key);
      });
    });
  }
  function loadBookRecs(n) {
    var pre = bookPrefix(n);
    return recTx('readonly', function (store) {
      var out = [], req = store.openCursor();
      req.onsuccess = function () {
        var c = req.result;
        if (!c) return;
        if (String(c.key).indexOf(pre) === 0) out.push({ key: c.key, val: c.value });
        c.continue();
      };
      return out;
    }).then(function (list) {
      list.forEach(function (r) {
        try {
          var raw = r.val && (r.val.buf || r.val.blob);
          if (!raw) return;
          var blob = (raw instanceof Blob) ? raw : new Blob([raw], { type: (r.val && r.val.type) || 'audio/webm' });
          if (shadowRecs[r.key] && shadowRecs[r.key].url) { try { URL.revokeObjectURL(shadowRecs[r.key].url); } catch (e) {} }
          shadowRecs[r.key] = { url: URL.createObjectURL(blob) };
        } catch (e) {}
      });
      shadowSyncRows();
      shadowRefreshMyBtn();
    });
  }
  function clearBookRecs(n) {
    var pre = bookPrefix(n);
    shadowStopMy(true);
    Object.keys(shadowRecs).forEach(function (k) {
      if (k.indexOf(pre) !== 0) return;
      if (shadowRecs[k] && shadowRecs[k].url) { try { URL.revokeObjectURL(shadowRecs[k].url); } catch (e) {} }
      delete shadowRecs[k];
    });
    shadowSyncRows();
    shadowRefreshMyBtn();
    return recTx('readwrite', function (store) {
      var req = store.openCursor();
      req.onsuccess = function () {
        var c = req.result;
        if (!c) return;
        if (String(c.key).indexOf(pre) === 0) c.delete();
        c.continue();
      };
    });
  }
  function revokeRecUrls() {
    Object.keys(shadowRecs).forEach(function (k) {
      if (shadowRecs[k] && shadowRecs[k].url) { try { URL.revokeObjectURL(shadowRecs[k].url); } catch (e) {} }
    });
    shadowRecs = {};   /* 只清内存里的 URL，IndexedDB 里的录音不动 */
  }
  /* 云同步 / 完整备份用：导出、导入全部录音（ArrayBuffer，Safari 兼容） */
  function exportAllRecs() {
    return recTx('readonly', function (store) {
      var out = [], req = store.openCursor();
      req.onsuccess = function () {
        var c = req.result;
        if (!c) return;
        var v = c.value || {}, raw = v.buf || v.blob;
        if (raw && !(raw instanceof Blob)) {
          out.push({ key: String(c.key), type: v.type || 'audio/webm', t: v.t || 0, buf: raw });
        }
        c.continue();
      };
      return out;
    });
  }
  function importAllRecs(list) {
    return recTx('readwrite', function (store) {
      (list || []).forEach(function (r) {
        if (!r || !r.buf) return;
        store.put({ buf: r.buf, type: r.type || 'audio/webm', t: r.t || Date.now() }, String(r.key));
      });
      return (list || []).length;
    });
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
      /* 不能把 onstop 置空再 stop，否则刚录完的那一段会被直接丢掉 */
      stopRecording();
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
    var rec = shadowRecs[recKey(i)];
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
    $$('.sh-btn-rec').forEach(function (b) { b.classList.remove('busy'); });
    shadowSyncRows();
  }

  function shadowRecord(i) {
    if (shadowRecorder && shadowRecIdx === i) { stopRecording(); return; }
    shadowStop(true);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast('这台设备不支持网页录音，可以先用「▶ 听原声」逐句跟读');
      return;
    }
    var s = shadowSents[i];
    /* 一开始就锁定「哪本绘本的哪一句」：录音中途切篇也不会存错位置 */
    var key = recKey(i);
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
        if (shadowRecs[key] && shadowRecs[key].url) { try { URL.revokeObjectURL(shadowRecs[key].url); } catch (e) {} }
        shadowRecs[key] = { url: URL.createObjectURL(blob) };
        /* 立刻写进 IndexedDB：刷新、切绘本、关掉页面都不会再丢 */
        saveRec(key, blob).catch(function (err) {
          toast('这次打开还能听，但没能存到本机：' + (err && err.message ? err.message : '存储不可用'));
        });
        var row = $('.sh-row[data-i="' + i + '"]');
        if (row) row.classList.add('recorded');
        var btn = $('.sh-btn-rec[data-i="' + i + '"]');
        if (btn) { btn.classList.remove('busy'); btn.textContent = '🎤 重新录'; }
        shadowRefreshMyBtn();
        toast('第 ' + (i + 1) + ' 句录好并已保存；点「🔁 回放对比」对比原版童声，全部录完可点「🎙 听我的完整录音」');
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
    if (left === 0) {
      btn.className = 'sh-all-btn unlocked';
      btn.textContent = '🎧 听完整篇';
      if (txt) txt.textContent = '🎉 全部跟读完成！';
      if (box) { box.classList.add('unlocked'); box.classList.remove('compact'); }
    } else {
      btn.className = 'sh-all-btn locked';
      btn.textContent = '🔒 还差 ' + left + ' 句';
      if (txt) txt.textContent = '';
      if (box) { box.classList.remove('unlocked'); box.classList.add('compact'); }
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
    var pre = bookPrefix(shadowCur.n);
    return Object.keys(shadowRecs).filter(function (k) {
      return k.indexOf(pre) === 0 && shadowRecs[k] && shadowRecs[k].url;
    }).map(function (k) { return parseInt(k.slice(pre.length), 10); })
      .filter(function (i) { return !isNaN(i) && i >= 0 && i < shadowSents.length; })
      .sort(function (a, b) { return a - b; });
  }
  /* 从 IndexedDB 读回录音后，把每行的「已录 / 重新录」状态同步到界面 */
  function shadowSyncRows() {
    if (!shadowCur) return;
    $$('.sh-row').forEach(function (row) {
      var i = +row.getAttribute('data-i');
      var has = !!(shadowRecs[recKeyOf(shadowCur.n, i)] && shadowRecs[recKeyOf(shadowCur.n, i)].url);
      row.classList.toggle('recorded', has);
      var b = $('.sh-btn-rec', row);
      if (b && !b.classList.contains('busy')) b.textContent = has ? '🎤 重新录' : '🎤 我跟读';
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
    var clear = document.getElementById('sh-my-clear');
    if (shadowMyPlaying) {
      btn.className = 'sh-my-btn playing';
      btn.textContent = '⏹ 停止我的录音';
      if (txt) txt.textContent = info ? '🔊 第 ' + info.cur + ' / ' + info.total + ' 段' : '🔊 播放中…';
      if (box) box.classList.add('playing');
    } else if (list.length) {
      btn.className = 'sh-my-btn ready';
      btn.textContent = '🎙 听我的完整录音 (' + list.length + '/' + total + ')';
      if (txt) txt.textContent = '已录 ' + list.length + ' / ' + total + ' 句';
      if (box) box.classList.remove('playing');
    } else {
      btn.className = 'sh-my-btn locked';
      btn.textContent = '🎙 还没有录音';
      if (txt) txt.textContent = '';
      if (box) box.classList.remove('playing');
    }
    if (clear) clear.style.display = list.length ? '' : 'none';
    if (box) box.classList.toggle('compact', !txt || !txt.textContent);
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
      var rec = shadowRecs[recKey(i)];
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
          '<div class="sh-progress" id="shadow-progress">本篇已跟读 ' +
            shadowSents.filter(function (_, k) { return !!doneMap['a' + a.n + ':' + k]; }).length +
            ' / ' + shadowSents.length + ' 句</div>' +
        '</div>' +
      '</div>' +
      '<div class="sh-all" id="sh-all">' +
        '<span class="sh-all-txt"></span>' +
        '<button type="button" class="sh-all-btn locked" id="sh-all-btn" onclick="window.ElsaShadowing.playAll()">🔒 还差 ' + shadowSents.length + ' 句</button>' +
      '</div>' +
      '<div class="sh-my" id="sh-my">' +
        '<span class="sh-my-txt" id="sh-my-txt"></span>' +
        '<button type="button" class="sh-my-btn locked" id="sh-my-btn" onclick="window.ElsaShadowing.playMyAll()">🎙 还没有录音</button>' +
        '<button type="button" class="sh-my-clear" id="sh-my-clear" onclick="window.ElsaShadowing.clearMyRecs()" style="display:none">🗑 清空</button>' +
      '</div>' +
      '<div class="sh-list">' + shadowSents.map(function (s, i) {
        var key = 'a' + a.n + ':' + i;
        var done = !!doneMap[key];
        var rec = !!(shadowRecs[recKeyOf(a.n, i)] && shadowRecs[recKeyOf(a.n, i)].url);
        return '<div class="sh-row' + (done ? ' done' : '') + (rec ? ' recorded' : '') + '" data-i="' + i + '">' +
          '<div class="sh-no">' + (i + 1) + '</div>' +
          '<div class="sh-body">' +
            '<div class="sh-en">' + escapeHtml(s.en) + '</div>' +
            '<div class="sh-zh">' + escapeHtml(s.zh) + '</div>' +
            '<div class="sh-btns">' +
              '<button class="sh-btn sh-btn-play" data-i="' + i + '" onclick="window.ElsaShadowing.playSentence(' + i + ')">▶ 听原声</button>' +
              '<button class="sh-btn sh-btn-rec" data-i="' + i + '" onclick="window.ElsaShadowing.record(' + i + ')">' + (rec ? '🎤 重新录' : '🎤 我跟读') + '</button>' +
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
    /* 重新打开绘本时把本机保存的录音读回来 */
    loadBookRecs(a.n).catch(function (e) {
      console.log('[Shadowing] 读取本机录音失败：', e && e.message ? e.message : e);
    });
  }

  window.ElsaShadowing = {
    stop: shadowStop,
    playSentence: shadowPlaySentence,
    playAll: shadowPlayAll,
    playMyAll: shadowPlayMyAll,
    clearMyRecs: function () {
      if (!shadowCur) return;
      clearBookRecs(shadowCur.n).then(function () { toast('本篇录音已清空'); })
        .catch(function (e) { toast('清空失败：' + (e && e.message ? e.message : '存储不可用')); });
    },
    refreshAllBtn: shadowRefreshAllBtn,
    record: shadowRecord,
    compare: shadowCompare,
    toggleDone: shadowToggleDone,
    getSentences: function () { return shadowSents; },
    exportRecs: exportAllRecs,
    importRecs: importAllRecs,
    voiceLabel: VOICE_LABEL,
    init: function () {
      if (this._inited) return;
      this._inited = true;
      var origOpen = window.openListenArticle;
      if (typeof origOpen === 'function') {
        window.openListenArticle = function (n) {
          shadowStop(true);
          revokeRecUrls();          /* 只回收内存 URL，录音数据仍在本机 */
          shadowCur = null; shadowSents = [];
          forceOriginalVoice();
          origOpen(n);
          enhanceArticle(n);       /* 内部会把该绘本的录音从本机读回来 */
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
