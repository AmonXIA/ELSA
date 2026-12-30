/* ELSA 云同步 + 完整备份
   - 未登录时：完全保持原来的本机存储行为，应用照常可用，不弹登录墙。
   - 家长在 ⚙️ 用同一手机号登录后：错题本、打卡、成绩试卷、跟读进度、单词本等
     localStorage 数据按 profile 同步；绘本跟读录音走云文件存储。
   - 换设备：登录同一手机号即自动拉回；不登录也能用「导出/导入完整备份」手工搬家。
   所有云端读写前都先检查 session（Auth Gate），未登录绝不访问云数据。 */
(function () {
  'use strict';
  var CFG = window.ELSA_CLOUD_CFG || null;
  var TABLE = 'elsa_sync';
  var PROFILES = ['elsa', 'shawn'];
  var TS_KEY = 'elsa_cloud_ts_v1';        /* 本机上次同步时间戳（不带 ::profile，避免被收集） */
  var SNAP_KEY = 'elsa_cloud_snap_v1';    /* 上次推送快照，用于脏检查 */
  /* 密钥与云自身的键一律不上云 */
  var SKIP = {
    'math_ai_cfg_v1': 1, 'sb_cfg_v1': 1, 'sb_ts_v1': 1,
    'elsa_cloud_ts_v1': 1, 'elsa_cloud_snap_v1': 1, 'elsa_builtin_cfg_ver': 1,
    'elsa_data_snapshots_v1': 1, 'elsa_build_tag': 1, 'et_img_cfg_v1': 1
  };
  var cloud = null, pendingOtp = null, booted = false, busy = false;

  function toast(msg) { try { if (typeof window.toast === 'function') window.toast(msg); } catch (e) {} }
  function log(msg) { try { console.log('[CloudSync] ' + msg); } catch (e) {} }
  function pid() { return (typeof window.PROFILE_ID !== 'undefined') ? window.PROFILE_ID : 'elsa'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function initCloud() {
    if (cloud) return true;
    if (!CFG || !window.WorkBuddyCloud || typeof window.WorkBuddyCloud.createWorkBuddyCloud !== 'function') return false;
    try {
      cloud = window.WorkBuddyCloud.createWorkBuddyCloud({
        endpoint: CFG.endpoint,
        oauthRelayBaseUrl: CFG.oauthRelayBaseUrl,
        publishableKey: CFG.publishableKey
      });
      return !!cloud;
    } catch (e) { log('SDK 初始化失败：' + (e && e.message)); return false; }
  }

  /* ===== Auth Gate：任何云数据访问前都必须过这一关 ===== */
  function gate() {
    if (!initCloud()) return Promise.reject(new Error('云服务未就绪，可先用「导出完整备份」搬家'));
    return cloud.auth.getSession().then(function (r) {
      if (r && r.error) throw new Error(r.error.message || '登录状态获取失败');
      if (!r || !r.data) throw new Error('NEED_LOGIN');
      return r.data;
    });
  }
  function sendOtp(phone) {
    if (!/^1\d{10}$/.test(phone)) return Promise.reject(new Error('请输入正确的 11 位手机号'));
    if (!initCloud()) return Promise.reject(new Error('云服务未就绪'));
    return cloud.auth.sendOtp({ phone: phone }).then(function (r) {
      if (r && r.error) throw new Error(r.error.message || '验证码发送失败');
      pendingOtp = { phone: phone, verificationId: r.data.verificationId, isExistingUser: r.data.isExistingUser };
      return r.data;
    });
  }
  function verifyOtp(phone, token) {
    if (!pendingOtp || pendingOtp.phone !== phone) return Promise.reject(new Error('请先点「获取验证码」'));
    if (!initCloud()) return Promise.reject(new Error('云服务未就绪'));
    return cloud.auth.verifyOtp({
      phone: pendingOtp.phone,
      verificationId: pendingOtp.verificationId,
      isExistingUser: pendingOtp.isExistingUser,
      token: String(token || '').trim()
    }).then(function (r) {
      if (r && r.error) throw new Error(r.error.message || '验证码不正确');
      pendingOtp = null;
      return r && r.data ? r.data : null;
    });
  }
  function signOut() {
    if (!initCloud()) return Promise.resolve();
    return cloud.auth.signOut().then(function () {
      try { localStorage.removeItem(TS_KEY); localStorage.removeItem(SNAP_KEY); } catch (e) {}
      updateUI();
    });
  }

  /* ===== 本机键值收集 / 写回 ===== */
  function collect(p) {
    var out = {}, suffix = '::' + p;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var full = localStorage.key(i);
        if (!full || full.slice(-suffix.length) !== suffix) continue;
        var base = full.slice(0, full.length - suffix.length);
        if (SKIP[base]) continue;
        out[base] = localStorage.getItem(full);
      }
    } catch (e) {}
    return out;
  }
  function applyKV(p, data) {
    var changed = 0;
    Object.keys(data || {}).forEach(function (base) {
      if (SKIP[base]) return;
      var full = base + '::' + p;
      try { if (localStorage.getItem(full) !== data[base]) { localStorage.setItem(full, data[base]); changed++; } } catch (e) {}
    });
    return changed;
  }
  function localTs() { try { return +(localStorage.getItem(TS_KEY) || 0); } catch (e) { return 0; } }
  function setLocalTs(t) { try { localStorage.setItem(TS_KEY, String(t)); } catch (e) {} }
  function snapshot() {
    var o = {}; PROFILES.forEach(function (p) { o[p] = collect(p); });
    try { return JSON.stringify(o); } catch (e) { return ''; }
  }

  /* ===== 云数据库同步（按 profile 一行，owner_id 由服务端 auth.uid() 填充） ===== */
  function readRow(p) {
    return cloud.database.from(TABLE).select('id,data,ts').eq('profile', p).maybeSingle()
      .then(function (r) { if (r.error) throw new Error(r.error.message || '云端读取失败'); return r.data || null; });
  }
  function writeRow(p, data, ts, id) {
    var body = { data: data, ts: ts, updated_at: new Date().toISOString() };
    if (!id) {
      body.profile = p;
      return cloud.database.from(TABLE).insert(body).select().then(function (r) {
        if (r.error) throw new Error(r.error.message || '云端写入失败');
        if (!r.data || !r.data.length) throw new Error('云端没有接受写入（权限不足）');
        return true;
      });
    }
    return cloud.database.from(TABLE).update(body).eq('id', id).select().then(function (r) {
      if (r.error) throw new Error(r.error.message || '云端更新失败');
      if (!r.data || !r.data.length) throw new Error('云端没有更新任何行（权限不足）');
      return true;
    });
  }
  function push(p, force) {
    return gate().then(function () {
      var data = collect(p), json = JSON.stringify(data);
      var snap = {}; try { snap = JSON.parse(localStorage.getItem(SNAP_KEY) || '{}'); } catch (e) {}
      if (!force && snap[p] === json && localTs()) return false;
      var ts = Date.now();
      return readRow(p).then(function (row) {
        return writeRow(p, data, ts, row && row.id).then(function () {
          snap[p] = json;
          try { localStorage.setItem(SNAP_KEY, JSON.stringify(snap)); } catch (e) {}
          setLocalTs(ts);
          return true;
        });
      });
    });
  }
  /* 首次登录 / 换设备：云端与本机都有数据时做「并集合并」，绝不单方面清空 */
  function syncOnce() {
    return gate().then(function () {
      return PROFILES.reduce(function (chain, p) {
        return chain.then(function (acc) {
          return readRow(p).then(function (row) {
            var lt = localTs();
            if (!row) return push(p, true).then(function () { return acc + 1; });
            if (!lt || (row.data && !Object.keys(row.data).length)) {
              var merged = {}, mine = collect(p);
              Object.keys(row.data || {}).forEach(function (k) { merged[k] = row.data[k]; });
              Object.keys(mine).forEach(function (k) { merged[k] = mine[k]; });
              applyKV(p, merged);
              return cloud.database.from(TABLE).update({ data: merged, ts: Date.now(), updated_at: new Date().toISOString() })
                .eq('id', row.id).select().then(function (r) {
                  if (r.error) throw new Error(r.error.message || '合并写入失败');
                  var ts = Date.now(); setLocalTs(ts);
                  try { localStorage.setItem(SNAP_KEY, JSON.stringify((function () { var o = {}; PROFILES.forEach(function (x) { o[x] = collect(x); }); return o; })())); } catch (e) {}
                  return acc + 1;
                });
            }
            if (+(row.ts || 0) > lt) { applyKV(p, row.data || {}); setLocalTs(+(row.ts || 0)); return acc + 1; }
            return push(p, false).then(function () { return acc; });
          });
        });
      }, Promise.resolve(0));
    });
  }
  function syncNow() {
    if (busy) return Promise.resolve('同步进行中');
    busy = true;
    return syncOnce().then(function (n) {
      return syncRecordings().then(function (rec) { return { profiles: n, recordings: rec }; });
    }).then(function (r) {
      busy = false; updateUI();
      var msg = '已同步' + (r.recordings ? '，录音 ' + r.recordings + ' 段' : '');
      return msg;
    }).catch(function (e) {
      busy = false; updateUI();
      if (String(e && e.message) === 'NEED_LOGIN') return '未登录';
      throw e;
    });
  }

  /* ===== 绘本跟读录音：云文件存储（users/<uid>/elsa/<profile>/shadow/a<n>_<i>.webm） ===== */
  function parseKey(key) {
    var m = /::a(\d+):(\d+)$/.exec(String(key));
    return m ? { n: m[1], i: m[2] } : null;
  }
  function keyOf(p, n, i) { return 'shadow_rec_v1::' + p + '::a' + n + ':' + i; }
  function recPrefix(session, p) { return cloud.storage.userPath(session.user.id, 'elsa/' + p + '/shadow'); }
  function recPath(session, p, file) { return cloud.storage.userPath(session.user.id, 'elsa/' + p + '/shadow/' + file); }
  function filename(key) { var k = parseKey(key); return k ? 'a' + k.n + '_' + k.i + '.webm' : ''; }
  function ab2b64(buf) {
    var u = new Uint8Array(buf), s = '';
    for (var i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b642ab(s) {
    var bin = atob(s), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }
  function exportRecs(p) {
    var S = window.ElsaShadowing;
    if (!S || !S.exportRecs) return Promise.resolve([]);
    return S.exportRecs().then(function (list) {
      return (list || []).filter(function (r) { return String(r.key).indexOf('shadow_rec_v1::' + p + '::') === 0; });
    });
  }
  function syncProfileRecordings(session, p) {
    var S = window.ElsaShadowing;
    var dir = 'users/' + session.user.id + '/elsa/' + p + '/shadow';
    return cloud.storage.list(dir, { limit: 1000 }).then(function (r) {
      var page = (r && r.data) ? r.data : r;
      if (r && r.error) throw new Error(r.error.message || '录音清单读取失败');
      var names = {};
      ((page && (page.objects || page.entries || page.data)) || []).forEach(function (o) {
        var nm = (o.name || o.path || '').split('/').pop(); if (nm) names[nm] = 1;
      });
      return exportRecs(p).then(function (list) {
        var uploaded = list.reduce(function (ch, rec) {
          return ch.then(function (n) {
            var f = filename(rec.key); if (!f || names[f] || !rec.buf) return n;
            var blob = new Blob([rec.buf], { type: rec.type || 'audio/webm' });
            return cloud.storage.upload(recPath(session, p, f), blob,
              { contentType: rec.type || 'audio/webm', upsert: true }).then(function (up) {
                if (up && up.error) { log('录音上传失败：' + up.error.message); return n; }
                return n + 1;
              });
          });
        }, Promise.resolve(0));
        /* 云端有、本机没有的：拉回来 */
        var missing = [];
        Object.keys(names).forEach(function (f) {
          var m = /^a(\d+)_(\d+)\.webm$/.exec(f);
          if (!m) return;
          var k = keyOf(p, m[1], m[2]);
          if (!list.some(function (r) { return r.key === k; })) missing.push({ file: f, key: k });
        });
        var downloaded = missing.reduce(function (ch, item) {
          return ch.then(function (n) {
            return cloud.storage.download(recPath(session, p, item.file)).then(function (res) {
              if (res && res.error) return n;
              var blob = (res && res.data) ? res.data : res;
              if (!blob) return n;
              return toArrayBuffer(blob).then(function (buf) {
                return S.importRecs([{ key: item.key, type: blob.type || 'audio/webm', t: 0, buf: buf }])
                  .then(function () { return n + 1; }).catch(function () { return n; });
              });
            }).catch(function () { return n; });
          });
        }, Promise.resolve(0));
        return Promise.all([uploaded, downloaded]).then(function (a) { return a[0] + a[1]; });
      });
    });
  }
  function syncRecordings() {
    return gate().then(function (session) {
      var S = window.ElsaShadowing;
      if (!S || !S.exportRecs || !S.importRecs || !cloud.storage) return 0;
      return PROFILES.reduce(function (chain, p) {
        return chain.then(function (acc) {
          return syncProfileRecordings(session, p)
            .catch(function (e) { log('录音同步跳过 ' + p + '：' + (e && e.message)); return 0; })
            .then(function (n) { return acc + n; });
        });
      }, Promise.resolve(0));
    }).catch(function (e) {
      if (String(e && e.message) === 'NEED_LOGIN') return 0;
      log('录音同步失败：' + (e && e.message)); return 0;   /* 尽力而为，不阻塞主同步 */
    });
  }
  function toArrayBuffer(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var fr = new FileReader(); fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error); }; fr.readAsArrayBuffer(blob);
    });
  }

  /* ===== 完整备份（无需登录，用于旧设备 → 新设备搬家） ===== */
  function exportAll() {
    var S = window.ElsaShadowing;
    var kv = {};
    PROFILES.forEach(function (p) { kv[p] = collect(p); });
    var recP = (S && S.exportRecs) ? S.exportRecs() : Promise.resolve([]);
    var imgP = (window.ExamTracker && window.ExamTracker.exportImages) ? window.ExamTracker.exportImages() : Promise.resolve([]);
    return Promise.all([recP, imgP]).then(function (all) {
      var list = all[0] || [], examImages = all[1] || [];
      var recs = list.map(function (r) {
        return { key: r.key, type: r.type || 'audio/webm', t: r.t || 0, data: r.buf ? ab2b64(r.buf) : '' };
      }).filter(function (r) { return r.data; });
      var out = { format: 'elsa-backup-v1', exportedAt: new Date().toISOString(), kv: kv, recordings: recs, examImages: examImages };
      var blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      var d = new Date();
      var day = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      a.download = 'ELSA完整备份_' + day + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      return { kv: Object.keys(kv.elsa).length + Object.keys(kv.shawn).length, recordings: recs.length, examImages: examImages.length };
    });
  }
  function importAll(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var d;
        try { d = JSON.parse(fr.result); } catch (e) { reject(new Error('备份文件格式不正确')); return; }
        if (!d || d.format !== 'elsa-backup-v1') { reject(new Error('不是 ELSA 完整备份文件')); return; }
        var n = 0;
        Object.keys(d.kv || {}).forEach(function (p) {
          if (PROFILES.indexOf(p) < 0) return;
          n += applyKV(p, d.kv[p]);
        });
        var recs = (d.recordings || []).map(function (r) {
          try { return { key: r.key, type: r.type || 'audio/webm', t: r.t || 0, buf: b642ab(r.data) }; }
          catch (e) { return null; }
        }).filter(Boolean);
        var S = window.ElsaShadowing;
        var done = (S && S.importRecs && recs.length) ? S.importRecs(recs) : Promise.resolve();
        var imgDone = (window.ExamTracker && window.ExamTracker.importImages && d.examImages)
          ? window.ExamTracker.importImages(d.examImages).then(function (c) { return c || 0; })
          : Promise.resolve(0);
        Promise.all([done, imgDone]).then(function (r) {
          resolve({ kv: n, recordings: recs.length, examImages: r[1] || 0 });
        }).catch(function () { resolve({ kv: n, recordings: 0, examImages: 0 }); });
      };
      fr.onerror = function () { reject(new Error('读取文件失败')); };
      fr.readAsText(file);
    });
  }

  /* ===== 设置面板 UI ===== */
  var uiModal = null;
  function updateUI() {
    var m = uiModal; if (!m || !document.body.contains(m)) return;
    var st = m.querySelector('#cs-status');
    if (!st) return;
    if (!initCloud()) { st.textContent = '云服务未就绪，可先用下面的「导出完整备份」搬家'; return; }
    cloud.auth.getSession().then(function (r) {
      var s = r && r.data;
      var box = m.querySelector('#cs-login'), logged = m.querySelector('#cs-logged');
      if (!s) {
        st.textContent = '未登录：数据只存在这台设备。登录后换设备也不会丢。';
        if (box) box.style.display = 'block';
        if (logged) logged.style.display = 'none';
      } else {
        var u = s.user || {};
        var name = u.phone ? String(u.phone).replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2') : (u.name || '已登录');
        st.textContent = '已登录 ' + esc(name) + ' · 自动云同步已开启';
        if (box) box.style.display = 'none';
        if (logged) logged.style.display = 'block';
      }
    }).catch(function (e) { st.textContent = '登录状态读取失败：' + esc(e && e.message); });
  }
  function bindSettings(m) {
    uiModal = m;
    var q = function (id) { return m.querySelector('#' + id); };
    var on = function (id, ev, fn) { var el = q(id); if (el) el.addEventListener(ev, fn); };
    on('cs-send', 'click', function () {
      var phone = (q('cs-phone') || {}).value || '';
      sendOtp(String(phone).trim()).then(function () { toast('验证码已发送，请查收短信'); })
        .catch(function (e) { toast('发送失败：' + (e && e.message)); });
    });
    on('cs-login-btn', 'click', function () {
      var phone = String((q('cs-phone') || {}).value || '').trim();
      var code = String((q('cs-code') || {}).value || '').trim();
      verifyOtp(phone, code).then(function () {
        toast('登录成功，正在同步…');
        return syncNow().then(function (msg) { toast(msg); }).catch(function (e) { toast('同步失败：' + (e && e.message)); });
      }).then(function () { updateUI(); }).catch(function (e) { toast('登录失败：' + (e && e.message)); });
    });
    on('cs-sync', 'click', function () {
      syncNow().then(function (msg) { toast(msg); }).catch(function (e) { toast('同步失败：' + (e && e.message)); });
    });
    on('cs-logout', 'click', function () {
      signOut().then(function () { toast('已退出登录，本机数据保留'); }).catch(function (e) { toast('退出失败：' + (e && e.message)); });
    });
    on('cs-export', 'click', function () {
      exportAll().then(function (r) { toast('已导出 ' + r.kv + ' 项数据、' + r.recordings + ' 段录音、' + (r.examImages || 0) + ' 张试卷照片'); })
        .catch(function (e) { toast('导出失败：' + (e && e.message)); });
    });
    on('cs-import', 'change', function (ev) {
      var f = ev.target.files && ev.target.files[0]; if (!f) return;
      importAll(f).then(function (r) {
        toast('已导入 ' + r.kv + ' 项数据、' + r.recordings + ' 段录音、' + (r.examImages || 0) + ' 张试卷照片，正在刷新');
        setTimeout(function () { location.reload(); }, 900);
      }).catch(function (e) { toast('导入失败：' + (e && e.message)); });
      ev.target.value = '';
    });
    /* 试卷照片外部存储（NAS / Cloudflare）设置 */
    try {
      var ic = JSON.parse(localStorage.getItem('et_img_cfg_v1') || '{}') || {};
      if (q('et-img-endpoint')) q('et-img-endpoint').value = ic.endpoint || '';
      if (q('et-img-token')) q('et-img-token').value = ic.token || '';
      if (q('et-img-hint') && ic.endpoint) q('et-img-hint').textContent = '当前：' + ic.endpoint;
    } catch (e) {}
    on('et-img-save', 'click', function () {
      var ep = String((q('et-img-endpoint') || {}).value || '').trim();
      var tk = String((q('et-img-token') || {}).value || '').trim();
      try { localStorage.setItem('et_img_cfg_v1', JSON.stringify({ endpoint: ep, token: tk })); } catch (e) {}
      if (q('et-img-hint')) q('et-img-hint').textContent = ep ? '当前：' + ep : '留空＝只存本机';
      toast(ep ? '已保存，之后上传的试卷照片会托管到：' + ep : '已切回本机大容量存储');
    });
    renderSnaps();
    updateUI();
  }
  /* 发版前自动快照：列出可一键恢复的历史版本（恢复只覆盖同名键，绝不删数据） */
  function renderSnaps() {
    var m = uiModal; if (!m) return;
    var row = m.querySelector('#cs-snap-row'); if (!row) return;
    var S = window.ElsaDataSnapshots;
    var list = (S && S.list) ? S.list() : [];
    row.innerHTML = '';
    if (!list.length) {
      row.innerHTML = '<span style="font-size:13px;color:#8a7a80;">暂无快照（下次更新版本时自动生成）</span>';
      return;
    }
    list.forEach(function (s) {
      var d = new Date(s.t || 0);
      var day = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = '恢复 ' + (s.v || '?') + ' 的数据（' + day + '）';
      b.addEventListener('click', function () {
        if (!window.confirm('把 ' + s.v + ' 版本前的历史数据覆盖回本机？\n只恢复同名数据，不会删除现在的新数据。')) return;
        var n = S.restore(s.v);
        toast('已恢复 ' + n + ' 项数据，正在刷新');
        setTimeout(function () { location.reload(); }, 800);
      });
      row.appendChild(b);
    });
  }

  /* ===== 启动 ===== */
  function boot() {
    if (booted) return; booted = true;
    if (!initCloud()) { log('未配置云服务，保持本机模式'); return; }
    gate().then(function () {
      return syncOnce().then(function () { return syncRecordings(); });
    }).then(function () {
      log('云同步已连接');
      updateUI();
    }).catch(function (e) {
      if (String(e && e.message) === 'NEED_LOGIN') { log('未登录，保持本机模式'); return; }
      log('启动同步失败：' + (e && e.message));
    });
    setInterval(function () {
      if (busy) return;
      var snap = ''; try { snap = localStorage.getItem(SNAP_KEY) || ''; } catch (e) {}
      var now = snapshot();
      if (now && now !== snap) {
        gate().then(function () { return syncOnce(); }).catch(function () {}).then(updateUI);
      }
    }, 30000);
    var flush = function () { try { gate().then(function () { return syncOnce(); }).catch(function () {}); } catch (e) {} };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', function () { if (document.hidden) flush(); });
  }
  if (window.cloud && window.cloud.auth) { /* 未来若宿主预置客户端则复用 */ cloud = window.cloud; }

  window.CloudSync = {
    boot: boot, bindSettings: bindSettings, updateUI: updateUI,
    sendOtp: sendOtp, verifyOtp: verifyOtp, signOut: signOut,
    syncNow: syncNow, exportAll: exportAll, importAll: importAll,
    session: function () { return initCloud() ? cloud.auth.getSession() : Promise.resolve({ data: null }); }
  };
})();
