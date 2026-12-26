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
    var mods = [{ id: 'dashboard', icon: '🏠', title: '首页', act: "showPage('dashboard')" }];
    var pid = '';
    try { pid = typeof PROFILE_ID !== 'undefined' ? PROFILE_ID : ''; } catch (e) {}
    var listen = { id: 'listen', icon: '🎧', title: '磨耳朵', act: "showPage('listen')" };
    // Elsa 的模块表里没有磨耳朵（左侧栏单独置顶），太阳花里要补上
    if (pid !== 'shawn' && document.getElementById('page-listen')) mods.push(listen);
    mods = mods.concat(curModules());
    // 100 以内口算练习页存在，但 v43 之后没有任何入口，这里给 Elsa 补回入口
    if (pid !== 'shawn' && document.getElementById('page-paper')) {
      mods.push({ id: 'paper', icon: '📄', title: '口算练习', act: "showPage('paper')" });
    }
    if (pid === 'shawn' && document.getElementById('page-listen')) mods.push(listen);
    var html = '';
    mods.forEach(function (m, i) {
      var safeAct = String(m.act || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      html += '<button type="button" class="sf-petal" data-page="' + m.id + '" onclick="window.__sfPick && window.__sfPick(\'' + safeAct + '\')">' +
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
    document.body.classList.toggle('sf-menu-open', sfOpen);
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
    document.body.classList.remove('sf-menu-open');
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
