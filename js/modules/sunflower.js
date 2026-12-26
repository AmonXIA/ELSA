/* v54 浮动太阳花模块入口 — 替代底部导航 */
(function () {
  'use strict';
  var sfOpen = false;

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function curModules() {
    try {
      if (typeof curProfile === 'function') return curProfile().modules || [];
    } catch (e) {}
    return [];
  }

  function renderSunflower() {
    var petals = document.getElementById('sf-petals');
    if (!petals) return;
    var mods = [{ id: 'dashboard', icon: '🏠', title: '首页', act: "showPage('dashboard')" }].concat(curModules());
    var n = mods.length || 1;
    /* 只向左上方展开成扇形，避免花瓣被屏幕右侧和底部裁掉 */
    var radius = n <= 6 ? 230 : (n <= 9 ? 250 : 270);
    var html = '';
    mods.forEach(function (m, i) {
      var angle = (n === 1 ? 225 : 180 + (90 / (n - 1)) * i) * Math.PI / 180;
      var tx = Math.cos(angle) * radius;
      var ty = Math.sin(angle) * radius;
      var safeAct = String(m.act || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      html += '<button type="button" class="sf-petal" data-page="' + m.id + '" style="--tx:' + tx.toFixed(1) + 'px;--ty:' + ty.toFixed(1) + 'px" onclick="window.__sfPick && window.__sfPick(\'' + safeAct + '\')">' +
        '<span class="sf-ico">' + (m.icon || '•') + '</span>' +
        '<span class="sf-label">' + escapeHtml(m.title) + '</span></button>';
    });
    petals.innerHTML = html;
  }

  function sfToggle() {
    sfOpen = !sfOpen;
    var launcher = document.getElementById('sunflower-launcher');
    var backdrop = document.getElementById('sf-backdrop');
    var core = document.getElementById('sf-core');
    if (launcher) launcher.classList.toggle('open', sfOpen);
    if (backdrop) {
      backdrop.hidden = !sfOpen;
      backdrop.classList.toggle('show', sfOpen);
    }
    if (core) core.setAttribute('aria-expanded', sfOpen ? 'true' : 'false');
  }

  function sfClose() {
    if (!sfOpen) return;
    sfOpen = false;
    var launcher = document.getElementById('sunflower-launcher');
    var backdrop = document.getElementById('sf-backdrop');
    var core = document.getElementById('sf-core');
    if (launcher) launcher.classList.remove('open');
    if (backdrop) { backdrop.classList.remove('show'); backdrop.hidden = true; }
    if (core) core.setAttribute('aria-expanded', 'false');
  }

  function sfPick(act) {
    sfClose();
    try { eval(act); } catch (e) { console.warn('sfPick', e); }
  }
  window.__sfPick = sfPick;
  window.renderSunflower = renderSunflower;
  window.sfToggle = sfToggle;
  window.sfClose = sfClose;

  function bind() {
    var core = document.getElementById('sf-core');
    var backdrop = document.getElementById('sf-backdrop');
    if (core && !core._sfBound) {
      core._sfBound = true;
      core.addEventListener('click', function (e) { e.stopPropagation(); sfToggle(); });
    }
    if (backdrop && !backdrop._sfBound) {
      backdrop._sfBound = true;
      backdrop.addEventListener('click', sfClose);
    }
    renderSunflower();
  }

  function patch() {
    if (typeof window.renderBottomNav === 'function') {
      window.renderBottomNav = function () { renderSunflower(); };
    }
    bind();
    var origSwitch = window.switchProfile;
    if (typeof origSwitch === 'function' && !origSwitch._sf) {
      window.switchProfile = function (id) {
        var r = origSwitch.apply(this, arguments);
        setTimeout(renderSunflower, 50);
        return r;
      };
      window.switchProfile._sf = true;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(patch, 100); });
  } else {
    setTimeout(patch, 100);
  }
  window.addEventListener('load', function () { setTimeout(patch, 200); });
})();
