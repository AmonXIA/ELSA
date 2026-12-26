/* ===== 家长看板：孩子界面移出的专注天数 / 秘密花园 / 今日目标 / 打卡记录 ===== */
(function () {
  'use strict';
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function stats() {
    try { return typeof window.loadStats === 'function' ? window.loadStats() : { points: 0, diamonds: 0, days: {} }; }
    catch (e) { return { points: 0, diamonds: 0, days: {} }; }
  }
  function streak() { try { return typeof window.computeStreak === 'function' ? window.computeStreak() : 0; } catch (e) { return 0; } }
  function profile() { try { return typeof window.curProfile === 'function' ? window.curProfile() : { name: '孩子', modules: [], colors: {} }; } catch (e) { return { name: '孩子', modules: [], colors: {} }; } }
  function todayKey() { try { return typeof window.todayKey === 'function' ? window.todayKey() : ''; } catch (e) { return ''; } }
  function isModuleDone(id) { try { return typeof window.moduleDone === 'function' ? window.moduleDone(id) : false; } catch (e) { return false; } }
  function gardenStage(pts) {
    try { if (typeof window.gardenStage === 'function') return window.gardenStage(pts); } catch (e) {}
    var pct = Math.min(100, Math.round(pts / 500 * 100));
    return { emoji: pct >= 100 ? '🌳' : pct >= 60 ? '🌿' : pct >= 25 ? '🌱' : '🌰', tip: '持续练习，花园慢慢长大', pct: pct };
  }
  var FACE = './assets/parent-board.svg?v=44';

  function ensureUI() {
    if (document.getElementById('parent-board')) return;
    var el = document.createElement('div');
    el.id = 'parent-board';
    el.innerHTML = '<div class="pb-box" role="dialog" aria-label="家长看板">' +
      '<div class="pb-head">' +
        '<img src="' + FACE + '" alt="家长看板">' +
        '<div><h2>家长看板</h2><p>专注天数、秘密花园、今日目标与打卡记录，仅在此处显示</p></div>' +
        '<button type="button" class="pb-close" id="pb-close">✕ 关闭</button>' +
      '</div>' +
      '<div id="pb-content"></div>' +
    '</div>';
    document.body.appendChild(el);
    el.querySelector('#pb-close').addEventListener('click', close);
    el.addEventListener('click', function (e) { if (e.target === el) close(); });
  }
  function renderCalendar(st, p) {
    var now = new Date(), y = now.getFullYear(), m = now.getMonth();
    var startWd = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
    var html = '<div class="pb-cal-head">' + y + ' 年 ' + (m + 1) + ' 月 · 每日完成情况</div><div class="pb-cal-grid">';
    ['日', '一', '二', '三', '四', '五', '六'].forEach(function (w) { html += '<div class="pb-wd">' + w + '</div>'; });
    for (var i = 0; i < startWd; i++) html += '<div class="pb-day empty"></div>';
    for (var d = 1; d <= days; d++) {
      var dt = new Date(y, m, d);
      var key = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
      var rec = st.days && st.days[key];
      var mods = rec && rec.modules ? rec.modules : {};
      var doneKeys = Object.keys(mods).filter(function (k) { return mods[k]; });
      var dots = '';
      Object.keys(p.colors || {}).forEach(function (mid) { if (mods[mid]) dots += '<i style="background:' + p.colors[mid] + '"></i>'; });
      var cls = 'pb-day' + (doneKeys.length ? ' done' : '') + (d === now.getDate() ? ' today' : '');
      html += '<div class="' + cls + '" title="' + key + '：' + doneKeys.length + ' 项完成">' + d +
        (dots ? '<div class="pb-dots">' + dots + '</div>' : '') + '</div>';
    }
    return html + '</div>';
  }
  function renderWeek(st) {
    var labels = ['一', '二', '三', '四', '五', '六', '日'];
    var now = new Date(), dow = (now.getDay() + 6) % 7, html = '<div class="pb-weeks">';
    for (var i = 0; i < 7; i++) {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (dow - i));
      var key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      var rec = st.days && st.days[key];
      var has = !!(rec && (rec.total || rec.checkin));
      var h = has ? Math.max(14, Math.min(54, 14 + Math.round((rec.total || 5) * 0.9))) : 8;
      html += '<div class="pb-wcol"><div class="pb-wbar ' + (i === dow ? 'today' : (has ? 'has' : '')) + '" style="height:' + h + 'px"></div>' +
        '<div class="pb-wlab">' + labels[i] + (i === dow ? '·今' : '') + '</div></div>';
    }
    return html + '</div>';
  }
  function render() {
    var st = stats(), p = profile(), stk = streak();
    var tk = todayKey(), todayRec = st.days && st.days[tk];
    var g = gardenStage(st.points || 0);
    var goals = (p.modules || []).filter(function (mm) { return mm.goal; }).map(function (mm) {
      return { label: mm.title, done: isModuleDone(mm.id) };
    });
    var doneGoals = goals.filter(function (x) { return x.done; }).length;
    var keys = Object.keys(st.days || {}).sort().reverse(); /* 全部打卡记录，不再只显示最近 7 天 */
    var table = '';
    if (keys.length) {
      table = '<div class="pb-table-scroll"><table class="pb-table"><tr><th>日期</th><th>题数</th><th>正确率</th><th>用时</th><th>星星</th></tr>';
      keys.forEach(function (k) {
        var r = st.days[k];
        table += '<tr><td>' + esc(k) + '</td><td>' + (r.correct || 0) + '/' + (r.total || 0) + '</td><td>' + (r.acc || 0) + '%</td><td>' + (r.seconds || 0) + '秒</td><td>+' + (r.earned || 0) + '</td></tr>';
      });
      table += '</table></div>';
    } else table = '<p class="pb-sub">还没有练习记录，孩子完成一次练习后会自动出现在这里。</p>';
    var pid = 'elsa'; try { pid = (typeof PROFILE_ID !== 'undefined') ? PROFILE_ID : 'elsa'; } catch (e) {}
    var diag = '<div class="pb-diag">数据自检：当前孩子 ' + esc(pid === 'shawn' ? 'Shawn' : 'Elsa') +
      ' · 共 ' + keys.length + ' 天打卡记录 · 存储键 math_points_v1::' + esc(pid) +
      '（数据只存在本机浏览器，清理浏览器数据或换设备会丢失，建议定期导出备份）</div>';

    document.getElementById('pb-content').innerHTML =
      '<div class="pb-kpis">' +
        '<div class="pb-kpi hot"><b>' + stk + '</b><span>连续专注天数</span></div>' +
        '<div class="pb-kpi"><b>' + (st.points || 0) + '</b><span>累计星星</span></div>' +
        '<div class="pb-kpi"><b>' + (st.diamonds || 0) + '</b><span>钻石 / 礼物</span></div>' +
        '<div class="pb-kpi ok"><b>' + (todayRec ? '已打卡' : '未打卡') + '</b><span>今日状态</span></div>' +
      '</div>' +
      '<div class="pb-grid">' +
        '<div class="pb-card"><h3>🌸 秘密花园 <em>成长记录</em></h3>' +
          '<div class="pb-garden-plant">' + esc(g.emoji) + '</div>' +
          '<div class="pb-sub">' + esc(g.tip) + '</div>' +
          '<div class="pb-bar"><i style="width:' + (g.pct || 0) + '%"></i></div>' +
          '<div class="pb-sub">成长进度 ' + (g.pct || 0) + '% · 已收藏 ' + (st.diamonds || 0) + ' 件礼物</div>' +
        '</div>' +
        '<div class="pb-card"><h3>🎯 今日小目标 <em>' + doneGoals + '/' + goals.length + '</em></h3>' +
          '<ul class="pb-goals">' + goals.map(function (x) {
            return '<li class="' + (x.done ? 'done' : '') + '"><span class="tick">' + (x.done ? '✓' : '') + '</span>' + esc(x.label) + '</li>';
          }).join('') + '</ul>' +
        '</div>' +
        '<div class="pb-card"><h3>📊 本周专注记录</h3>' + renderWeek(st) +
          '<div class="pb-sub" style="margin-top:8px">连续 ' + stk + ' 天 · 累计 ' + (st.points || 0) + ' ⭐</div></div>' +
        '<div class="pb-card"><h3>📅 我的坚持日历</h3>' + renderCalendar(st, p) + '</div>' +
        '<div class="pb-card" style="grid-column:1/-1" data-checkins><h3>📈 全部打卡记录 <em>' + keys.length + ' 天</em></h3>' + table + diag + '</div>' +
        '<div class="pb-card" style="grid-column:1/-1"><h3>📜 星星与打卡规则</h3><ul class="pb-rules">' +
          '<li>每日打卡：完成一次练习 +10⭐；连续第 N 天额外 +2×(N-1)⭐（封顶 +20⭐）</li>' +
          '<li>正确率：≥90% +10⭐；80%~89% +6⭐；70%~79% +3⭐</li>' +
          '<li>提速奖励：刷新个人最快 +5⭐；连续每满 7 天 +1💎，可兑换花园礼物</li>' +
          '</ul></div>' +
      '</div>' +
      '<div class="pb-actions">' +
        '<button type="button" class="pb-btn" id="pb-wb">📓 查看错题本</button>' +
        '<button type="button" class="pb-btn ghost" id="pb-excel">⬇ 下载口算练习纸 Excel</button>' +
        '<button type="button" class="pb-btn ghost" id="pb-export">⬇ 导出打卡记录 CSV</button>' +
        '<button type="button" class="pb-btn" id="pb-exam">📊 考试成绩 / 试卷分析</button>' +
        '<button type="button" class="pb-btn danger" id="pb-reset">重置星星与打卡数据</button>' +
      '</div>';
    document.getElementById('pb-wb').addEventListener('click', function () {
      close(); try { if (typeof window.openWrongBook === 'function') window.openWrongBook(); } catch (e) {}
    });
    document.getElementById('pb-excel').addEventListener('click', function () {
      try { if (typeof window.paperDownloadExcel === 'function') window.paperDownloadExcel(); } catch (e) {}
    });
    document.getElementById('pb-exam').addEventListener('click', function () {
      close(); try { if (window.ExamTracker) ExamTracker.open('submit'); } catch (e) {}
    });
    document.getElementById('pb-export').addEventListener('click', function () {
      var s = stats();
      var lines = ['日期,答对,题数,正确率%,用时(秒),当日星星,完成模块'];
      Object.keys(s.days || {}).sort().forEach(function (k) {
        var r = s.days[k];
        lines.push([k, r.correct || 0, r.total || 0, r.acc || 0, r.seconds || 0, r.earned || 0,
          Object.keys(r.modules || {}).filter(function (m) { return r.modules[m]; }).join(' ')].join(','));
      });
      lines.push('累计星星,' + (s.points || 0) + ',钻石,' + (s.diamonds || 0));
      try {
        var blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = '打卡记录-' + (todayKey() || 'export') + '.csv';
        document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      } catch (e) {}
    });
    document.getElementById('pb-reset').addEventListener('click', function () {
      try { if (typeof window.resetPoints === 'function') window.resetPoints(); } catch (e) {}
      render();
    });
  }
  function open() { ensureUI(); render(); document.getElementById('parent-board').classList.add('show'); }
  function close() { var el = document.getElementById('parent-board'); if (el) el.classList.remove('show'); }
  window.ParentBoard = { open: open, close: close };
})();
