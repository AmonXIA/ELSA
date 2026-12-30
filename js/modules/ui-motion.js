/* ============================================================
 * ELSA v40 · 动态交互层
 * 光斑 / 鼠标跟随光晕 / 点击涟漪与星火 / 数字滚动 / 切换过渡
 * 纯增强，不改动任何题库、答题、音频逻辑
 * ============================================================ */
(function () {
  'use strict';
  if (!document.body || !document.body.classList.contains('ux-on')) return;

  /* 极光光斑 */
  var aur = document.createElement('div');
  aur.innerHTML = '<div class="ux-aurora a"></div><div class="ux-aurora b"></div>';
  while (aur.firstChild) document.body.appendChild(aur.firstChild);

  /* 卡片鼠标跟随光晕 */
  document.addEventListener('mousemove', function (e) {
    var card = e.target && e.target.closest ? e.target.closest('.ux-card') : null;
    if (!card) return;
    var r = card.getBoundingClientRect();
    card.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100) + '%');
    card.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100) + '%');
  }, { passive: true });

  /* 点击涟漪 + 星火迸发 */
  function sparks(x, y) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (var i = 0; i < 8; i++) {
      var s = document.createElement('span');
      s.className = 'ux-spark';
      var a = (Math.PI * 2 * i) / 8 + Math.random() * .4;
      var d = 34 + Math.random() * 46;
      s.style.left = x + 'px'; s.style.top = y + 'px';
      s.style.setProperty('--dx', Math.cos(a) * d + 'px');
      s.style.setProperty('--dy', Math.sin(a) * d + 'px');
      s.style.background = i % 2 ? '#fff6cd' : '#ffd45e';
      document.body.appendChild(s);
      setTimeout(function (el) { return function () { el.remove(); }; }(s), 700);
    }
  }
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('.ux-btn, .ux-node, .ux-book-chip, .ux-more-chip, .ux-rate, .ux-tab, .ux-level, .ux-start-bubble, .hd-chip, .hd-crayon, .hd-petal-label, .hd-dot-step, .hd-book-card, .hd-bubble') : null;
    if (!t) return;
    if (t.classList.contains('ux-btn')) {
      var r = document.createElement('span');
      r.className = 'ux-ripple';
      var box = t.getBoundingClientRect();
      r.style.left = (e.clientX - box.left - 8) + 'px';
      r.style.top = (e.clientY - box.top - 8) + 'px';
      t.appendChild(r);
      setTimeout(function () { r.remove(); }, 700);
    }
    sparks(e.clientX, e.clientY);
  }, true);

  /* 数字滚动（若页面出现 .ux-count） */
  function animateCount(el) {
    var target = Number(el.getAttribute('data-count') || el.textContent.replace(/\D/g, '') || 0);
    var start = performance.now(), dur = 900;
    function step(now) {
      var p = Math.min(1, (now - start) / dur);
      el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  document.querySelectorAll('.ux-count').forEach(animateCount);

  /* 切换孩子：淡出过渡后再交给原逻辑 reload */
  if (typeof window.switchProfile === 'function') {
    var orig = window.switchProfile;
    window.switchProfile = function (id) {
      if (id === (typeof PROFILE_ID !== 'undefined' ? PROFILE_ID : null)) return;
      document.body.classList.add('ux-leaving');
      setTimeout(function () { orig(id); }, 220);
    };
  }

  /* 元素进入视口时补一次入场（长列表滚动） */
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('ux-in'); io.unobserve(en.target); }
      });
    }, { threshold: .12 });
    document.querySelectorAll('.ux-node, .ux-book-chip, .ux-card').forEach(function (el) { io.observe(el); });
  }
})();
