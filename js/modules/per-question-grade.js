/* v54 一题一题即时批改：输入框失焦或按回车时立刻判定对错
   修正：答案一律取各模块自己保存的答案；找不到答案时不判定，避免把做对的题标成错。 */
(function () {
  'use strict';

  var INPUT_SEL = 'input.ans-input, input.paper-inline';

  function isGradable(el) {
    if (!el || !el.classList || el.tagName !== 'INPUT') return false;
    if (el.type === 'hidden') return false;
    return el.classList.contains('ans-input') || el.classList.contains('paper-inline');
  }

  function cardOf(inp) {
    return inp.closest('.calc-item, .vcol, .think-item, .paper-item, .g-item, .eng-item, .q-card') || inp.parentElement;
  }

  function markCard(inp, ok) {
    var card = cardOf(inp);
    if (!card) return;
    card.classList.remove('right', 'wrong', 'pq-right', 'pq-wrong');
    card.classList.add(ok ? 'right' : 'wrong');
    card.classList.add(ok ? 'pq-right' : 'pq-wrong');
    var mk = card.querySelector('.mark');
    if (mk) mk.textContent = ok ? '\u2713' : '\u2717';
  }

  function clearMark(inp) {
    var card = cardOf(inp);
    if (!card) return;
    card.classList.remove('right', 'wrong', 'pq-right', 'pq-wrong');
    var mk = card.querySelector('.mark');
    if (mk) mk.textContent = '';
  }

  function idxOf(inp) {
    var i = parseInt(inp.getAttribute('data-i'), 10);
    return isNaN(i) ? -1 : i;
  }

  function numKey(k) {
    if (k == null) return null;
    return Array.isArray(k) ? k : [k];
  }

  /* 返回 { kind: 'num'|'text', key } 或 null（找不到答案） */
  function resolveKey(inp) {
    var i = idxOf(inp);
    if (i < 0) return null;

    // 100 以内口算练习：input.paper-inline[data-g][data-i]
    if (inp.closest('#page-paper')) {
      try {
        var gid = inp.getAttribute('data-g');
        var sec = null;
        if (typeof PAPER !== 'undefined' && PAPER) PAPER.forEach(function (s) { if (s.id === gid) sec = s; });
        var pit = sec && sec.items && sec.items[i];
        if (!pit) return null;
        if (pit.options) return { kind: 'choice', key: pit.a };
        return { kind: 'num', key: [pit.a] };
      } catch (e) { return null; }
    }

    // 思维小练
    if (inp.classList.contains('think-input')) {
      try {
        var tid = inp.getAttribute('data-type');
        var tk = (typeof thinkKeys !== 'undefined' && thinkKeys[tid]) ? thinkKeys[tid][i] : null;
        if (!tk || tk.type !== 'num') return null;
        return { kind: 'num', key: numKey(tk.key) };
      } catch (e) { return null; }
    }

    // 计算小练
    if (inp.closest('#page-calc')) {
      try {
        var ct = inp.getAttribute('data-type');
        var cp = (typeof currentCalc !== 'undefined' && currentCalc[ct]) ? currentCalc[ct][i] : null;
        if (!cp || cp.key == null) return null;
        return { kind: 'num', key: numKey(cp.key) };
      } catch (e) { return null; }
    }

    // Shawn 数学思维 / 数学计算
    if (inp.classList.contains('sm-input')) {
      try {
        var sg = inp.getAttribute('data-g');
        var sk = (typeof shawnKeys !== 'undefined' && shawnKeys[sg]) ? shawnKeys[sg][i] : null;
        if (sk == null) return null;
        return { kind: 'num', key: numKey(sk) };
      } catch (e) { return null; }
    }

    // Shawn 英语语法分组 / 中考真题
    var secEl = inp.closest('section.type');
    if (secEl && secEl.id) {
      try {
        var eit = (typeof engSecItems !== 'undefined' && engSecItems[secEl.id]) ? engSecItems[secEl.id][i] : null;
        if (!eit || eit.ans == null) return null;
        return { kind: 'text', key: eit.ans };
      } catch (e) { return null; }
    }

    // 通用模块页（练习、英语、英语词组）
    if (inp.closest('#page-module')) {
      try {
        if (typeof curGeneric === 'undefined' || !curGeneric || !curGeneric.items) return null;
        var it = curGeneric.items[i];
        if (!it) return null;
        var kind = curGeneric.cfg && curGeneric.cfg.kind;
        if (kind === 'phrase' || kind === 'eng') {
          return it.ans == null ? null : { kind: 'text', key: it.ans };
        }
        if (it.key != null) return { kind: 'num', key: numKey(it.key) };
        if (it.ans != null) return { kind: 'text', key: it.ans };
        return null;
      } catch (e) { return null; }
    }

    var dataAns = inp.getAttribute('data-ans');
    if (dataAns != null && dataAns !== '') return { kind: 'text', key: dataAns };
    return null;
  }

  function sameChoice(val, ans) {
    return String(val).trim() === String(ans).trim();
  }

  function gradeInput(inp) {
    if (!isGradable(inp)) return;
    var val = String(inp.value || '').trim();
    if (!val) {
      clearMark(inp);
      return;
    }
    var resolved = resolveKey(inp);
    if (!resolved) {
      // 找不到这道题的答案：不判定，也不记错题
      clearMark(inp);
      return;
    }
    var ok = false;
    if (resolved.kind === 'choice') {
      ok = sameChoice(val, resolved.key);
    } else if (resolved.kind === 'num' && typeof gradeOne === 'function') {
      ok = !!gradeOne(val, resolved.key);
    } else if (typeof gradeText === 'function') {
      ok = !!gradeText(val, resolved.key);
    } else {
      ok = val.toLowerCase().replace(/\s+/g, '') === String(resolved.key).toLowerCase().replace(/\s+/g, '');
    }
    markCard(inp, ok);
    if (!ok && typeof window.autoAddWrongOnMiss === 'function') {
      try { window.autoAddWrongOnMiss(inp); } catch (e) {}
    }
  }

  function onFocusOut(e) {
    if (isGradable(e.target)) gradeInput(e.target);
  }

  function onKey(e) {
    if (e.key !== 'Enter') return;
    var t = e.target;
    if (!isGradable(t)) return;
    e.preventDefault();
    gradeInput(t);
    var scope = t.closest('.page') || document;
    var all = Array.prototype.slice.call(scope.querySelectorAll(INPUT_SEL)).filter(isGradable);
    var idx = all.indexOf(t);
    if (idx >= 0 && idx < all.length - 1) all[idx + 1].focus();
  }

  document.addEventListener('focusout', onFocusOut, true);
  document.addEventListener('keydown', onKey, true);
  window.gradeSingleInput = gradeInput;
})();
