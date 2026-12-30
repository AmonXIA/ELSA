/* ===== 小狐狸 AI 流式语音讲解 · 问答式答疑 · 20分钟逐题闯关 =====
   依赖：复用 app.js 已有的 aiCfg / aiEndpoint / aiPost 设置与错题本存储，
   题库只读引用 data.js / app.js 的成熟题库，不改动任何题目数据。 */
(function () {
  'use strict';

  var FACE = './assets/fox-teacher.png?v=100';
  var FOCUS_SEC = 20 * 60;
  var state = {
    voiceOn: true, paused: false, speaking: false, unlocked: false, queue: [],
    ttsMode: '', ttsBroken: false, ttsAudio: null, ttsEl: null, ttsPending: null,
    messages: [], ctx: null, busy: false, abort: null, photo: null,
    focus: null, timer: null, full: false
  };

  function tuEsc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function tuToast(m) {
    try { if (typeof window.toast === 'function') { window.toast(m); return; } } catch (e) {}
    console.log('[Tutor]', m);
  }
  function cfg() {
    try { if (typeof window.aiCfg === 'function') return window.aiCfg() || {}; } catch (e) {}
    /* ⚙️ 接口设置保存的是 pk('math_ai_cfg_v1')（带当前孩子后缀），
       这里必须同时兼容带后缀与不带后缀两种键，否则会误报「还没填接口」。 */
    try {
      var raw = localStorage.getItem('math_ai_cfg_v1');
      if (!raw) {
        var prof = 'elsa';
        try {
          var q = (location.search.match(/[?&]p=(elsa|shawn)\b/) || [])[1];
          prof = q || localStorage.getItem('elsa_profile_v1') || 'elsa';
        } catch (e2) {}
        raw = localStorage.getItem('math_ai_cfg_v1::' + prof);
      }
      return JSON.parse(raw || '{}') || {};
    } catch (e) { return {}; }
  }
  function endpoint(u) {
    try { if (typeof window.aiEndpoint === 'function') return window.aiEndpoint(u); } catch (e) {}
    var x = (u || 'https://api.openai.com/v1/chat/completions').trim().replace(/\/+$/, '');
    if (/\/chat\/completions$/.test(x)) return x;
    if (/\/v\d+$/.test(x)) return x + '/chat/completions';
    if (/^https?:\/\/[^\/]+$/.test(x)) return x + '/v1/chat/completions';
    return x + '/chat/completions';
  }
  function norm(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/[\uFF01-\uFF5E]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[－—−–ー]/g, '-').replace(/[×✕✖＊]/g, '*').replace(/[÷／⁄∿]/g, '/')
      .replace(/[＋]/g, '+').replace(/[＝]/g, '=')
      .replace(/[，,]/g, ',').replace(/[。.]/g, '.')
      .replace(/\s+/g, '').toLowerCase();
  }

  /* ============ 语音：按句流式朗读（只用于 AI 讲解，绝不碰绘本原版童声） ============ */
  function voices() {
    if (!('speechSynthesis' in window)) return [];
    try { return window.speechSynthesis.getVoices() || []; } catch (e) { return []; }
  }
  function pickZhVoice() {
    var vs = voices();
    /* ⚙️ 里明确挑了本机音色就先用它；否则旧逻辑会永远取第一个中文音色（婷婷） */
    var want = String((cfg().ttsBrowserVoice) || '').trim();
    if (want) {
      var hit = vs.filter(function (v) {
        return v.voiceURI === want || v.name === want || (v.name || '').indexOf(want) >= 0 || (v.voiceURI || '').indexOf(want) >= 0;
      })[0];
      if (hit) return hit;
    }
    return vs.filter(function (v) { return /^zh/i.test(v.lang || ''); })[0]
      || vs.filter(function (v) { return /Chinese|中文|普通话|Huihui|Yaoyao|Kangkang|Xiaoxiao|Yunxi|Ting/i.test(v.name || ''); })[0]
      || null;
  }
  /* 朗读音色来源：online=配置优先、browser=只用本机、auto=本机中文音色优先。
     没显式设置时，只要配过语音服务就默认在线优先，避免本机装了婷婷就永远忽略音色方案。 */
  function voicePref() {
    var c = cfg();
    var p = String(c.ttsPrefer || '').trim();
    if (p === 'online' || p === 'browser') return p;
    return (c.ttsVoice || c.ttsUrl || c.ttsKey || c.ttsModel || c.ttsInstructions) ? 'online' : 'auto';
  }
  /* Edge 的在线神经中文音色（晓晓 XiaoxiaoNeural / 晓伊 / 云希）经常在页面
     加载后才由 voiceschanged 补齐，这里等它出现，能直接用上免费、接近真人的中文音色 */
  try {
    if ('speechSynthesis' in window && window.speechSynthesis.addEventListener) {
      window.speechSynthesis.addEventListener('voiceschanged', function () {
        var zh = pickZhVoice();
        if (zh && state.ttsMode !== 'online' && voicePref() !== 'online') {
          var s = document.getElementById('tu-status');
          if (s) s.textContent = '🔊 已检测到中文音色：' + (zh.name || zh.lang) + '（⚙️ 里可换成在线音色）';
        }
      });
    }
  } catch (e) {}
  function pickAnyVoice() {
    var vs = voices();
    return vs.filter(function (v) { return v.localService; })[0] || vs[0] || null;
  }
  /* 浏览器要求「用户手势」才允许发声；抽屉里任何点击都先解锁一次。
     同时 resume() 修复 Chrome/Edge 在 cancel() 之后 synthesis 卡在 paused 的问题。 */
  function unlockSpeech() {
    unlockMedia();
    playPendingAudio();
    try {
      if (!('speechSynthesis' in window)) return false;
      var s = window.speechSynthesis;
      s.resume();
      if (!state.unlocked) {
        state.unlocked = true;
        var u = new SpeechSynthesisUtterance(' ');
        u.volume = 0; u.rate = 1;
        try { s.speak(u); } catch (e) {}
      }
      return true;
    } catch (e) { return false; }
  }
  /* ===== iPad / iOS Safari 自动播放解锁 =====
     fetch 回调里 new Audio().play() 会被系统拦下（NotAllowedError），
     因为用户手势的「播放许可」只给手势中同步创建/播放的那个元素。
     做法：首次点击时播一段极短静音解锁同一个 <audio>，之后只换 src 复用；
     若仍被拦，记下 blob，等下一次真实点击（用户手势）再播。 */
  var ttsObjUrl = '', gestureHooked = false;
  function silentWavUri() {
    try {
      var n = 400, b = new Uint8Array(44 + n * 2), dv = new DataView(b.buffer);
      function put(o, s) { for (var i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); }
      put(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); put(8, 'WAVE'); put(12, 'fmt ');
      dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
      dv.setUint32(24, 8000, true); dv.setUint32(28, 16000, true); dv.setUint16(32, 2, true);
      dv.setUint16(34, 16, true); put(36, 'data'); dv.setUint32(40, n * 2, true);
      var s = '';
      for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
      return 'data:audio/wav;base64,' + btoa(s);
    } catch (e) { return ''; }
  }
  function unlockMedia() {
    if (state.ttsEl) return;
    var src = silentWavUri();
    if (!src) return;
    try {
      var a = new Audio();
      a.preload = 'auto'; a.src = src; a.volume = 0;
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function () {});
      state.ttsEl = a;
    } catch (e) {}
  }
  function playPendingAudio() {
    var p = state.ttsPending;
    if (!p) return;
    state.ttsPending = null;
    if (p.gen !== speechGen) return;
    playTtsBlob(p.blob, p.cb);
  }
  var speechGen = 0, speechFailCount = 0, speechFailLast = '';
  function stopSpeech() {
    speechGen++;
    state.queue = []; state.speaking = false; state.ttsBroken = false;
    /* 每次重新朗读都按最新设置重新决定用在线还是本机，别把上一次的 online 状态带过来 */
    state.ttsMode = '';
    sentBuf = ''; chunkBuf = ''; ttsCache = []; speechStarted = false;
    state.ttsPending = null;
    try {
      if (state.ttsAudio) { state.ttsAudio.pause(); state.ttsAudio = null; }
      if (state.ttsEl) { state.ttsEl.pause(); state.ttsEl.onended = null; state.ttsEl.onerror = null; }
      if (ttsObjUrl) { URL.revokeObjectURL(ttsObjUrl); ttsObjUrl = ''; }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.resume();
      }
    } catch (e) {}
  }
  function failHint(err) {
    var e = String(err || '');
    if (/402|balance is insufficient|余额不足/i.test(e)) return '硅基流动账户余额不足：去 cloud.siliconflow.cn 充值，或在活动中心领 16 元代金券（充值后这里不用改）';
    if (/404|not.?found|HTTP 404/i.test(e)) return '这个服务没有 /audio/speech，在 ⚙️ 里换「硅基流动 CosyVoice2」或「微软晓晓」音色方案';
    if (/401|403|invalid.*key|unauthor/i.test(e)) return '语音服务的 Key 不对或没权限，检查 ⚙️ 的「语音服务 Key」';
    if (/Failed to fetch|NetworkError|CORS|Load failed/i.test(e)) return '浏览器跨域被拦（CORS），该服务需允许网页直连，或改用自建音色代理';
    if (/NotAllowedError|play-blocked|audio-error/i.test(e)) return '浏览器拦住了自动播放：先点一下页面或右上角「语音开」，再重新提问即可';
    if (/no-start|synthesis-failed/i.test(e)) return '本机无中文音色，请在 ⚙️ 里选一个中文音色方案（硅基流动 / 微软晓晓），或给 Windows 装中文语音包';
    if (/no-config/i.test(e)) return '还没填语音服务 Key，在 ⚙️ 里补上（硅基流动的 Key 与聊天接口的 Key 不是同一个）';
    return '检查 ⚙️ 里的语音模型 / 音色名是否与该服务匹配';
  }
  function noteSpeechFail(err) {
    speechFailCount++;
    speechFailLast = String(err || '未知');
    try {
      var s = document.getElementById('tu-status');
      /* 之前只放行前 2 次，在线音色失败后状态栏会一直停在旧的 no-start 提示，
         用户以为「自动切在线」没生效 —— 这里始终显示最新一次的真实原因 */
      var hint = voicePref() === 'browser'
        ? '已设「只用本机语音包」：在 ⚙️ 里换一个本机音色，或把朗读音色来源改回在线音色'
        : failHint(err);
      if (s) s.textContent = '⚠️ 语音没能播放（' + (err || '未知') + '）：' + hint;
    } catch (e) {}
  }
  /* 浏览器没装中文语音包时的兜底：复用「接口设置」里同一个 OpenAI 兼容服务的
     /audio/speech（OpenAI / 硅基流动 / 部分兼容网关支持），不需要再加一家 API。 */
  function ttsUrl(u) {
    var x = (u || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '').replace(/\/audio\/speech$/, '');
    if (/\/v\d+$/.test(x)) return x + '/audio/speech';
    if (/^https?:\/\/[^\/]+$/.test(x)) return x + '/v1/audio/speech';
    return x + '/audio/speech';
  }
  function sttUrl(u) {
    var x = (u || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '').replace(/\/audio\/(speech|transcriptions)$/, '');
    if (/\/v\d+$/.test(x)) return x + '/audio/transcriptions';
    if (/^https?:\/\/[^\/]+$/.test(x)) return x + '/v1/audio/transcriptions';
    return x + '/audio/transcriptions';
  }
  /* 语音服务可以单独配（聊天用 DeepSeek、发音用中文音色服务），
     不填 ttsUrl / ttsKey 时回退到主接口的 url / key。 */
  function ttsCfg() {
    var c = cfg();
    var mainUrl = String(c.url || '').trim();
    var voiceUrl = String(c.ttsUrl || mainUrl).trim();
    /* 语音服务与聊天服务不同源时，绝不能误用聊天接口的 Key 去请求音色服务 */
    var separate = !!(c.ttsUrl && voiceUrl !== mainUrl);
    return {
      url: voiceUrl,
      key: String(c.ttsKey || (separate ? '' : c.key) || '').trim(),
      model: String(c.ttsModel || 'gpt-4o-mini-tts').trim(),
      voice: String(c.ttsVoice || 'coral').trim(),
      instructions: String(c.ttsInstructions || '').trim(),
      speed: parseFloat(c.ttsSpeed) || 1,
      separate: separate
    };
  }
  function ttsAvailable() { var c = ttsCfg(); return !!(c.key && c.url); }
  function ttsKeyMissing() {
    var c = ttsCfg();
    return !!(c.url && c.separate && !c.key && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(c.url));
  }
  /* 在线音色：合成与播放解耦，播当前段时提前合成下一段，段间不再等一次网络往返 */
  var ttsCache = [];
  function ttsFetch(text) {
    var c = ttsCfg();
    var body = { model: c.model, input: text, voice: c.voice, response_format: 'mp3' };
    /* instructions 只有 gpt-4o-mini-tts 支持；硅基流动 / Edge-TTS 代理不认这个字段会 400 */
    if (c.instructions && /gpt-4o-mini-tts/i.test(c.model)) body.instructions = c.instructions;
    if (c.speed && c.speed !== 1) body.speed = c.speed;
    return fetch(ttsUrl(c.url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (c.key || 'any') },
      body: JSON.stringify(body)
    }).then(function (res) {
      if (!res.ok) return res.text().then(function (raw) { throw new Error('HTTP ' + res.status + ' ' + String(raw).slice(0, 80)); });
      return res.blob();
    });
  }
  function prefetchSpeech(text) {
    if (!text || !ttsAvailable()) return;
    var gen = speechGen;
    ttsFetch(text).then(function (blob) {
      if (gen !== speechGen) return;
      ttsCache.push({ text: text, blob: blob });
      if (ttsCache.length > 4) ttsCache.shift();
    }).catch(function () {});
  }
  /* 复用解锁过的同一个 <audio>：iOS 上换 src 后仍可程序化播放 */
  function playTtsBlob(blob, cb) {
    var gen = speechGen;
    var a = state.ttsEl || new Audio();
    state.ttsEl = a;
    try {
      if (ttsObjUrl) URL.revokeObjectURL(ttsObjUrl);
      ttsObjUrl = URL.createObjectURL(blob);
      a.src = ttsObjUrl;
      a.volume = 1;
      try { a.currentTime = 0; } catch (e) {}
      a.onended = null; a.onerror = null;
      state.ttsAudio = a;
      a.onended = function () { if (state.ttsAudio === a) state.ttsAudio = null; cb(true); };
      a.onerror = function () { cb(false, 'audio-error'); };
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function (e) {
        if (gen !== speechGen) return;
        var name = (e && e.name) || 'play-blocked';
        if (/NotAllowedError|play-blocked|AbortError/i.test(name)) {
          state.ttsPending = { blob: blob, cb: cb, gen: gen };
          setStatus('🔇 自动播放被拦：点一下页面任意处就能继续听');
          return;
        }
        cb(false, name);
      });
    } catch (e) { cb(false, (e && e.message) || 'audio-error'); }
  }
  function onlineSpeak(text, cb) {
    var c = ttsCfg();
    if (!c.url) { cb(false, 'no-config'); return; }
    var cached = null;
    for (var i = 0; i < ttsCache.length; i++) {
      if (ttsCache[i].text === text) { cached = ttsCache[i].blob; ttsCache.splice(i, 1); break; }
    }
    if (cached) { playTtsBlob(cached, cb); return; }
    ttsFetch(text).then(function (blob) { playTtsBlob(blob, cb); })
      .catch(function (e) { cb(false, (e && e.message) || 'tts-failed'); });
  }
  function speakNext(attempt) {
    attempt = attempt || 0;
    if (!state.voiceOn || state.paused || state.ttsBroken || !state.queue.length) {
      if (!state.queue.length || state.ttsBroken) state.speaking = false;
      return;
    }
    state.speaking = true;
    var text = state.queue.shift();
    var gen = speechGen;
    var pref = voicePref();
    /* 单独配了音色服务但没填它的 Key：明确告知，别拿聊天接口的 Key 去撞 401 */
    if (!state.ttsMode && pref !== 'browser' && !pickZhVoice() && ttsKeyMissing()) {
      setStatus('⚠️ 已选「' + ttsCfg().model + '」音色，但还没填语音服务 Key：请在 ⚙️ 接口设置里填该服务自己的 Key');
      state.ttsBroken = true; state.queue = []; state.speaking = false;
      return;
    }
    /* 显式选了「在线音色优先」且配好了语音服务：直接走在线音色，
       即使本机有中文音色（婷婷）也不能顶掉用户在 ⚙️ 里选的音色方案 */
    if (!state.ttsMode && pref === 'online' && ttsAvailable()) {
      state.ttsMode = 'online';
      setStatus('🔊 正在朗读…');
    }
    /* 本机没有中文音色时直接用在线自然音色：不再先试两次本地合成，
       否则会先静默 3.6 秒并甩出一句误导性的 no-start 报错 */
    if (!state.ttsMode && pref !== 'browser' && !pickZhVoice() && ttsAvailable()) {
      state.ttsMode = 'online';
      setStatus('🔊 正在朗读…');
    }
    if (state.ttsMode === 'online') {
      onlineSpeak(text, function (ok, err) {
        if (gen !== speechGen) return;
        if (!ok) {
          noteSpeechFail(err);
          /* 在线音色失败就停下，别每句都重试一遍、把状态栏刷成循环报错 */
          state.ttsBroken = true; state.queue = []; state.speaking = false;
          return;
        }
        state.ttsBroken = false;
        speakNext(0);
      });
      /* 当前段在合成/播放的同时，把下一段先合成好，避免段与段之间干等一次请求 */
      if (state.queue.length) prefetchSpeech(state.queue[0]);
      return;
    }
    if (!('speechSynthesis' in window)) {
      if (ttsAvailable()) { state.ttsMode = 'online'; state.queue.unshift(text); speakNext(0); }
      else { noteSpeechFail('browser-no-tts'); }
      return;
    }
    var synth = window.speechSynthesis;
    var u = new SpeechSynthesisUtterance(text);
    u.rate = 1.03; u.pitch = 1.02; u.volume = 1;
    var zh = pickZhVoice();
    if (zh) { u.voice = zh; u.lang = zh.lang || 'zh-CN'; }
    else {
      /* 系统没装中文音色时，不能把 lang 硬设成 zh-CN —— Edge/Chrome 会直接
         synthesis-failed 且完全静音。退回到系统默认音色，还不行就换在线音色。 */
      var any = pickAnyVoice();
      if (any) { u.voice = any; u.lang = any.lang || ''; }
    }
    var settled = false, timer = null;
    function settle(ok, err) {
      if (settled || gen !== speechGen) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (ok) { speakNext(0); return; }
      noteSpeechFail(err);
      /* 失败先重试一次（语音列表可能刚加载完）；仍失败且已配接口就切在线音色，
         绝不能让 state.speaking 卡在 true 导致后续再也不发声 */
      if (attempt < 1 && state.voiceOn && !state.paused) {
        state.queue.unshift(text);
      } else if (pref !== 'browser' && ttsAvailable()) {
        state.ttsMode = 'online';
        state.queue.unshift(text);
        setStatus('🔊 已切换在线朗读');
      } else {
        state.ttsBroken = true; state.queue = [];
      }
      setTimeout(function () { speakNext(attempt + 1); }, 0);
    }
    u.onstart = function () { if (timer) { clearTimeout(timer); timer = null; } };
    u.onend = function () { settle(true); };
    u.onerror = function (e) { settle(false, (e && e.error) || 'synthesis-failed'); };
    try {
      synth.resume();
      synth.speak(u);
      /* 看门狗：speak 被自动播放策略拦截时不会触发任何事件，1.8s 后主动放行队列 */
      timer = setTimeout(function () {
        try { synth.cancel(); } catch (e) {}
        settle(false, 'no-start');
      }, 1800);
    } catch (e) { settle(false, 'exception'); }
  }
  /* 合并成 45 字以上的段落再合成：一句一次请求会让语调被切成一段一段，
     听起来特别「机器人」；成段合成才有真人的连贯停顿和语气。 */
  /* 结构化解答里有大量数学符号和分行，直接朗读会变成「念稿 / 念符号」。
     按字符映射成口语（逐字符独立，流式 delta 被切断也不会错配），
     文本显示仍是规范算式 —— 显示与朗读互不牺牲。 */
  var SPOKEN_MAP = {
    '∠': '角 ', '°': '度', '∴': '所以 ', '∵': '因为 ', '＝': ' 等于 ', '=': ' 等于 ',
    '−': ' 减 ', '－': ' 减 ', '-': ' 减 ', '×': ' 乘以 ', '·': ' 乘以 ', '÷': ' 除以 ',
    '²': ' 平方', '³': ' 立方', '√': ' 根号 ', '≠': ' 不等于 ', '≈': ' 约等于 ',
    '≤': ' 小于等于 ', '≥': ' 大于等于 ', '>': ' 大于 ', '<': ' 小于 ',
    '±': ' 正负 ', '→': ' 得到 ', '⇒': ' 所以 ', '【': '', '】': '', '[': '', ']': '',
    '*': '', '#': '', '`': '', '|': ''
  };
  function toSpoken(s) {
    var out = '';
    String(s || '').split('').forEach(function (ch) {
      out += Object.prototype.hasOwnProperty.call(SPOKEN_MAP, ch) ? SPOKEN_MAP[ch] : ch;
    });
    /* 连续大写字母拆开读（∠BCE → 角 B C E），避免 TTS 按英文单词乱读 */
    return out.replace(/([A-Z])(?=[A-Z])/g, '$1 ')
              .replace(/(\d+)\/(\d+)/g, '$2 分之 $1');
  }
  var sentBuf = '', chunkBuf = '', speechStarted = false;
  /* 结构化解答的小节标题只用于排版，朗读时不必念「读题」「思路」这些词 */
  var SECTION_WORD = /^(读题|题目|已知|思路|解题过程|分步解答|解答|步骤|答案|结论|最终结果|易错点|最容易错|举一反三|方法总结|小结)$/;
  function pushChunk() {
    if (!chunkBuf.trim()) return;
    speechStarted = true;
    /* 成句后再拆一次连续大写字母：流式 delta 可能把 ∠BCD 切成单个字符，
       逐 delta 的 toSpoken 无法拆开，这里在完整句子上补齐（角 B C D）。
       顺便去掉末尾孤立逗号（小节标题被剔除后容易留下），避免朗读出现怪停顿。 */
    var t = chunkBuf.trim()
      .replace(/[，,、；;\s]+$/, '')
      .replace(/([A-Z])(?=[A-Z])/g, '$1 ')
      .replace(/(\d+)\/(\d+)/g, '$2 分之 $1');
    chunkBuf = '';
    if (!t) return;
    state.queue.push(t);
    if (!state.speaking && !state.paused && !state.ttsBroken) speakNext();
  }
  function feedSpeech(delta, flush) {
    if (!state.voiceOn) return;
    sentBuf += toSpoken(delta);
    var m;
    while ((m = sentBuf.match(/^([^。！？!?；;\n]{2,}[。！？!?；;\n])/)) !== null) {
      var piece = m[1].replace(/\n/g, '，');
      sentBuf = sentBuf.slice(m[0].length);
      if (!SECTION_WORD.test(piece.replace(/[，,。！？!?；;\s]/g, ''))) chunkBuf += piece;
      /* 流式的重点是「边生成边出声」：首段 14 字就送合成（约生成 1 秒），
         之后再按 45 字成段，保持在线音色的连贯语调，不切成机器人短句。 */
      if (chunkBuf.length >= (speechStarted ? 45 : 14)) pushChunk();
    }
    /* 长时间没有句末标点也要按块朗读，避免整段憋到最后才出声 */
    if (!flush && sentBuf.length >= 60) {
      chunkBuf += sentBuf.replace(/\n/g, '，'); sentBuf = ''; pushChunk();
    }
    if (flush) { chunkBuf += sentBuf.trim().replace(/\n/g, '，'); sentBuf = ''; pushChunk(); }
  }

  /* ============ 抽屉 DOM ============ */
  function ensureUI() {
    if (document.getElementById('tutor-drawer')) return;
    var fab = document.createElement('button');
    fab.id = 'tutor-fab'; fab.type = 'button';
    fab.title = '小狐狸答疑'; fab.setAttribute('aria-label', '小狐狸答疑');
    fab.innerHTML = '<img src="' + FACE + '" alt="小狐狸老师"><i class="tu-pulse"></i>';
    fab.addEventListener('click', function () { Tutor.open(); });
    document.body.appendChild(fab);

    var d = document.createElement('div');
    d.id = 'tutor-drawer';
    d.innerHTML =
      '<div class="tu-panel" role="dialog" aria-label="小狐狸 AI 答疑">' +
        '<div class="tu-head">' +
          '<img src="' + FACE + '" alt="小狐狸老师">' +
          '<div class="tu-head-txt"><b>小狐狸老师 · 流式语音讲解</b><span id="tu-status">边生成边读给你听，可随时追问</span></div>' +
          '<button type="button" class="tu-head-btn on" id="tu-voice">🔊 语音开</button>' +
          '<button type="button" class="tu-head-btn" id="tu-full" title="全屏看题与讲解（识图答疑自动全屏）">⛶ 全屏</button>' +
          '<button type="button" class="tu-head-btn" id="tu-close">✕</button>' +
        '</div>' +
        '<div class="tu-ctx" id="tu-ctx" style="display:none"></div>' +
        '<div class="tu-photo-bar" id="tu-photo-bar" style="display:none"></div>' +
        '<div class="tu-split" id="tu-split" title="拖动调整左右比例（双击还原默认）"></div>' +
        '<div class="tu-msgs" id="tu-msgs"></div>' +
        '<div class="tu-inputbar">' +
          '<button type="button" class="tu-mic" id="tu-mic" title="点一下说话，自动转成文字">🎤</button>' +
          '<button type="button" class="tu-mic" id="tu-mic-online" title="在线听写：录音后用接口设置里的 /audio/transcriptions 识别（浏览器语音不可用时的备用）">🌐</button>' +
          '<button type="button" class="tu-cam" id="tu-photo" title="拍题：拍下或选择一张题目照片，小狐狸看图后流式语音讲解">拍题</button>' +
          '<input type="file" id="tu-photo-file" accept="image/*" style="display:none">' +
          '<input id="tu-input" type="text" placeholder="打字追问，或点「拍题」上传题目…" autocomplete="off">' +
          '<button type="button" id="tu-send">发送 ➤</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(d);

    /* 页面任意一次真实点击都用来解锁媒体、并续播被自动播放策略拦下的那一段 */
    if (!gestureHooked) {
      gestureHooked = true;
      document.addEventListener('click', function () { unlockMedia(); playPendingAudio(); }, true);
      document.addEventListener('touchend', function () { unlockMedia(); playPendingAudio(); }, true);
    }
    d.querySelector('#tu-close').addEventListener('click', closeDrawer);
    d.addEventListener('click', function (e) { if (e.target === d) closeDrawer(); });
    /* 任何一次真实点击都用来解锁浏览器语音（自动播放策略要求用户手势） */
    d.addEventListener('click', unlockSpeech, true);
    d.querySelector('#tu-voice').addEventListener('click', function () {
      state.voiceOn = !state.voiceOn;
      this.textContent = state.voiceOn ? '🔊 语音开' : '🔇 语音关';
      this.classList.toggle('on', state.voiceOn);
      if (!state.voiceOn) stopSpeech();
    });
    d.querySelector('#tu-full').addEventListener('click', function () { setFull(!state.full); });
    initSplit();
    /* 暂停 / 重听 / 试听 / 停止 / 接口设置 / 快捷提问等按钮整行移除：
       抽屉只保留「提问 + 拍题 + 听讲解」，减少孩子端的操作负荷。 */
    /* ===== 拍题：拍照 / 选一张题目照片 → 视觉模型读题 → SSE 流式讲解 + 逐句朗读 ===== */
    var photoFile = d.querySelector('#tu-photo-file');
    d.querySelector('#tu-photo').addEventListener('click', function () {
      if (state.busy) { tuToast('正在讲题，等这一轮结束再拍'); return; }
      photoFile.value = '';
      photoFile.click();
    });
    photoFile.addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f || state.busy) return;
      setStatus('正在整理题目照片…');
      compressPhoto(f).then(function (url) {
        setStatus('照片已就绪，框出要讲的那一题');
        openCrop(url);
      }).catch(function (err) {
        setStatus('题目照片读取失败：' + ((err && err.message) || err));
        tuToast('照片读取失败，换一张试试');
      });
    });
    /* 照片条缩略图 / 提问气泡里的题目图，点一下放大看 */
    d.addEventListener('click', function (e) {
      var im = e.target.closest ? e.target.closest('.tu-photo-bar img, .tu-me-photo') : null;
      if (im && im.src) openZoom(im.src);
    });
    renderPhoto();
    function send() {
      var inp = d.querySelector('#tu-input'), t = inp.value.trim();
      if (!t || state.busy) return;
      inp.value = ''; ask(t);
    }
    d.querySelector('#tu-send').addEventListener('click', send);
    d.querySelector('#tu-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') send(); });
    /* ===== 语音转文字：浏览器自带 Web Speech API（Chrome / Edge，无需额外 API Key） ===== */
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var rec = null, recOn = false;
    var mic = d.querySelector('#tu-mic');
    var mic2 = d.querySelector('#tu-mic-online');
    var MIC_TIPS = {
      'network': '浏览器语音识别要连云端服务，当前网络不通（国内常见）→ 点「🌐 在线听写」',
      'service-not-allowed': '浏览器语音服务被禁用 → 点「🌐 在线听写」',
      'not-allowed': '麦克风/语音权限被拒绝 → 点地址栏左侧锁形图标允许',
      'audio-capture': '没检测到麦克风设备 → 检查系统录音设备',
      'no-speech': '没听到声音 → 靠近麦克风再试一次',
      'aborted': '已取消，可重新点 🎤'
    };
    function micOff(tip) {
      recOn = false;
      mic.classList.remove('on');
      mic.textContent = '🎤';
      setStatus(tip || '边生成边读给你听，可随时追问');
    }
    function startBrowserRec() {
      try {
        rec = new SR();
        rec.lang = 'zh-CN';
        rec.continuous = false;
        rec.interimResults = true;
        var finalText = '';
        rec.onresult = function (ev) {
          var interim = '';
          for (var i = ev.resultIndex; i < ev.results.length; i++) {
            var t = ev.results[i][0].transcript;
            if (ev.results[i].isFinal) finalText += t;
            else interim += t;
          }
          var inp = d.querySelector('#tu-input');
          inp.value = finalText || interim;
          setStatus('🎙 正在听… ' + (finalText || interim));
        };
        rec.onerror = function (ev) {
          var err = ev.error || '未知原因';
          micOff('语音输入不可用：' + err + '。' + (MIC_TIPS[err] || '可直接打字'));
          tuToast('语音输入失败（' + err + '）：' + (MIC_TIPS[err] || '可直接打字'));
        };
        rec.onend = function () {
          if (!recOn) return;
          micOff();
          var inp = d.querySelector('#tu-input');
          var t = inp.value.trim();
          if (t) { setStatus('🎙 已转成文字，正在提问…'); setTimeout(function () { send(); }, 350); }
        };
        rec.start();
        recOn = true;
        mic.classList.add('on');
        mic.textContent = '⏹';
        setStatus('🎙 正在听… 说完自动转成文字并提问');
      } catch (e) {
        micOff();
        tuToast('无法启动麦克风：' + (e && e.message ? e.message : '未知错误'));
      }
    }
    if (!SR) {
      mic.title = '当前浏览器不支持语音输入，请用 Chrome / Edge 打开，或点「🌐 在线听写」';
      mic.addEventListener('click', function () { tuToast('语音输入需要 Chrome / Edge；也可以点「🌐 在线听写」或直接打字追问'); });
    } else {
      mic.addEventListener('click', function () {
        if (recOn) { try { rec.stop(); } catch (e) {} micOff(); return; }
        /* 先显式申请麦克风权限：Edge/Chrome 的 webkitSpeechRecognition 常因为
           站点没拿到录音权限而直接 audio-capture / not-allowed，点了没反应。 */
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
            try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
            startBrowserRec();
          }).catch(function (e) {
            micOff('🎤 麦克风权限未开启（' + (e && e.name ? e.name : 'denied') + '）：点地址栏左侧锁形图标允许麦克风，或点「🌐 在线听写」');
            tuToast('请先允许麦克风权限，再点 🎤 说话');
          });
        } else startBrowserRec();
      });
    }
    /* ===== 备用：在线听写（录音 + OpenAI 兼容 /audio/transcriptions）=====
       浏览器语音识别走云端服务，国内常被拦；这里用同一个接口设置转录，
       支持 whisper-1 / SenseVoice 等兼容模型，不需要额外一家 API。 */
    var onlineRec = null, onlineStream = null, onlineChunks = [], onlineOn = false;
    function onlineOff(tip) {
      onlineOn = false;
      mic2.classList.remove('on'); mic2.textContent = '🌐';
      if (tip) setStatus(tip);
    }
    mic2.addEventListener('click', function () {
      if (onlineOn) { try { onlineRec.stop(); } catch (e) {} return; }
      var c = cfg();
      if (!((c.sttKey || c.ttsKey || c.key) && (c.sttUrl || c.ttsUrl || c.url))) { tuToast('在线听写需要先在「⚙️ 接口设置」里填接口地址和 Key'); return; }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
        tuToast('这个浏览器不支持录音；可直接打字追问'); return;
      }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        onlineStream = stream; onlineChunks = [];
        var mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].filter(function (m) {
          try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; }
        })[0];
        onlineRec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        onlineRec.ondataavailable = function (e) { if (e.data && e.data.size) onlineChunks.push(e.data); };
        onlineRec.onstop = function () {
          try { onlineStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
          var blob = new Blob(onlineChunks, { type: onlineRec.mimeType || 'audio/webm' });
          onlineOff();
          if (!blob.size) { setStatus('没录到声音，再点 🌐 试一次'); return; }
          setStatus('🌐 正在识别录音…');
          var fd = new FormData();
          fd.append('file', blob, 'speech.webm');
          fd.append('model', c.sttModel || 'whisper-1');
          fetch(sttUrl(String(c.sttUrl || c.ttsUrl || c.url || '').trim()), {
            method: 'POST', headers: { 'Authorization': 'Bearer ' + (c.sttKey || c.ttsKey || c.key || 'any') }, body: fd
          }).then(function (r) {
            if (!r.ok) return r.text().then(function (t) { throw new Error('HTTP ' + r.status + ' ' + String(t).slice(0, 80)); });
            return r.json();
          }).then(function (j) {
            var t = j.text || (j.data && j.data.text) || '';
            if (!t) throw new Error('识别结果为空');
            d.querySelector('#tu-input').value = t;
            setStatus('🌐 已转成文字，正在提问…');
            setTimeout(function () { send(); }, 350);
          }).catch(function (e) {
            setStatus('🌐 在线听写失败：' + ((e && e.message) || e) + '，可直接打字');
            tuToast('在线听写失败，检查接口是否支持 /audio/transcriptions 与 CORS');
          });
        };
        onlineRec.start();
        onlineOn = true;
        mic2.classList.add('on'); mic2.textContent = '⏹';
        setStatus('🌐 正在录音… 再点一下结束并识别（最长 15 秒）');
        setTimeout(function () {
          if (onlineOn && onlineRec && onlineRec.state === 'recording') { try { onlineRec.stop(); } catch (e) {} }
        }, 15000);
      }).catch(function (e) {
        tuToast('拿不到麦克风权限：' + ((e && e.name) || 'denied'));
        setStatus('⚠️ 麦克风权限未开启：点地址栏锁形图标允许后重试');
      });
    });
  }

  /* ===== 识图答疑全屏：CSS 铺满视口 + 可用的话再调浏览器全屏 API =====
     全屏时宽屏左右分栏（左看题图、右听讲解），窄屏仍走紧凑上下布局。 */
  function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function overlayRoot() {
    var d = document.getElementById('tutor-drawer');
    var f = fsEl();
    return (f && d && f === d && d.classList.contains('show')) ? d : document.body;
  }
  function relocateOverlays() {
    var root = overlayRoot();
    ['tu-crop-layer', 'tu-zoom-layer', 'tu-org-layer'].forEach(function (id) {
      var l = document.getElementById(id);
      if (l && l.parentNode !== root) root.appendChild(l);
    });
  }
  function setFull(on) {
    var d = document.getElementById('tutor-drawer');
    if (!d) return;
    state.full = !!on;
    d.classList.toggle('full', !!on);
    d.classList.toggle('photo-mode', !!on && !!state.photo);
    if (on && state.photo) restoreSplit();   /* 恢复上次调好的左右比例 */
    var b = document.getElementById('tu-full');
    if (b) {
      b.textContent = on ? '⤢ 退出全屏' : '⛶ 全屏';
      b.title = on ? '退出全屏，回到侧边抽屉' : '全屏看题与讲解（识图答疑自动全屏）';
      b.classList.toggle('on', !!on);
    }
    try {
      if (on && d.classList.contains('show') && !fsEl() && (d.requestFullscreen || d.webkitRequestFullscreen)) {
        var p = (d.requestFullscreen || d.webkitRequestFullscreen).call(d);
        if (p && p.catch) p.catch(function () {});
      } else if (!on && fsEl() && (document.exitFullscreen || document.webkitExitFullscreen)) {
        var q = (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        if (q && q.catch) q.catch(function () {});
      }
    } catch (e) { /* 浏览器不支持真全屏时，CSS 全屏已足够 */ }
    /* 真全屏生效后顶层只渲染该元素，浮层必须挂到它下面才看得见 */
    setTimeout(relocateOverlays, 0);
    setTimeout(relocateOverlays, 320);
  }
  document.addEventListener('fullscreenchange', relocateOverlays);
  document.addEventListener('webkitfullscreenchange', relocateOverlays);

  /* ===== 全屏分栏：拖中间分隔条手动调左右比例，比例记在本机 ===== */
  var SPLIT_KEY = 'elsa_tutor_split_v1';
  var SPLIT_LEFT_MIN = 240, SPLIT_RIGHT_MIN = 320, SPLIT_GAP = 12;
  function splitPanel() {
    var d = document.getElementById('tutor-drawer');
    return d ? d.querySelector('.tu-panel') : null;
  }
  function splitLimits() {
    var p = splitPanel();
    var w = p ? p.getBoundingClientRect().width : window.innerWidth;
    return { min: SPLIT_LEFT_MIN, max: Math.max(SPLIT_LEFT_MIN, w - SPLIT_RIGHT_MIN - SPLIT_GAP) };
  }
  function applySplit(px, save) {
    var p = splitPanel(); if (!p) return;
    var l = splitLimits();
    var w = Math.round(Math.max(l.min, Math.min(l.max, Number(px) || l.min)));
    p.style.setProperty('--tu-photo-w', w + 'px');
    if (save) { try { localStorage.setItem(SPLIT_KEY, String(w)); } catch (e) {} }
  }
  function restoreSplit() {
    var p = splitPanel(); if (!p) return;
    var v = 0;
    try { v = parseInt(localStorage.getItem(SPLIT_KEY) || '0', 10) || 0; } catch (e) {}
    if (v) applySplit(v, false);
    else p.style.removeProperty('--tu-photo-w');
  }
  function initSplit() {
    var s = document.getElementById('tu-split');
    if (!s || s.getAttribute('data-ready')) return;
    s.setAttribute('data-ready', '1');
    var drag = null;
    function photoW() {
      var bar = document.getElementById('tu-photo-bar');
      return bar ? bar.getBoundingClientRect().width : window.innerWidth * .56;
    }
    s.addEventListener('pointerdown', function (e) {
      /* Apple Pencil 悬停不触发，必须真的按下/接触 */
      if (e.pointerType === 'pen' && !e.buttons && !e.pressure) return;
      if (getComputedStyle(s).display === 'none') return;
      drag = { x: e.clientX, w: photoW() };
      try { s.setPointerCapture(e.pointerId); } catch (er) {}
      document.body.classList.add('tu-splitting');
      e.preventDefault();
    });
    s.addEventListener('pointermove', function (e) {
      if (!drag) return;
      applySplit(drag.w + (e.clientX - drag.x), false);
      e.preventDefault();
    });
    function endDrag(e) {
      if (!drag) return;
      drag = null;
      document.body.classList.remove('tu-splitting');
      try { s.releasePointerCapture(e.pointerId); } catch (er) {}
      applySplit(photoW(), true);   /* 记下用户调好的比例 */
    }
    s.addEventListener('pointerup', endDrag);
    s.addEventListener('pointercancel', endDrag);
    s.addEventListener('dblclick', function () {
      try { localStorage.removeItem(SPLIT_KEY); } catch (e) {}
      var p = splitPanel();
      if (p) p.style.removeProperty('--tu-photo-w');
      tuToast('左右比例已还原');
    });
    /* 旋转屏幕 / 改窗口大小后，把已保存的宽度重新夹到可用范围内 */
    window.addEventListener('resize', function () {
      var p = splitPanel(); if (!p) return;
      var v = parseInt(getComputedStyle(p).getPropertyValue('--tu-photo-w'), 10);
      if (v) applySplit(v, false);
    });
  }

  /* 拍题模式：本次请求会额外带一张题目照片，历史里只留文字，避免每轮都重发大图 */
  var PHOTO_SYS = '\n用户上传了一张题目照片（可能是框选出来的某一道题）。请先看清照片里的题干、图形、数据和选项，再按下面精简结构讲，只讲重点、别展开太多：' +
    '\n【读题】一句话说清给了什么、求什么；只列最关键的已知条件（几何题写清角度、边长、位置关系），不要抄题干。' +
    '\n【思路】一句话讲「为什么想到这么做」，点出用到的定理或知识点，别直接跳到算式。' +
    '\n【分步解答】只写 2~3 步最关键推导，每步一句话，用「因为…所以…」点依据；算式单独一行，用 ∠ ° = + − × ÷ ² 等 Unicode 符号，分数写成 3/4。不要逐个选项排除、不要列单词释义。' +
    '\n【答案】每问的最终结果单独写一行。' +
    '\n【易错点】一句话说一个最容易错的地方和怎么避免。' +
    '\n几何题务必先按图中射线的位置顺序写清「谁在谁和谁之间」，只用相邻角做加减；题目有几问就答几问，不要漏问；' +
    '\n写完后把已知数值代入验算一次，确认最后结果是题目所求的那个角，别把邻补角、相邻角当成答案。' +
    '\n要求：全文不超过 180 字，每个小节标题独占一行，步骤与算式各自换行；不要用 LaTeX、# 号、Markdown 表格、emoji；' +
    '想清楚再写最终版，不要输出「我哪里错了 / 再想 / 重来 / 与前面不符」之类的自我检查和推翻过程。只输出讲解正文。' +
    '后续追问都围绕这张照片上的题目，不要换题，也不要每次重复同一段讲解。';
  function renderPhoto() {
    var bar = document.getElementById('tu-photo-bar');
    if (bar) {
      if (state.photo) {
        bar.style.display = 'flex';
        bar.innerHTML = '<div class="tu-photo-stage"><img src="' + state.photo + '" alt="题目照片"></div>' +
          '<span>📷 正在看这张题目照片 · 点图片可放大 · 可以继续打字或语音追问</span>' +
          '<em class="tu-split-tip">↔ 拖中间分隔条可调整左右比例（双击还原）</em>' +
          '<div class="tu-photo-acts">' +
            '<button type="button" class="primary" id="tu-photo-organize" title="把照片里的题整理成清晰文字，核对后加入错题本">📝 整理成题目 · 加错题本</button>' +
            '<button type="button" id="tu-photo-clear">移除</button>' +
          '</div>';
        var c = bar.querySelector('#tu-photo-clear');
        if (c) c.addEventListener('click', function () {
          state.photo = null;
          closeOrg();
          renderPhoto();
          setFull(false);          /* 离开识图答疑就回到侧边抽屉 */
        });
        var o = bar.querySelector('#tu-photo-organize');
        if (o) o.addEventListener('click', openOrg);
      } else { bar.style.display = 'none'; bar.innerHTML = ''; }
    }
    var b = document.getElementById('tu-photo');
    if (b) b.classList.toggle('on', !!state.photo);
    var d = document.getElementById('tutor-drawer');
    if (d) d.classList.toggle('photo-mode', !!state.photo && state.full);
  }
  function compressPhoto(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var im = new Image();
        im.onload = function () {
          var max = 1280, w = im.width, h = im.height;
          var s = Math.min(1, max / Math.max(w, h));
          var cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(w * s));
          cv.height = Math.max(1, Math.round(h * s));
          var g = cv.getContext('2d');
          g.fillStyle = '#fff';
          g.fillRect(0, 0, cv.width, cv.height);
          g.drawImage(im, 0, 0, cv.width, cv.height);
          resolve(cv.toDataURL('image/jpeg', 0.82));
        };
        im.onerror = function () { reject(new Error('照片解码失败')); };
        im.src = fr.result;
      };
      fr.onerror = function () { reject(new Error('照片读取失败')); };
      fr.readAsDataURL(file);
    });
  }
  function startPhotoExplain(url, question) {
    state.photo = url;
    state.ctx = null;
    renderCtx(null);
    renderPhoto();
    var d = document.getElementById('tutor-drawer');
    d.classList.add('show');
    setFull(true);               /* 识图答疑自动全屏，左边看题图、右边听讲解 */
    var box = document.getElementById('tu-msgs');
    box.innerHTML = '';
    state.messages = [{ role: 'system', content: SYS_TUTOR + PHOTO_SYS }];
    addMsg('sys', '🦊 收到题目照片，开始看图流式语音讲解…');
    setStatus('正在看图流式生成并逐句朗读…');
    ask(question || '这道题我不会，请先看图读题，再讲思路、关键步骤和最容易错的一个地方。', false);
  }

  /* ===== 拍题整理：把照片里的题转成清晰文字，核对后加入错题本 =====
     与小狐狸的流式讲解共用同一份 ⚙️ 接口设置 / 视觉模型，但独立走一次非流式 JSON 请求，
     不占用 state.busy、不打断正在进行的语音讲解；识别不出来也能手工补写题干。 */
  var ORG_SUBJECTS = [
    ['math', '数学'], ['eng', '英语'], ['chin', '语文'], ['df', '道法'],
    ['ls', '历史'], ['dl', '地理'], ['sw', '生物'], ['other', '其它']
  ];
  var orgBusy = false, orgAbort = null;

  function orgStatus(msg, bad) {
    var s = document.getElementById('tu-org-status');
    if (!s) return;
    s.textContent = msg;
    s.classList.toggle('bad', !!bad);
  }
  function orgField(id) { var e = document.getElementById(id); return e ? String(e.value || '').trim() : ''; }
  function setOrgField(id, v) { var e = document.getElementById(id); if (e) e.value = v == null ? '' : String(v); }

  function ensureOrgUI() {
    var l = document.getElementById('tu-org-layer');
    if (l) return l;
    l = document.createElement('div');
    l.className = 'tu-org-layer'; l.id = 'tu-org-layer';
    l.innerHTML = '<div class="tu-org-panel">' +
      '<div class="tu-org-head"><div><b>📝 把照片里的题整理成清晰题目</b>' +
        '<span>小狐狸先把图片转成文字，核对 / 改一改，再收进错题本</span></div>' +
        '<button type="button" data-org="close">✕</button></div>' +
      '<div class="tu-org-body">' +
        '<div class="tu-org-pic"><img id="tu-org-img" alt="刚拍的题目照片"><span>就是这张题图</span></div>' +
        '<div class="tu-org-fields">' +
          '<label>题干（整理后的清晰文字）<textarea id="tu-org-q" rows="4" placeholder="例如：已知 ∠AOB=90°，OC 在 ∠AOB 内部且 ∠AOC=35°，求 ∠BOC 的度数。"></textarea></label>' +
          '<div class="tu-org-grid">' +
            '<label>正确答案<input id="tu-org-a" type="text" placeholder="例如：55°"></label>' +
            '<label>知识点<input id="tu-org-topic" type="text" placeholder="例如：角的和差"></label>' +
            '<label>科目<select id="tu-org-subject">' +
              ORG_SUBJECTS.map(function (s) { return '<option value="' + s[0] + '">' + s[1] + '</option>'; }).join('') +
            '</select></label>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="tu-org-status" id="tu-org-status">正在读图…</div>' +
      '<div class="tu-org-actions">' +
        '<button type="button" data-org="again">🦊 重新整理</button>' +
        '<button type="button" data-org="add" class="primary">＋ 加入错题本</button>' +
        '<button type="button" data-org="close">关闭</button>' +
      '</div></div>';
    overlayRoot().appendChild(l);
    l.addEventListener('click', function (e) {
      if (e.target === l) { closeOrg(); return; }
      var b = e.target.closest ? e.target.closest('[data-org]') : null;
      if (!b) return;
      var a = b.getAttribute('data-org');
      if (a === 'close') closeOrg();
      if (a === 'again') organizePhoto();
      if (a === 'add') orgAddToWrongBook();
    });
    return l;
  }
  function openOrg() {
    if (state.busy) { tuToast('正在讲题，等这一轮结束再整理题目'); return; }
    if (!state.photo) { tuToast('先拍一张题目照片，再整理成题目'); return; }
    var l = ensureOrgUI();
    var im = l.querySelector('#tu-org-img');
    if (im) im.src = state.photo;
    l.classList.add('show');
    organizePhoto();
  }
  function closeOrg() {
    var l = document.getElementById('tu-org-layer');
    if (l) l.classList.remove('show');
    if (orgAbort) { try { orgAbort.abort(); } catch (e) {} orgAbort = null; }
    orgBusy = false;
  }
  function orgAddToWrongBook() {
    var q = orgField('tu-org-q');
    if (!q) { orgStatus('题干还没填：可以让小狐狸重新整理，也可以自己照着照片打一遍。', true); tuToast('先填好题干再加错题本'); return; }
    if (typeof window.addWrongItems !== 'function') { orgStatus('错题本接口不可用，请刷新页面再试。', true); return; }
    var n = window.addWrongItems([{
      q: q, answer: orgField('tu-org-a'), topic: orgField('tu-org-topic') || '小狐狸拍题',
      subject: orgField('tu-org-subject') || 'other'
    }], false);
    if (n) { closeOrg(); setStatus('已加入错题本，可以继续问小狐狸这道题～'); }
    else orgStatus('这道题已经在错题本里了，不用重复添加。', true);
  }
  /* 兼容模型偶尔带 Markdown 代码块 / 前后废话 / 返回单元素数组 */
  function parseOrgJson(text) {
    var t = String(text || '').replace(/```(?:json)?/gi, '').trim();
    var tries = [];
    var a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) tries.push(t.slice(a, b + 1));
    var c = t.indexOf('['), d = t.lastIndexOf(']');
    if (c >= 0 && d > c) tries.push(t.slice(c, d + 1));
    tries.push(t);
    for (var i = 0; i < tries.length; i++) {
      try {
        var v = JSON.parse(tries[i]);
        if (Array.isArray(v)) v = v[0];
        if (v && typeof v === 'object') return v;
      } catch (e) {}
    }
    return null;
  }
  async function organizePhoto() {
    if (orgBusy) return;
    if (!state.photo) { orgStatus('没有题目照片，先点「拍题」上传一张。', true); return; }
    var c = cfg();
    if (!c.key) {
      try { if (typeof window.openAiSettings === 'function') window.openAiSettings(); } catch (e) {}
      orgStatus('没读到接口配置：先在 ⚙️ 接口设置里填好接口地址与 API Key；也可以直接照着照片手打题干，不影响加错题本。', true);
      return;
    }
    orgBusy = true;
    var btn = document.querySelector('#tu-org-layer [data-org="again"]');
    if (btn) btn.disabled = true;
    orgStatus('🦊 正在把照片里的题读成清晰文字，稍等几秒…');
    var ctrl = new AbortController(); orgAbort = ctrl;
    var prompt = '请把照片里的这一道题整理成清晰的文字题目。要求：' +
      'q＝忠实照抄并规整题干，保留全部条件、数据和图形信息；有选项就逐条写进题干；' +
      '算式用 ∠ ° = − × ÷ ² 等 Unicode 符号，分数写 3/4，不要用 LaTeX、# 号、Markdown、emoji；' +
      '不要加题号、不要加自己的讲解。answer＝这题的正确答案（简明）。' +
      'topic＝对应知识点（如：移项变号 / 角的和差 / 一般过去时）。' +
      'subject＝只能从 math/eng/chin/df/ls/dl/sw/other 中选一个。' +
      '只输出一个 JSON 对象：{"q":"","answer":"","topic":"","subject":""}，不要解释文字、不要 Markdown 代码块。' +
      '如果照片里没有可辨认的题目，输出 {"q":""}。';
    var msgs = [
      { role: 'system', content: '你是严谨的题目整理助手，只负责把图片里的题目转成结构化 JSON，不解题、不输出任何其它内容。' },
      { role: 'user', content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: state.photo } }
      ] }
    ];
    /* 硅基流动不认 enable_thinking，带了直接 400；其余服务保留以关掉思考输出 */
    var withThinking = !/siliconflow/i.test(String(c.url || ''));
    var mkBody = function (wt) {
      var b = { model: c.model || 'Qwen/Qwen3-VL-32B-Instruct', temperature: 0.2, max_tokens: 700, messages: msgs };
      if (wt) { b.enable_thinking = false; b.thinking = { type: 'disabled' }; }
      return b;
    };
    var post = function (body) {
      return fetch(endpoint(c.url), {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + c.key },
        body: JSON.stringify(body)
      });
    };
    try {
      var res, rawErr = '';
      try { res = await post(mkBody(withThinking)); }
      catch (e) { throw new Error('连不上接口（' + (e && e.name ? e.name : 'network') + '）。检查网络、接口地址，或服务是否允许网页直连（CORS）。'); }
      if (!res.ok) rawErr = await res.text().catch(function () { return ''; });
      if (!res.ok && res.status === 400 && /enable_thinking|does not support parameter|"thinking"/i.test(rawErr)) {
        res = await post(mkBody(false)); rawErr = '';
        if (!res.ok) rawErr = await res.text().catch(function () { return ''; });
      }
      if (!res.ok) {
        if (res.status === 402 || /balance is insufficient/i.test(rawErr)) throw new Error('账户余额不足（HTTP 402），到 cloud.siliconflow.cn 充值后再试');
        if (res.status === 400 && /image|vision|multimodal|不支持图片/i.test(rawErr)) throw new Error('当前模型不支持看图片，请在 ⚙️ 接口设置里换成视觉模型');
        throw new Error('接口返回 HTTP ' + res.status + '：' + rawErr.slice(0, 180));
      }
      var j = await res.json();
      var text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
      var v = parseOrgJson(text);
      if (!v || !String(v.q || '').trim()) {
        orgStatus('没读出清晰的题目（也可能模型没按 JSON 返回）。可以点「重新整理」再试，或直接照着照片手打题干后加入错题本。', true);
        return;
      }
      setOrgField('tu-org-q', String(v.q).trim());
      setOrgField('tu-org-a', v.answer || '');
      setOrgField('tu-org-topic', v.topic || '');
      var sub = String(v.subject || '').toLowerCase();
      if (ORG_SUBJECTS.some(function (s) { return s[0] === sub; })) setOrgField('tu-org-subject', sub);
      orgStatus('🦊 整理好啦：核对一下题干、正确答案和科目（都可以改），再点「加入错题本」。');
    } catch (e) {
      var msg = (e && e.message) ? String(e.message) : String(e);
      if (!/abort/i.test(msg)) orgStatus('整理失败：' + msg + '。可以直接照着照片手打题干，不影响加错题本。', true);
    } finally {
      orgBusy = false; orgAbort = null;
      if (btn) btn.disabled = false;
    }
  }

  /* ===== 框选：拍下整页后拖框圈出要讲的那一题 ===== */
  var cropSrc = '', cropDrag = null;
  function ensureCropUI() {
    if (document.getElementById('tu-crop-layer')) return;
    var l = document.createElement('div');
    l.className = 'tu-crop-layer'; l.id = 'tu-crop-layer';
    l.innerHTML = '<div class="tu-crop-panel">' +
      '<div class="tu-crop-head"><div><b>框出要讲的那一题</b><span>拖一拖框住题目，识别更准；也可以直接用整张</span></div>' +
      '<button type="button" data-crop="close">✕</button></div>' +
      '<div class="tu-crop-stage-wrap"><div class="tu-crop-stage" id="tu-crop-stage">' +
      '<img id="tu-crop-img" alt="待框选的题目照片"><div class="tu-crop-box" id="tu-crop-box"></div></div></div>' +
      '<div class="tu-crop-actions">' +
      '<button type="button" data-crop="zoom">放大看原图</button>' +
      '<button type="button" data-crop="full">用整张</button>' +
      '<button type="button" data-crop="retake">重拍</button>' +
      '<button type="button" class="primary" data-crop="ok">识别这一题</button></div></div>';
    overlayRoot().appendChild(l);
    var stage = l.querySelector('#tu-crop-stage'), box = l.querySelector('#tu-crop-box');
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function setBox(x0, y0, x1, y1) {
      var r = stage.getBoundingClientRect();
      var x = clamp(Math.min(x0, x1), 0, r.width), y = clamp(Math.min(y0, y1), 0, r.height);
      var w = clamp(Math.abs(x1 - x0), 0, r.width - x), h = clamp(Math.abs(y1 - y0), 0, r.height - y);
      box.style.left = x + 'px'; box.style.top = y + 'px';
      box.style.width = Math.max(12, w) + 'px'; box.style.height = Math.max(12, h) + 'px';
      box.style.display = 'block';
    }
    function pt(e) {
      var r = stage.getBoundingClientRect();
      return { x: clamp(e.clientX - r.left, 0, r.width), y: clamp(e.clientY - r.top, 0, r.height) };
    }
    stage.addEventListener('pointerdown', function (e) {
      if (e.button === 2) return;
      var p = pt(e);
      cropDrag = { x0: p.x, y0: p.y };
      setBox(p.x, p.y, p.x, p.y);
      try { stage.setPointerCapture(e.pointerId); } catch (er) {}
      e.preventDefault();
    });
    stage.addEventListener('pointermove', function (e) {
      if (!cropDrag) return;
      var p = pt(e);
      setBox(cropDrag.x0, cropDrag.y0, p.x, p.y);
      e.preventDefault();
    });
    function endDrag(e) {
      if (!cropDrag) return;
      var p = pt(e);
      setBox(cropDrag.x0, cropDrag.y0, p.x, p.y);
      cropDrag = null;
      try { stage.releasePointerCapture(e.pointerId); } catch (er) {}
    }
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    l.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-crop]') : null;
      if (b) { doCropAction(b.getAttribute('data-crop')); return; }
      if (e.target === l) closeCrop();
    });
  }
  function doCropAction(a) {
    if (a === 'close') { closeCrop(); return; }
    if (a === 'zoom') { openZoom(cropSrc); return; }
    if (a === 'retake') {
      closeCrop();
      var f = document.getElementById('tu-photo-file');
      if (f) { f.value = ''; f.click(); }
      return;
    }
    if (a === 'full') { var full = cropSrc; closeCrop(); startPhotoExplain(full); return; }
    if (a === 'ok') {
      var cropped = cropToDataUrl();
      closeCrop();
      startPhotoExplain(cropped || cropSrc);
    }
  }
  function cropToDataUrl() {
    var im = document.getElementById('tu-crop-img');
    var stage = document.getElementById('tu-crop-stage');
    var box = document.getElementById('tu-crop-box');
    if (!im || !im.naturalWidth || !stage || !box || box.style.display === 'none') return '';
    var r = stage.getBoundingClientRect(), b = box.getBoundingClientRect();
    var sx = im.naturalWidth / r.width, sy = im.naturalHeight / r.height;
    var x = (b.left - r.left) * sx, y = (b.top - r.top) * sy;
    var w = b.width * sx, h = b.height * sy;
    if (w < 8 || h < 8) return '';
    var scale = Math.min(3, 1280 / Math.max(1, w));
    var cv = document.createElement('canvas');
    cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
    var g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(im, x, y, w, h, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.9);
  }
  function openCrop(src) {
    ensureCropUI();
    cropSrc = src;
    var l = document.getElementById('tu-crop-layer');
    var im = document.getElementById('tu-crop-img');
    var stage = document.getElementById('tu-crop-stage');
    var box = document.getElementById('tu-crop-box');
    box.style.display = 'none';
    l.classList.add('show');
    im.onload = function () {
      var r = stage.getBoundingClientRect();
      var w = r.width * .86, h = Math.min(r.height * .5, r.height - 10);
      box.style.left = ((r.width - w) / 2) + 'px';
      box.style.top = ((r.height - h) / 2) + 'px';
      box.style.width = w + 'px'; box.style.height = h + 'px';
      box.style.display = 'block';
    };
    im.src = src;
    if (im.complete && im.naturalWidth) setTimeout(function () { if (im.onload) im.onload(); }, 0);
  }
  function closeCrop() { var l = document.getElementById('tu-crop-layer'); if (l) l.classList.remove('show'); cropDrag = null; }

  /* ===== 放大查看题目图片 ===== */
  function ensureZoomUI() {
    if (document.getElementById('tu-zoom-layer')) return;
    var l = document.createElement('div');
    l.className = 'tu-zoom-layer'; l.id = 'tu-zoom-layer';
    l.innerHTML = '<button type="button" class="tu-zoom-close">✕ 关闭</button>' +
      '<img id="tu-zoom-img" alt="题目照片大图">';
    overlayRoot().appendChild(l);
    l.addEventListener('click', function (e) {
      var im = l.querySelector('#tu-zoom-img');
      if (e.target === im) { im.classList.toggle('big'); return; }
      closeZoom();
    });
  }
  function openZoom(src) {
    ensureZoomUI();
    var l = document.getElementById('tu-zoom-layer');
    var im = document.getElementById('tu-zoom-img');
    im.classList.remove('big'); im.src = src || '';
    l.classList.add('show');
  }
  function closeZoom() { var l = document.getElementById('tu-zoom-layer'); if (l) l.classList.remove('show'); }

  function setStatus(s) { var el = document.getElementById('tu-status'); if (el) el.textContent = s; }
  function addMsg(role, text, raw) {
    var box = document.getElementById('tu-msgs');
    var el = document.createElement('div');
    el.className = 'tu-msg ' + (role === 'me' ? 'me' : role === 'err' ? 'err' : role === 'sys' ? 'sys' : 'ai');
    if (raw !== undefined) el.setAttribute('data-raw', raw);
    if (role === 'ai') el.innerHTML = '<span class="tu-badge">🦊 小狐狸</span><span class="tu-body"></span><i class="tu-caret"></i>';
    else el.textContent = text;
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
    return el;
  }
  function appendDelta(el, delta) {
    var body = el.querySelector('.tu-body') || el;
    body.textContent += delta;
    var box = document.getElementById('tu-msgs');
    if (box) box.scrollTop = box.scrollHeight;
  }
  /* 把「结构化分步解答」渲染成小标题 / 步骤 / 公式行 / 依据行 / 答案块，
     纯文本始终留在 data-raw（重听、复制、历史都用纯文本）。 */
  function inlineMd(s) {
    return tuEsc(String(s || ''))
      .replace(/^\s*[#>\*\-\s]+/, '')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/`(.+?)`/g, '$1');
  }
  function renderSolution(text) {
    var SECT = /^[【\[]?\s*(读题|题目|已知|思路|解题过程|分步解答|解答|步骤|答案|结论|最终结果|易错点|最容易错|举一反三|方法总结|小结)\s*[】\]]?\s*[：:]?\s*(.*)$/;
    var out = '', openSteps = false;
    function closeSteps() { if (openSteps) { out += '</div>'; openSteps = false; } }
    String(text).split(/\n/).forEach(function (raw) {
      var line = raw.trim();
      if (!line) { closeSteps(); return; }
      var m = line.match(SECT);
      if (m) {
        closeSteps();
        out += '<div class="tu-sol-sec"><span class="tu-sol-tag">' + tuEsc(m[1]) + '</span>' +
          (m[2] ? '<span class="tu-sol-sec-txt">' + inlineMd(m[2]) + '</span>' : '') + '</div>';
        return;
      }
      var step = line.match(/^([①②③④⑤⑥⑦]|[(（]?\d+[)）\.、]|第[一二三四五六七八]步)\s*(.*)$/);
      if (step) {
        var rest = step[2];
        /* 「（1）」「（2）」独占一行时作为小问分隔，不生成空步骤 */
        if (!rest) { closeSteps(); out += '<div class="tu-sol-sub">' + tuEsc(step[1]) + '</div>'; return; }
        if (!openSteps) { out += '<div class="tu-sol-steps">'; openSteps = true; }
        var isEq = /[=＝]/.test(rest) && rest.length < 90;
        out += '<div class="tu-sol-step"><span class="tu-sol-num">' + tuEsc(step[1]) + '</span>' +
          '<div class="' + (isEq ? 'tu-sol-eq' : 'tu-sol-p') + '">' + inlineMd(rest) + '</div></div>';
        return;
      }
      closeSteps();
      if (/[=＝]/.test(line) && /[∠°\d+\-−×÷²√]/.test(line) && line.length < 100) {
        out += '<div class="tu-sol-eq">' + inlineMd(line) + '</div>';
      } else if (/^[（(]?\s*(答案|答|结果|最终|综上)[：:]/.test(line) || /^(答案|结果|最终|综上)/.test(line)) {
        out += '<div class="tu-sol-answer">' + inlineMd(line) + '</div>';
      } else if (/^(因为|所以|由|根据|已知|又|而|注意|由于|故|其中|这里)/.test(line)) {
        out += '<div class="tu-sol-why">' + inlineMd(line) + '</div>';
      } else {
        out += '<div class="tu-sol-p">' + inlineMd(line) + '</div>';
      }
    });
    closeSteps();
    return out;
  }
  function finishMsg(el) {
    var c = el.querySelector('.tu-caret'); if (c) c.remove();
    var body = el.querySelector('.tu-body');
    if (!body) return;
    var raw = body.textContent;
    el.setAttribute('data-raw', raw);
    /* 只有像样的分步解答才排版；普通闲聊保持原样，别把气泡撑成一堆小标题 */
    if (raw.length > 40 && (/\n/.test(raw) || /【|①|②|③/.test(raw))) {
      body.innerHTML = renderSolution(raw);
      el.classList.add('solved');
    }
  }

  /* ============ SSE 流式请求 ============ */
  async function streamChat(messages, onDelta) {
    var c = cfg();
    if (!c.key) {
      try { if (typeof window.openAiSettings === 'function') window.openAiSettings(); } catch (e) {}
      throw new Error('还没填接口地址和 API Key。点「⚙️ 接口设置」填一次即可（沿用原有设置）。');
    }
    var ctrl = new AbortController();
    state.abort = ctrl;
    /* 硅基流动（含 Qwen3-VL 等）不认 enable_thinking / thinking，带了直接 400；
       其余服务保留原参数以关闭思考输出。另有 400 参数不兼容自动降级重试兜底。 */
    var withThinking = !/siliconflow/i.test(String(c.url || ''));
    var mkBody = function (wt) {
      var b = {
        model: c.model || 'gpt-4o-mini', stream: true, temperature: 0.4, max_tokens: 900,
        messages: messages
      };
      if (wt) { b.enable_thinking = false; b.thinking = { type: 'disabled' }; }
      return b;
    };
    var post = function (body) {
      return fetch(endpoint(c.url), {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + c.key },
        body: JSON.stringify(body)
      });
    };
    var res, rawErr = '';
    try {
      res = await post(mkBody(withThinking));
    } catch (e) {
      throw new Error('连不上接口（' + (e && e.name ? e.name : 'network') + '）。检查网络、接口地址，或服务是否允许网页直连（CORS）。');
    }
    if (!res.ok) rawErr = await res.text().catch(function () { return ''; });
    if (!res.ok && res.status === 400 && /enable_thinking|does not support parameter|"thinking"/i.test(rawErr)) {
      try {
        res = await post(mkBody(false));
        rawErr = '';
        if (!res.ok) rawErr = await res.text().catch(function () { return ''; });
      } catch (e2) { rawErr = String(e2 || ''); }
    }
    if (!res.ok) {
      if (res.status === 402 || /balance is insufficient/i.test(rawErr)) {
        throw new Error('硅基流动账户余额不足（HTTP 402）：请到 cloud.siliconflow.cn 充值，或在活动中心领 16 元代金券；充值后无需改设置');
      }
      throw new Error('接口返回 HTTP ' + res.status + '：' + rawErr.slice(0, 220));
    }
    if (!res.body || !res.body.getReader) {
      var j = await res.json().catch(function () { return {}; });
      var t = (j.choices && j.choices[0] && ((j.choices[0].message && j.choices[0].message.content) || j.choices[0].text)) || '';
      if (t) onDelta(String(t));
      return String(t).trim();
    }
    var reader = res.body.getReader(), dec = new TextDecoder('utf-8'), buf = '', full = '', got = false;
    while (true) {
      var chunk = await reader.read();
      if (chunk.done) break;
      buf += dec.decode(chunk.value, { stream: true });
      var lines = buf.split(/\r?\n/); buf = lines.pop() || '';
      for (var i = 0; i < lines.length; i++) {
        var ln = lines[i].trim();
        if (!ln || ln.indexOf('data:') !== 0) continue;
        var p = ln.slice(5).trim();
        if (p === '[DONE]') continue;
        var d = null;
        try { d = JSON.parse(p); } catch (e) { continue; }
        var delta = '';
        try {
          var ch = d.choices && d.choices[0];
          delta = (ch && ch.delta && (ch.delta.content || ch.delta.reasoning_content)) ||
                  (ch && ch.text) || '';
        } catch (e) {}
        if (delta) { got = true; full += delta; onDelta(delta); }
      }
    }
    if (buf.trim().indexOf('data:') === 0) {
      try {
        var d2 = JSON.parse(buf.trim().slice(5));
        var t2 = d2.choices && d2.choices[0] && d2.choices[0].message && d2.choices[0].message.content;
        if (t2 && !got) { full += t2; onDelta(t2); }
      } catch (e) {}
    }
    if (!got) {
      // 部分兼容接口不支持 stream 参数，但返回了普通 JSON
      var all = await res.clone().text().catch(function () { return ''; });
      try {
        var j2 = JSON.parse(all);
        var t3 = j2.choices && j2.choices[0] && ((j2.choices[0].message && j2.choices[0].message.content) || j2.choices[0].text);
        if (t3) { full += t3; onDelta(t3); }
      } catch (e) {}
    }
    return full.trim();
  }

  var SYS_TUTOR = '你是「小狐狸老师」，给初中生讲题，像豆包一样亲切，但只讲重点、绝不啰嗦。' +
    '必须严格针对【用户最新一次提问】作答，不要每次重复同一段讲解：' +
    '要「慢一点」就把关键一步说得更细；要「简单例子」就换一个生活化例子；要「同类题」只出一道且先不给答案；' +
    '要「容易错在哪」只讲一个点；要「再讲一遍」才复述思路；要「思路」就只讲为什么这么做。' +
    '默认只讲四件事：一句话点明思路和依据 → 关键的一到两步（每步一句话）→ 答案 → 一个易错点。' +
    '总共不超过 6 句、120 字；不要逐个选项分析、不要复述题干、不要罗列单词释义、不要长篇分节和编号；' +
    '算式用 ∠ ° = − × ÷ ² 等 Unicode 符号，分数写 3/4，不要用 LaTeX、# 号、Markdown 表格、emoji；' +
    '数学/几何题先确认角与射线的相邻关系再列式，题目有几问就答几问，最后用已知数值验算，别把邻补角当成所求角；' +
    '语气自然口语、短句为主；想清楚再写最终版，不要输出自我检查或推翻过程。' +
    '朗读时系统会自动把符号转成口语，文本里放心写规范算式。回答只输出讲解正文。';

  function buildContextBlock(ctx) {
    if (!ctx || !ctx.q) return '';
    return '【当前题目】' + ctx.q +
      (ctx.passage && ctx.passage.length ? '\n【阅读材料】' + ctx.passage.join(' ') : '') +
      (ctx.options && ctx.options.length ? '\n【选项】' + ctx.options.join(' / ') : '') +
      (ctx.answer !== undefined && ctx.answer !== '' ? '\n【正确答案】' + ctx.answer : '') +
      (ctx.student ? '\n【学生作答】' + ctx.student : '') +
      (ctx.exp ? '\n【参考解析】' + ctx.exp : '') +
      (ctx.topic ? '\n【所属知识点】' + ctx.topic : '');
  }
  function renderCtx(ctx) {
    var el = document.getElementById('tu-ctx');
    if (!ctx || !ctx.q) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    el.innerHTML = '<div class="tu-ctx-label">📌 正在讲这一题 · ' + tuEsc(ctx.topic || '错题讲解') + '</div>' +
      '<div class="tu-ctx-q">' + tuEsc(ctx.q) + '</div>' +
      (ctx.svg ? '<div class="tu-ctx-fig">' + ctx.svg + '</div>' : '') +
      '<div class="tu-ctx-meta">' +
        (ctx.answer !== undefined && ctx.answer !== '' ? '正确答案：' + tuEsc(ctx.answer) : '') +
        (ctx.student ? ' ｜ 你的答案：' + tuEsc(ctx.student) : '') + '</div>';
  }
  /* 只丢最早的整轮问答，永远保留 index 0 的 system（题目上下文） */
  function trimHistory() {
    while (state.messages.length > 13) state.messages.splice(1, 2);
  }
  async function ask(question, autoExplain) {
    if (state.busy) return;
    state.busy = true;
    speechFailCount = 0; speechFailLast = '';
    stopSpeech(); state.paused = false; unlockSpeech();
    setStatus('正在流式生成并逐句朗读…');
    /* 关键：把本次提问真正放进请求，否则模型只看得到题目上下文，会反复给同一段讲解 */
    var userText = autoExplain
      ? (String(question || '').trim() || '用最精简的话讲清这道题的思路、关键一步和答案，点出一个易错点，不要逐个选项分析。')
      : String(question || '').trim();
    if (!userText) userText = '请用一句话问我具体想问哪一科、哪一步。';
    if (!state.messages || !state.messages.length) {
      state.messages = [{ role: 'system', content: SYS_TUTOR + (buildContextBlock(state.ctx) ? '\n\n' + buildContextBlock(state.ctx) : '') }];
    }
    var userIdx = state.messages.length;
    state.messages.push({ role: 'user', content: userText });
    trimHistory();
    if (userIdx >= state.messages.length) userIdx = state.messages.length - 1;
    try {
      /* 顺序：先显示「我的提问」，回答气泡创建在它下方，边生成边往下填 */
      if (!autoExplain && question) {
        var meEl = addMsg('me', question);
        if (state.photo) {
          var thumb = document.createElement('img');
          thumb.className = 'tu-me-photo';
          thumb.src = state.photo;
          thumb.alt = '题目照片';
          meEl.appendChild(thumb);
        }
      }
      var el = addMsg('ai', '');
      var pending = '';
      sentBuf = ''; chunkBuf = '';
      /* 拍题模式：只有本次请求的最后一条 user 消息带图（image_url），
         state.messages 里始终存纯文本，历史不会越滚越大；每次追问都会重新附上这张题图。 */
      var reqMessages = state.messages;
      if (state.photo) {
        reqMessages = state.messages.map(function (m, i) {
          if (i === state.messages.length - 1 && m.role === 'user') {
            return {
              role: 'user',
              content: [
                { type: 'text', text: String(m.content) + '\n【题目照片】请先看清图里的题干与图形，再按「读题 → 思路 → 分步解答 → 答案 → 易错点」精简讲重点，不要逐个选项分析。' },
                { type: 'image_url', image_url: { url: state.photo } }
              ]
            };
          }
          return m;
        });
      }
      var full = await streamChat(reqMessages, function (delta) {
        pending += delta;
        appendDelta(el, delta);
        feedSpeech(delta, false);
      });
      feedSpeech('', true);
      finishMsg(el);
      if (!full) {
        state.messages.splice(userIdx, 1);
        el.setAttribute('class', 'tu-msg err');
        el.textContent = '🦊 模型没有返回内容。请点「⚙️ 接口设置」检查接口与模型（关闭思考模式，或换个支持中文的模型）。';
      } else {
        state.messages.push({ role: 'assistant', content: full });
        trimHistory();
      }
      setStatus(speechFailCount
        ? '⚠️ 朗读没成功（' + speechFailLast + '）：' + failHint(speechFailLast)
        : (state.ttsPending ? '🔇 点一下页面任意处就能开始听' : '讲完啦～ 可以继续追问'));
    } catch (e) {
      if (state.messages[userIdx] && state.messages[userIdx].role === 'user') state.messages.splice(userIdx, 1);
      finishMsg(el);
      el.setAttribute('class', 'tu-msg err');
      var em = (e && e.message) ? String(e.message) : String(e);
      /* 只在「确实与图片有关」时才建议换视觉模型；参数不兼容 / 余额不足要各说各的，
         否则 400 一律被误导成「换成视觉模型」。 */
      var hint = '';
      if (/402|余额不足/.test(em)) hint = '　👉 去 cloud.siliconflow.cn 充值，或在活动中心领 16 元代金券；充值后不用改设置。';
      else if (/enable_thinking|does not support parameter|"thinking"/i.test(em)) hint = '　👉 这个接口不接受思考模式参数，已自动去掉重试；若仍失败，把 ⚙️ 里的模型名换成该平台支持的 ID。';
      else if (state.photo && /image|vision|multimodal|不支持图片|does not support.*image/i.test(em)) hint = '　👉 拍题要用支持图片的模型，请在 ⚙️ 接口设置里换成 gpt-4o-mini / qwen-vl-max / glm-4v / doubao-vision 等视觉模型。';
      el.textContent = '🦊 ' + em + hint;
      /* 只有「确实没配置」才提示去填接口；401/CORS/网络失败要说清真实原因，
         否则用户会误以为自己填过的 API 配置丢了。 */
      setStatus(/还没填接口|接口地址和 API Key/.test(em)
        ? '需要配置接口：点「⚙️ 接口设置」'
        : '⚠️ 接口调用失败（配置还在）：' + em.slice(0, 70));
    } finally {
      state.busy = false; state.abort = null;
    }
  }

  /* ============ 公共入口 ============ */
  var Tutor = {
    open: function () {
      ensureUI();
      renderPhoto();
      unlockSpeech();
      document.getElementById('tutor-drawer').classList.add('show');
      if (state.photo) setFull(true);   /* 上一次拍的题图还在，继续用全屏看题 */
      if (!state.ctx) {
        renderCtx(null);
        var box = document.getElementById('tu-msgs');
        if (!box.children.length) {
          addMsg('sys', '点开错题、或在 20 分钟闯关里答错，小狐狸会自动流式语音讲题。也可以直接在这里输入问题追问～');
          state.messages = [{ role: 'system', content: SYS_TUTOR + '\n若没有具体题目，就先做自我介绍并问孩子想问哪一科。' }];
        }
      }
      var inp = document.getElementById('tu-input');
      if (inp) setTimeout(function () { inp.focus(); }, 120);
    },
    openFor: function (ctx, autoAsk) {
      ensureUI();
      state.ctx = ctx || null;
      renderCtx(state.ctx);
      document.getElementById('tutor-drawer').classList.add('show');
      var box = document.getElementById('tu-msgs');
      box.innerHTML = '';
      var ctxBlock = buildContextBlock(state.ctx);
      state.messages = [{ role: 'system', content: SYS_TUTOR + (ctxBlock ? '\n\n' + ctxBlock : '') }];
      addMsg('sys', state.ctx && state.ctx.q ? '🦊 已带上题目上下文，开始流式语音讲解…' : '🦊 有问题直接问小狐狸～');
      if (autoAsk !== false && ctxBlock) ask('', true);
    },
    /* 外部入口：把一张已有的题目照片（base64 / data URL）交给小狐狸看图流式语音讲解 */
    openWithPhoto: function (dataUrl, question) {
      ensureUI();
      if (!dataUrl) { Tutor.open(); return; }
      if (state.busy) { try { state.abort && state.abort.abort(); } catch (e) {} }
      startPhotoExplain(dataUrl, question);
    },
    close: closeDrawer,
    startFocus: function (poolKey) { startFocus(poolKey); },
    practiceSimilar: practiceSimilar,
    practiceSubject: practiceSubject
  };
  function closeDrawer() {
    var d = document.getElementById('tutor-drawer');
    closeOrg();
    setFull(false);
    if (d) d.classList.remove('show');
    stopSpeech();
  }
  window.Tutor = Tutor;

  /* ============ 题库抽取（只读引用成熟题库） ============ */
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function genFrom(poolKey, n) {
    var out = [];
    try {
      var pools = (typeof window.SHAWN_POOLS !== 'undefined') ? window.SHAWN_POOLS : (typeof SHAWN_POOLS !== 'undefined' ? SHAWN_POOLS : null);
      var fns = pools && pools[poolKey];
      if (!fns || !fns.length) return out;
      for (var i = 0; i < n; i++) {
        var fn = fns[Math.floor(Math.random() * fns.length)];
        var p = fn();
        if (!p || !p.q) continue;
        /* svg 必须带上：中考图形题的图形是题库函数生成的 SVG，丢掉就只剩「如图…」的文字描述 */
        out.push({ q: String(p.q), answer: String(p.ans !== undefined ? p.ans : (p.key && p.key[0] !== undefined ? p.key[0] : '')), exp: p.exp || '', options: null, kind: 'input', svg: p.svg || null });
      }
    } catch (e) {}
    return out;
  }
  /* 顶层 const 声明的数据在全局词法环境里，不在 window 上；直接 eval 才能取到 */
  function globalArr(name) {
    try {
      if (typeof window[name] !== 'undefined') return window[name];
      if (typeof eval(name) !== 'undefined') return eval(name);
    } catch (e) {}
    return null;
  }
  /* data.js 已经把 BATCH2/3/4 的组 push 进 ENG_REAL，按对象引用去重，避免真题抽两遍 */
  function engRealGroups() {
    var real = [];
    ['ENG_REAL', 'ENG_REAL_BATCH2', 'ENG_REAL_BATCH3', 'ENG_REAL_BATCH4'].forEach(function (name) {
      (globalArr(name) || []).forEach(function (g) { if (g && real.indexOf(g) < 0) real.push(g); });
    });
    return real;
  }
  /* 阅读理解：复用磨耳朵的 100 篇英文短文，每题都带可收起的阅读材料。
     选标题题有唯一客观答案；短文后的思考题用「口头作答后自评」模式。 */
  function readingQuestions(onlyBook) {
    var arts = globalArr('LISTEN_ARTICLES') || [];
    var titles = arts.map(function (a) { return a && a.title; }).filter(Boolean);
    var qa = [];
    arts.forEach(function (a) {
      if (!a || !a.en || (onlyBook && a.title !== onlyBook)) return;
      var paras = String(a.en).match(/[^.!?]+[.!?]+/g) || [String(a.en)];
      var distract = shuffle(titles.filter(function (t) { return t !== a.title; })).slice(0, 3);
      qa.push({
        q: 'Read the passage above. What is the best title for it?\n（读完上面的短文，选出最合适的标题）',
        options: shuffle([a.title].concat(distract)), answer: a.title,
        exp: '短文大意：' + String(a.zh || '').slice(0, 70) + '…',
        kind: 'choice', topic: '阅读理解 · 选标题', passage: paras, book: a.title
      });
      (a.q || []).forEach(function (qq, qi) {
        qa.push({
          q: String(qq).replace(/^\d+[\.、]\s*/, '') + ((a.qZh || [])[qi] ? '\n（' + a.qZh[qi] + '）' : ''),
          answer: '开放题 · 口头作答后自评',
          exp: '对照短文原句口头回答；参考译文：' + String(a.zh || '').slice(0, 70) + '…',
          kind: 'recite', topic: '阅读理解 · 简答', passage: paras, book: a.title
        });
      });
    });
    return qa;
  }
  function engItemQs(arr) {
    return arr.map(function (p) {
      return {
        q: p.q, answer: String(p.ans), exp: p.exp || '', options: p.options || null,
        kind: p.options ? 'choice' : 'input', topic: '语法 · ' + (p.sem || '') + ' · ' + (p.type || '')
      };
    });
  }
  function realQs(groups, type) {
    var out = [];
    groups.forEach(function (g) {
      if (type && (g.type || '') !== type) return;
      var topic = g.passage ? ('阅读理解 · ' + (g.type || '完形填空')) : ('真题 · ' + (g.type || '单选') + ' · ' + (g.label || ''));
      (g.items || []).forEach(function (p) {
        out.push({
          q: p.q, answer: String(p.ans), exp: p.exp || '', options: p.options || null,
          kind: p.options ? 'choice' : 'input', topic: topic,
          passage: g.passage || null, ref: g.label || ''
        });
      });
    });
    return out;
  }
  function bankOptions() {
    var opts = [
      { key: 'mathcalc:rational', label: '数学计算 · 有理数500题' },
      { key: 'mathcalc:expr', label: '数学计算 · 整式运算' },
      { key: 'mathcalc:clever', label: '数学计算 · 巧算速算' }
    ];
    try {
      var types = (typeof window.SHAWN_TYPES !== 'undefined') ? window.SHAWN_TYPES : (typeof SHAWN_TYPES !== 'undefined' ? SHAWN_TYPES : []);
      types.forEach(function (t) { opts.push({ key: 'type:' + t.pool, label: '数学思维 · ' + t.title }); });
    } catch (e) {}
    var nItems = (globalArr('ENG_ITEMS') || []).length;
    var nReal = 0;
    engRealGroups().forEach(function (g) { nReal += (g.items || []).length; });
    var nArts = (globalArr('LISTEN_ARTICLES') || []).length;
    opts.push({ key: 'eng:items', label: '英语语法 · 译林易错题库（' + nItems + ' 题）' });
    opts.push({ key: 'eng:real', label: '英语 · 中考真题精选（' + nReal + ' 题）' });
    opts.push({ key: 'eng:reading', label: '英语 · 阅读理解（' + nArts + ' 篇短文）' });
    opts.push({ key: 'recite:df', label: '道法背诵' });
    opts.push({ key: 'recite:ls', label: '历史背诵' });
    opts.push({ key: 'recite:dl', label: '地理背诵' });
    opts.push({ key: 'recite:sw', label: '生物背诵' });
    opts.push({ key: 'chin', label: '语文 · 知识点与古文' });
    return opts;
  }
  function poolLabel(key) {
    var all = bankOptions();
    for (var i = 0; i < all.length; i++) if (all[i].key === key) return all[i].label;
    return key;
  }
  /* 数学类题库：数学计算（mathcalc:*）与数学思维（type:* = SHAWN_TYPES）都要能打草稿。
     英语 / 背诵 / 语文不需要演算，不显示草稿纸。 */
  function isMathPool(key) { return /^(mathcalc|type):/.test(String(key || '')); }
  function buildPool(key) {
    var out = [];
    try {
      if (key === 'mathcalc:rational' && typeof RATIONAL500 !== 'undefined') {
        out = shuffle(RATIONAL500).slice(0, 60).map(function (p) {
          return { q: p.q, answer: String(p.ans || (p.key && p.key[0]) || ''), exp: '', options: null, kind: 'input' };
        });
      } else if (key.indexOf('mathcalc:') === 0) {
        out = genFrom(key.slice(9), 40);
      } else if (key.indexOf('type:') === 0) {
        out = genFrom(key.slice(5), 40);
      } else if (key === 'eng:items' && typeof ENG_ITEMS !== 'undefined') {
        /* 英语题库不再硬截 60 题：全量洗牌，20 分钟到点时按实际完成量总结 */
        out = shuffle(engItemQs(ENG_ITEMS));
      } else if (key === 'eng:real') {
        out = shuffle(realQs(engRealGroups()));
      } else if (key === 'eng:reading') {
        out = shuffle(readingQuestions());
      } else if (key.indexOf('recite:') === 0) {
        var bank = (typeof RECITE_BANKS !== 'undefined') && RECITE_BANKS[key.slice(7)];
        if (bank && bank.terms) {
          var flat = [];
          Object.keys(bank.terms).forEach(function (tk) {
            (bank.terms[tk].units || []).forEach(function (u) {
              (u.i || []).forEach(function (pair) { if (pair && pair[0]) flat.push({ q: pair[0], answer: String(pair[1] || ''), topic: (bank.name || '') + ' · ' + u.n }); });
            });
          });
          out = shuffle(flat).slice(0, 60).map(function (p) { p.exp = ''; p.options = null; p.kind = 'recite'; return p; });
        }
      } else if (key === 'chin') {
        var ci = [];
        ['CHIN_BANK', 'CHIN_7', 'CHIN_8', 'CHIN_9'].forEach(function (name) {
          try { var arr = (typeof window[name] !== 'undefined') ? window[name] : (typeof eval(name) !== 'undefined' ? eval(name) : []); ci = ci.concat(arr || []); } catch (e) {}
        });
        out = shuffle(ci).slice(0, 60).map(function (p) {
          return { q: p.q, answer: String(p.a || p.ans || ''), exp: '', options: null, kind: 'recite' };
        });
      }
    } catch (e) {}
    return out;
  }

  /* ============ 错题举一反三：按科目 + 题型生成同类变式 ============ */
  function dedupeQs(list, excludeQ) {
    var seen = {}, out = [];
    (list || []).forEach(function (q) {
      if (!q || !q.q || q.q === excludeQ || seen[q.q]) return;
      seen[q.q] = 1; out.push(q);
    });
    return out;
  }
  function similarQuestions(w, n) {
    n = n || 5;
    var topic = String(w.topic || w.typeTitle || '');
    var subj = w.subject || 'other';
    var out = [];
    function fill(list) { out = out.concat(list || []); }
    if (subj === 'math') {
      /* 数学优先用同一题库的生成器出真正的新题，而不是从旧题里挑 */
      var poolKey = '', all = bankOptions();
      for (var i = 0; i < all.length; i++) {
        var o = all[i];
        if ((o.key.indexOf('mathcalc:') === 0 || o.key.indexOf('type:') === 0) &&
            (topic === o.label || topic.indexOf(o.label) >= 0 || o.label.indexOf(topic) >= 0)) {
          poolKey = o.key.slice(o.key.indexOf(':') + 1); break;
        }
      }
      fill(genFrom(poolKey || 'all', n + 3));
      out.forEach(function (q) { q.topic = topic || '数学 · 举一反三'; });
    } else if (subj === 'eng') {
      if (/^语法\s*·/.test(topic)) {
        var m = topic.match(/^语法\s*·\s*(.+?)\s*·\s*(.+)$/);
        var sem = m ? m[1] : '', ty = m ? m[2] : '';
        var items = globalArr('ENG_ITEMS') || [];
        fill(engItemQs(items.filter(function (p) { return p.sem === sem && p.type === ty; })));
        if (out.length < n) fill(engItemQs(items.filter(function (p) { return p.type === ty; })));
        if (out.length < n) fill(engItemQs(items));
      } else if (/阅读理解|完形/.test(topic)) {
        var rq = readingQuestions().filter(function (q) { return q.answer !== w.a; });
        fill(rq.filter(function (q) { return q.kind === 'choice'; }));
        if (out.length < n) fill(rq);
      } else if (/真题|单选/.test(topic)) {
        var ty2 = (topic.match(/真题\s*·\s*([^\s·]+)/) || [])[1] || '';
        fill(realQs(engRealGroups(), ty2 || '单选'));
        if (out.length < n) fill(realQs(engRealGroups()));
      }
      if (out.length < n) fill(engItemQs(globalArr('ENG_ITEMS') || []));
      if (out.length < n) fill(realQs(engRealGroups()));
    } else if (subj === 'chin') {
      fill(shuffle(buildPool('chin')));
    } else if (/^(df|ls|dl|sw)$/.test(subj)) {
      /* 背诵类错题：同单元优先 → 同学期 → 全科，别从整个学段乱抽 */
      var rb = (typeof RECITE_BANKS !== 'undefined') && RECITE_BANKS[subj];
      var rflat = [];
      if (rb && rb.terms) Object.keys(rb.terms).forEach(function (tk) {
        (rb.terms[tk].units || []).forEach(function (u) {
          (u.i || []).forEach(function (pair) {
            if (pair && pair[0]) rflat.push({
              q: pair[0], answer: String(pair[1] || ''), exp: '', options: null, kind: 'recite',
              topic: (rb.name || '') + ' · ' + tk + ' · ' + u.n, term: tk, unit: u.n
            });
          });
        });
      });
      var parts = String(topic || '').split('·').map(function (x) { return x.trim(); });
      var unitName = parts[parts.length - 1] || '';
      var termName = parts.length > 2 ? parts[parts.length - 2] : '';
      if (unitName) fill(shuffle(rflat.filter(function (q) { return q.unit === unitName; })));
      if (out.length < n && termName) fill(shuffle(rflat.filter(function (q) { return q.term === termName; })));
      if (out.length < n) fill(shuffle(rflat));
      if (out.length < n) fill(shuffle(buildPool('recite:' + subj)));
    } else {
      fill(shuffle(engItemQs(globalArr('ENG_ITEMS') || [])));
      fill(genFrom('all', 4));
    }
    return shuffle(dedupeQs(out, w.q)).slice(0, n);
  }
  function wrongBookSnapshot() {
    try { return (typeof window.getWrongBook === 'function') ? window.getWrongBook() : []; } catch (e) { return []; }
  }
  function closeWrongModal() {
    try { var m = document.getElementById('wb-modal'); if (m) m.classList.remove('show'); } catch (e) {}
  }
  function practiceSimilar(id) {
    var book = wrongBookSnapshot(), w = null;
    for (var i = 0; i < book.length; i++) if (book[i].id === id) { w = book[i]; break; }
    if (!w) { tuToast('找不到这道错题'); return; }
    var qs = similarQuestions(w, 5);
    if (!qs.length) { tuToast('这个题型暂时没有可自动出的同类题，点「🔊 流式讲解」让小狐狸讲'); return; }
    startFocus({
      key: (w.subject === 'math' ? 'type:similar' : 'similar'),
      label: '举一反三 · ' + (w.topic || w.typeTitle || '同类变式'), qs: qs
    });
    closeWrongModal();
  }
  function practiceSubject(key) {
    var book = wrongBookSnapshot().filter(function (w) { return (w.subject || 'other') === key; });
    if (!book.length) { tuToast('这一科还没有错题'); return; }
    var byTopic = {};
    book.forEach(function (w) { var t = w.topic || w.typeTitle || '同类变式'; (byTopic[t] || (byTopic[t] = [])).push(w); });
    var topics = Object.keys(byTopic), qs = [];
    var per = Math.max(2, Math.min(4, Math.round(15 / topics.length)));
    topics.forEach(function (t) { qs = qs.concat(similarQuestions(byTopic[t][0], per)); });
    qs = shuffle(dedupeQs(qs, '')).slice(0, 18);
    if (!qs.length) { tuToast('这一科暂时没有可自动出的同类题'); return; }
    var name = (typeof window.subjectName === 'function') ? window.subjectName(key) : key;
    startFocus({
      key: (key === 'math' ? 'type:similar' : 'similar'),
      label: '举一反三 · ' + name + '（按 ' + topics.length + ' 个题型）', qs: qs
    });
    closeWrongModal();
  }

  /* ============ 20 分钟逐题闯关 ============ */
  function ensureFocusUI() {
    if (document.getElementById('tutor-focus')) return;
    var f = document.createElement('div');
    f.id = 'tutor-focus';
    f.innerHTML = '<div class="tf-wrap">' +
      '<div class="tf-top">' +
        '<div class="tf-title"><img src="' + FACE + '" alt="小狐狸老师"><span>20 分钟专注闯关 · 一题一题过</span></div>' +
        '<div class="tf-spacer"></div>' +
        '<div class="tf-clock" id="tf-clock">20:00</div>' +
        '<button type="button" class="tf-btn ghost" id="tf-ask">🦊 自由追问</button>' +
        '<button type="button" class="tf-btn" id="tf-finish">结束并总结</button>' +
        '<button type="button" class="tf-btn ghost" id="tf-exit">✕</button>' +
      '</div>' +
      '<div class="tf-bar">' +
        '<label for="tf-pool">题库范围</label><select id="tf-pool"></select>' +
        '<span class="tf-stat" id="tf-stat">第 0 题 · ✔ 0 · ✘ 0</span>' +
        '<button type="button" class="tf-btn ghost" id="tf-skip">换一题 ↻</button>' +
      '</div>' +
      '<div class="tf-progress"><i id="tf-bar" style="width:0%"></i></div>' +
      '<div id="tf-stage"></div>' +
    '</div>';
    document.body.appendChild(f);
    var sel = f.querySelector('#tf-pool');
    bankOptions().forEach(function (o) {
      var op = document.createElement('option'); op.value = o.key; op.textContent = o.label; sel.appendChild(op);
    });
    sel.addEventListener('change', function () { if (this.value !== 'similar') startFocus(this.value); });
    f.querySelector('#tf-exit').addEventListener('click', function () { f.classList.remove('show'); stopFocusTimer(); });
    f.querySelector('#tf-finish').addEventListener('click', finishFocus);
    f.querySelector('#tf-skip').addEventListener('click', function () {
      if (!state.focus) return;
      state.focus.idx++; state.focus.skipped++;
      renderQuestion();
    });
    f.querySelector('#tf-ask').addEventListener('click', function () { Tutor.open(); });
  }
  function stopFocusTimer() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
  }
  function startFocus(poolKey) {
    ensureUI(); ensureFocusUI();
    /* cfg 模式：错题举一反三直接传入已经生成好的同类题，复用整套闯关/讲解/错题回流 */
    var cfg = (poolKey && typeof poolKey === 'object') ? poolKey : null;
    var sel = document.getElementById('tf-pool');
    if (cfg) {
      if (!sel.querySelector('option[value="similar"]')) {
        var op = document.createElement('option'); op.value = 'similar'; op.textContent = '🔁 举一反三 · 当前练习'; sel.appendChild(op);
      }
      sel.value = 'similar';
    } else {
      var tmp = sel.querySelector('option[value="similar"]'); if (tmp) tmp.remove();
      sel.value = poolKey || sel.value || 'mathcalc:rational';
    }
    var key = cfg ? (cfg.key || 'similar') : sel.value;
    stopFocusTimer(); stopSpeech();
    var qs = cfg ? (cfg.qs || []) : buildPool(key);
    if (!qs.length) { tuToast('这个题库暂时读不到题目，换一个试试'); return; }
    state.focus = {
      key: key, label: cfg ? (cfg.label || '举一反三') : poolLabel(key), qs: qs, idx: 0, start: Date.now(), left: FOCUS_SEC,
      results: [], answered: false, sel: null, skipped: 0, streak: 0, best: 0
    };
    document.getElementById('tutor-focus').classList.add('show');
    document.getElementById('tutor-drawer').classList.remove('show');
    state.timer = setInterval(function () {
      if (!state.focus) return;
      state.focus.left--;
      var mm = String(Math.floor(Math.max(0, state.focus.left) / 60)).padStart(2, '0');
      var ss = String(Math.max(0, state.focus.left) % 60).padStart(2, '0');
      var el = document.getElementById('tf-clock'); if (el) el.textContent = mm + ':' + ss;
      if (state.focus.left <= 0) finishFocus();
    }, 1000);
    renderQuestion();
  }
  function updateFocusStat() {
    var f = state.focus; if (!f) return;
    var ok = f.results.filter(function (r) { return r.ok; }).length;
    var no = f.results.length - ok;
    var el = document.getElementById('tf-stat');
    if (el) el.textContent = '第 ' + (Math.min(f.idx + 1, f.qs.length)) + ' / ' + f.qs.length + ' 题 · ✔ ' + ok + ' · ✘ ' + no;
    var bar = document.getElementById('tf-bar');
    if (bar) bar.style.width = Math.round((f.results.length / Math.max(1, f.qs.length)) * 100) + '%';
  }
  function renderQuestion() {
    var f = state.focus; if (!f) return;
    var stage = document.getElementById('tf-stage');
    if (f.idx >= f.qs.length) { finishFocus(); return; }
    var q = f.qs[f.idx];
    f.answered = false; f.sel = null;
    updateFocusStat();
    var optsHtml = '';
    if (q.kind === 'choice' && q.options && q.options.length) {
      optsHtml = '<div class="tf-options">' + q.options.map(function (o, i) {
        return '<button type="button" class="tf-opt" data-opt="' + tuEsc(o) + '">' +
          String.fromCharCode(65 + i) + '. ' + tuEsc(o) + '</button>';
      }).join('') + '</div>' +
      '<div class="tf-actions"><button type="button" class="tf-btn ink" id="tf-submit">提交答案 ✓</button></div>';
    } else if (q.kind === 'recite') {
      optsHtml = '<div class="tf-input-row"><button type="button" class="tf-btn green ink" id="tf-recite-ok">✅ 我背对了</button>' +
        '<button type="button" class="tf-btn ink" id="tf-recite-no">🤔 没背出来，看答案</button></div>';
    } else {
      optsHtml = '<div class="tf-input-row"><input class="tf-input" id="tf-ans" type="text" placeholder="输入你的答案，按回车提交" autocomplete="off">' +
        '<button type="button" class="tf-btn ink" id="tf-submit">提交答案 ✓</button></div>';
    }
    /* 数学类题库每题都带草稿纸：复用主站 canvas.scratch 的手写引擎
       （自带画笔 / 橡皮擦 / 清空、Apple Pencil 只在接触屏幕时生效、显存回收） */
    var scratchHtml = isMathPool(f.key)
      ? '<div class="tf-scratch-head">✏️ 草稿纸 <span>可手写演算 · Apple Pencil 可用</span></div>' +
        '<canvas class="scratch tf-scratch" width="2" height="2" aria-label="草稿纸"></canvas>'
      : '';
    /* 阅读理解 / 完形填空：题干上方放可收起的原始阅读材料 */
    var passageHtml = (q.passage && q.passage.length)
      ? '<details class="tf-passage" open><summary>📖 阅读材料（可收起）' +
          (q.book ? ' · ' + tuEsc(q.book) : (q.ref ? ' · ' + tuEsc(q.ref) : '')) + '</summary>' +
        '<div class="tf-passage-txt">' + q.passage.map(function (p) { return '<p>' + tuEsc(p) + '</p>'; }).join('') +
        '</div></details>'
      : '';
    stage.innerHTML = '<div class="tf-card">' +
      '<div class="tf-kicker"><span>' + tuEsc(f.label) + '</span><span>' + (q.topic ? tuEsc(q.topic) : (q.kind === 'recite' ? '背诵自评' : q.kind === 'choice' ? '选择题' : '填空题')) + '</span></div>' +
      passageHtml +
      '<div class="tf-q">' + tuEsc(q.q) + '</div>' +
      /* 图形题（中考真题·看图推理）：SVG 是题库内部生成的可信内容，直接渲染 */
      (q.svg ? '<div class="tf-fig">' + q.svg + '</div>' : '') + optsHtml +
      scratchHtml +
      '<div id="tf-verdict"></div>' +
    '</div>';
    if (scratchHtml && typeof window.initScratchCanvases === 'function') {
      try { window.initScratchCanvases(stage); } catch (e) {}
    }

    var bind = stage.querySelectorAll('.tf-opt');
    bind.forEach(function (b) {
      b.addEventListener('click', function () {
        bind.forEach(function (x) { x.classList.remove('sel'); });
        b.classList.add('sel'); f.sel = b.getAttribute('data-opt');
      });
    });
    var choiceSubmit = stage.querySelector('#tf-submit');
    if (choiceSubmit) choiceSubmit.addEventListener('click', function () { judge(f.sel); });
    var inp = stage.querySelector('#tf-ans');
    if (inp) {
      inp.focus();
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') judge(inp.value); });
      stage.querySelector('#tf-submit').addEventListener('click', function () { judge(inp.value); });
    }
    var okBtn = stage.querySelector('#tf-recite-ok');
    if (okBtn) {
      okBtn.addEventListener('click', function () { judge('__RECITE_OK__'); });
      stage.querySelector('#tf-recite-no').addEventListener('click', function () { judge('__RECITE_NO__'); });
    }
  }
  function judge(stu) {
    var f = state.focus; if (!f || f.answered) return;
    var q = f.qs[f.idx];
    var ok, shown = stu;
    if (q.kind === 'recite') {
      ok = stu === '__RECITE_OK__';
      shown = ok ? '背诵通过' : '没背出来';
    } else if (q.kind === 'choice') {
      if (!f.sel && !stu) { tuToast('先选一个答案'); return; }
      ok = norm(f.sel || stu) === norm(q.answer);
      shown = f.sel || stu;
    } else {
      if (!String(stu || '').trim()) { tuToast('先写下你的答案'); return; }
      ok = norm(stu) === norm(q.answer);
    }
    f.answered = true;
    f.streak = ok ? f.streak + 1 : 0;
    if (f.streak > f.best) f.best = f.streak;
    f.results.push({ q: q.q, answer: q.answer, student: shown, ok: ok, exp: q.exp || '', topic: q.topic || f.label, svg: q.svg || null });
    updateFocusStat();

    var v = document.getElementById('tf-verdict');
    v.innerHTML = '<div class="tf-verdict ' + (ok ? 'ok' : 'no') + '">' +
      '<b>' + (ok ? '✅ 答对了！思路保持住' : '❌ 这题要回炉，看看小狐狸怎么讲') + '</b>' +
      '<div class="tf-exp">正确答案：<b>' + tuEsc(q.answer) + '</b>' +
      (q.exp ? '<br>解析：' + tuEsc(q.exp) : '') + '</div>' +
      '<div class="tf-tutor-line">' +
        '<button type="button" id="tf-tutor-explain">🔊 小狐狸流式语音讲解' + (ok ? '' : '（错题）') + '</button>' +
        '<button type="button" id="tf-next">' + (f.idx + 1 >= f.qs.length ? '查看本轮总结 →' : '下一题 →') + '</button>' +
      '</div></div>';
    document.querySelectorAll('.tf-opt').forEach(function (b) {
      if (norm(b.getAttribute('data-opt')) === norm(q.answer)) b.classList.add('right');
      else if (b.classList.contains('sel') && !ok) b.classList.add('wrong');
    });
    var inp = document.getElementById('tf-ans'); if (inp) inp.disabled = true;
    document.getElementById('tf-tutor-explain').addEventListener('click', function () {
      Tutor.openFor({
        q: q.q, answer: q.answer, student: shown, exp: q.exp || '', topic: q.topic || f.label,
        options: q.options || null, passage: q.passage || null, svg: q.svg || null
      }, true);
    });
    document.getElementById('tf-next').addEventListener('click', function () {
      f.idx++;
      if (f.idx >= f.qs.length) finishFocus(); else renderQuestion();
    });
    if (!ok) {
      // 错题自动弹出小狐狸流式语音讲解（不打断看题，可随时关）
      Tutor.openFor({ q: q.q, answer: q.answer, student: shown, exp: q.exp || '', topic: q.topic || f.label, options: q.options || null, passage: q.passage || null, svg: q.svg || null }, true);
    }
  }
  function saveWrongItems(list, quiet) {
    /* wrongBook 是 app.js 里的顶层 let，不是 window 属性；
       必须走 app.js 暴露的 addWrongItems，否则 typeof window.wrongBook === 'undefined' 会直接静默返回。 */
    try {
      if (typeof window.addWrongItems === 'function') { window.addWrongItems(list, quiet); return; }
    } catch (e) { tuToast('加入错题本失败：' + (e && e.message ? e.message : e)); return; }
    /* 兜底：直接写当前孩子的错题本存储键 */
    try {
      var prof = (location.search.match(/[?&]p=(elsa|shawn)\b/) || [])[1] || localStorage.getItem('elsa_profile_v1') || 'elsa';
      var key = 'sxmath_wrongbook_v1::' + prof;
      var book = JSON.parse(localStorage.getItem(key) || '[]') || [];
      var added = 0;
      (list || []).forEach(function (r) {
        if (!r || !r.q || book.some(function (w) { return w.q === r.q; })) return;
        book.push({ id: 'wb' + Date.now() + Math.random().toString(36).slice(2, 7), typeId: 'tutor', typeTitle: r.topic || '小狐狸闯关', q: r.q, a: r.answer, time: new Date().toLocaleString(), svg: r.svg || null });
        added++;
      });
      if (added) {
        localStorage.setItem(key, JSON.stringify(book));
        if (typeof window.updateWrongBadge === 'function') window.updateWrongBadge();
        if (typeof window.renderWrongBook === 'function') window.renderWrongBook();
      }
      if (!quiet) tuToast(added ? '已把 ' + added + ' 道错题加入错题本' : '这些错题已经在错题本里了');
    } catch (e) { tuToast('加入错题本失败：' + (e && e.message ? e.message : e)); }
  }
  function finishFocus() {
    var f = state.focus; if (!f) return;
    stopFocusTimer();
    var done = f.results.length;
    var ok = f.results.filter(function (r) { return r.ok; }).length;
    var wrongs = f.results.filter(function (r) { return !r.ok; });
    var rate = done ? Math.round(ok / done * 100) : 0;
    var mins = Math.max(1, Math.round((Date.now() - f.start) / 60000));
    var topics = {};
    wrongs.forEach(function (r) { topics[r.topic] = (topics[r.topic] || 0) + 1; });
    var weak = Object.keys(topics).sort(function (a, b) { return topics[b] - topics[a]; });
    var advice = rate >= 85 ? '掌握得很稳，明天把错题里的 ' + wrongs.length + ' 题回炉一遍，再加点新题量。'
      : rate >= 60 ? '基础思路有了，重点看下面薄弱知识点，先听小狐狸语音讲解，再各做 3 道同类题。'
      : '别急，先把错题逐题听一遍语音讲解，弄清「先算什么、再算什么」，明天从同一题库再跑 15 分钟。';
    var html = '<div class="tf-summary">' +
      '<div class="tf-sum-head"><img src="' + FACE + '" alt="小狐狸老师"><div><h2>🎯 本轮总结 · ' + tuEsc(f.label) + '</h2>' +
      '<p>专注 ' + mins + ' 分钟 · 一题一题过，错题已自动收进错题本</p></div></div>' +
      '<div class="tf-kpis">' +
        '<div class="tf-kpi"><b>' + done + '</b><span>完成题数</span></div>' +
        '<div class="tf-kpi good"><b>' + ok + '</b><span>答对</span></div>' +
        '<div class="tf-kpi bad"><b>' + wrongs.length + '</b><span>待回炉</span></div>' +
        '<div class="tf-kpi"><b>' + rate + '%</b><span>正确率</span></div>' +
        '<div class="tf-kpi"><b>' + f.best + '</b><span>最长连对</span></div>' +
      '</div>' +
      '<div class="tf-sec-t">📊 薄弱知识点（按错题数）</div>' +
      (weak.length ? weak.map(function (t) {
        var pct = Math.round(topics[t] / Math.max(1, wrongs.length) * 100);
        return '<div class="tf-weak-row"><span title="' + tuEsc(t) + '">' + tuEsc(t) + '</span><div class="tf-weak-bar"><i style="width:' + pct + '%"></i></div><em>' + topics[t] + ' 题</em></div>';
      }).join('') : '<p style="font-size:13px;color:#5c7096">本轮全对，没有薄弱点 👏</p>') +
      '<div class="tf-sec-t">🦊 小狐狸建议</div><div class="tf-advice">' + tuEsc(advice) + '</div>' +
      (wrongs.length ? '<div class="tf-sec-t">📓 错题清单（点「讲解」逐题听语音）</div><div class="tf-wrong-list">' +
        wrongs.map(function (r, i) {
          return '<div class="tf-wrong-item"><div><b>' + (i + 1) + '. ' + tuEsc(r.q) + '</b><small>你的答案：' + tuEsc(r.student) + ' ｜ 正确：' + tuEsc(r.answer) + '</small></div>' +
            '<button type="button" data-wi="' + i + '">🔊 讲解</button></div>';
        }).join('') + '</div>' : '') +
      '<div class="tf-actions">' +
        '<button type="button" class="tf-btn ink" id="tf-again">↻ 再来一轮</button>' +
        (wrongs.length ? '<button type="button" class="tf-btn ghost" id="tf-to-wb">📓 错题全部加入错题本</button>' : '') +
        '<button type="button" class="tf-btn ghost" id="tf-home">返回主界面</button>' +
      '</div></div>';
    document.getElementById('tf-stage').innerHTML = html;
    var stage = document.getElementById('tf-stage');
    stage.querySelectorAll('button[data-wi]').forEach(function (b) {
      b.addEventListener('click', function () {
        var r = wrongs[+b.getAttribute('data-wi')];
        Tutor.openFor({ q: r.q, answer: r.answer, student: r.student, exp: r.exp, topic: r.topic, svg: r.svg || null }, true);
      });
    });
    document.getElementById('tf-again').addEventListener('click', function () { startFocus(f.key); });
    document.getElementById('tf-home').addEventListener('click', function () {
      document.getElementById('tutor-focus').classList.remove('show');
      state.focus = null;
      try { if (typeof window.showPage === 'function') window.showPage('dashboard'); } catch (e) {}
    });
    var wb = document.getElementById('tf-to-wb');
    if (wb) wb.addEventListener('click', function () { saveWrongItems(wrongs); });
    /* 本轮错题自动进错题本，不必再手动点按钮 */
    saveWrongItems(wrongs, true);
    state.focus = null;
  }

  /* ============ 错题本挂钩：每条错题加「🔊 流式讲解」 ============ */
  function patchWrongBook() {
    var list = document.getElementById('wb-list');
    if (!list) return;
    list.querySelectorAll('.wb-item').forEach(function (item) {
      if (item.querySelector('.wb-tutor-btn')) return;
      var top = item.querySelector('.wb-item-top');
      if (!top) return;
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'wb-tutor-btn'; b.textContent = '🔊 流式讲解';
      b.addEventListener('click', function () {
        var q = (item.querySelector('.wb-q') || {}).textContent || '';
        var a = (item.querySelector('.wb-a div') || {}).textContent || '';
        var t = (item.querySelector('.wb-type') || {}).textContent || '错题讲解';
        var fig = item.querySelector('.wb-fig svg');
        Tutor.openFor({ q: q.trim(), answer: a.trim(), topic: t, svg: fig ? fig.outerHTML : null }, true);
      });
      top.appendChild(b);
    });
  }
  function boot() {
    ensureUI(); ensureFocusUI();
    var list = document.getElementById('wb-list');
    if (list && window.MutationObserver) {
      new MutationObserver(patchWrongBook).observe(list, { childList: true, subtree: true });
      patchWrongBook();
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
