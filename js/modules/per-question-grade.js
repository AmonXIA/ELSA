/* v54 一题一题即时批改：输入框失焦或按回车时立刻判定对错 */
(function () {
  'use strict';

  function markCard(inp, ok) {
    var card = inp.closest('.calc-item, .vcol, .think-item, .g-item, .eng-item, .item, li, .q-card') || inp.parentElement;
    if (!card) return;
    card.classList.remove('right', 'wrong', 'pq-right', 'pq-wrong');
    card.classList.add(ok ? 'right' : 'wrong');
    card.classList.add(ok ? 'pq-right' : 'pq-wrong');
    var mk = card.querySelector('.mark');
    if (mk) mk.textContent = ok ? '\u2713' : '\u2717';
  }

  function clearMark(inp) {
    var card = inp.closest('.calc-item, .vcol, .think-item, .g-item, .eng-item, .item, li, .q-card') || inp.parentElement;
    if (!card) return;
    card.classList.remove('right', 'wrong', 'pq-right', 'pq-wrong');
    var mk = card.querySelector('.mark');
    if (mk) mk.textContent = '';
  }

  function resolveKey(inp) {
    var type = inp.getAttribute('data-type');
    var i = parseInt(inp.getAttribute('data-i'), 10);
    if (isNaN(i)) return null;

    try {
      if (typeof currentCalc !== 'undefined' && currentCalc && type && currentCalc[type] && currentCalc[type][i]) {
        return { kind: 'num', key: currentCalc[type][i].key, ans: currentCalc[type][i].ans };
      }
    } catch (e) {}

    try {
      if (typeof paperState !== 'undefined' && paperState && type && paperState[type] && paperState[type][i]) {
        var it = paperState[type][i];
        return { kind: 'num', key: it.key || [it.a], ans: it.a };
      }
    } catch (e) {}

    try {
      if (typeof currentThink !== 'undefined' && currentThink && type && currentThink[type] && currentThink[type][i]) {
        return { kind: 'num', key: currentThink[type][i].key, ans: currentThink[type][i].ans };
      }
    } catch (e) {}

    var dataAns = inp.getAttribute('data-ans');
    if (dataAns != null && dataAns !== '') {
      return { kind: 'text', key: dataAns, ans: dataAns };
    }
    return null;
  }

  function gradeInput(inp) {
    if (!inp || !inp.classList.contains('ans-input')) return;
    var val = String(inp.value || '').trim();
    if (!val) {
      clearMark(inp);
      return;
    }
    var resolved = resolveKey(inp);
    var ok = false;
    if (resolved) {
      if (resolved.kind === 'num' && typeof gradeOne === 'function') {
        ok = gradeOne(val, resolved.key);
      } else if (resolved.kind === 'text' && typeof gradeText === 'function') {
        ok = gradeText(val, resolved.key);
      } else if (resolved.kind === 'text') {
        ok = val.toLowerCase().replace(/\s+/g, '') === String(resolved.key).toLowerCase().replace(/\s+/g, '');
      }
    } else if (typeof gradeOne === 'function' && inp.getAttribute('data-key')) {
      try {
        var k = JSON.parse(inp.getAttribute('data-key'));
        ok = gradeOne(val, k);
      } catch (e) {}
    }
    markCard(inp, ok);
    if (!ok && typeof window.autoAddWrongOnMiss === 'function') {
      try { window.autoAddWrongOnMiss(inp); } catch (e) {}
    }
  }

  function onFocusOut(e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('ans-input')) gradeInput(t);
  }

  function onKey(e) {
    if (e.key !== 'Enter') return;
    var t = e.target;
    if (t && t.classList && t.classList.contains('ans-input')) {
      e.preventDefault();
      gradeInput(t);
      var all = Array.prototype.slice.call(document.querySelectorAll('.ans-input'));
      var idx = all.indexOf(t);
      if (idx >= 0 && idx < all.length - 1) {
        all[idx + 1].focus();
      }
    }
  }

  document.addEventListener('focusout', onFocusOut, true);
  document.addEventListener('keydown', onKey, true);
  window.gradeSingleInput = gradeInput;
})();
