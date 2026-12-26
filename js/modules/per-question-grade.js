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

  /* 找到这个输入框对应的「批改本组」所用的同一个答案。
     返回 { kind: 'num', key } 用 gradeOne 判，{ kind: 'text', key } 用 gradeText 判；
     找不到时返回 null，调用方不能据此判错。 */
  function resolveKey(inp) {
    var type = inp.getAttribute('data-type');
    var i = parseInt(inp.getAttribute('data-i'), 10);
    if (isNaN(i)) return null;

    /* Shawn 数学思维 / 数学计算：.sm-input[data-g][data-i]，答案在 shawnKeys（同 gradeShawn） */
    var g = inp.getAttribute('data-g');
    if (inp.classList.contains('sm-input') && g) {
      try {
        if (typeof shawnKeys !== 'undefined' && shawnKeys && shawnKeys[g] && shawnKeys[g][i] !== undefined) {
          return { kind: 'num', key: shawnKeys[g][i] };
        }
      } catch (e) {}
      return null;
    }

    /* Elsa 思维小练：.think-input[data-type][data-i]，答案在 thinkKeys（同 gradeThink） */
    if (inp.classList.contains('think-input') && type) {
      try {
        if (typeof thinkKeys !== 'undefined' && thinkKeys && thinkKeys[type] && thinkKeys[type][i]) {
          var tk = thinkKeys[type][i];
          if (tk.type === 'num' && tk.key) return { kind: 'num', key: tk.key };
        }
      } catch (e) {}
      return null;
    }

    /* Elsa 口算 / 竖式：.ans-input[data-type][data-i]，答案在 currentCalc（同 gradeCalcInputs） */
    if (type) {
      try {
        if (typeof currentCalc !== 'undefined' && currentCalc && currentCalc[type] && currentCalc[type][i]) {
          return { kind: 'num', key: currentCalc[type][i].key, ans: currentCalc[type][i].ans };
        }
      } catch (e) {}
    }

    /* Shawn 英语语法 / 真题：输入框在 <section id="seN"> / <section id="erN"> 里，答案在 engSecItems（同 gradeEng） */
    try {
      var sec = inp.closest('section[id]');
      if (sec && typeof engSecItems !== 'undefined' && engSecItems && engSecItems[sec.id] && engSecItems[sec.id][i]) {
        var eit = engSecItems[sec.id][i];
        if (eit.ans !== undefined && eit.ans !== null) return { kind: 'text', key: eit.ans, ans: eit.ans };
        return null;
      }
    } catch (e) {}

    /* 当前打开的通用模块：英语词组（.ph-input，同 gradeGeneric 的 phrase 分支）及其它 .g-input */
    if (!type && inp.classList.contains('g-input')) {
      try {
        if (typeof curGeneric !== 'undefined' && curGeneric && curGeneric.items && curGeneric.items[i]) {
          var it = curGeneric.items[i];
          var kind = curGeneric.cfg && curGeneric.cfg.kind;
          if (inp.classList.contains('ph-input') || kind === 'phrase' || kind === 'eng' || kind === 'mcq') {
            if (it.ans !== undefined && it.ans !== null) return { kind: 'text', key: it.ans, ans: it.ans };
            return null;
          }
          if (it.key !== undefined && it.key !== null) return { kind: 'num', key: it.key, ans: it.ans };
          return null;
        }
      } catch (e) {}
    }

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
    /* 找不到标准答案时不判定：既不打叉，也不自动加入错题本 */
    if (!resolved) {
      clearMark(inp);
      return;
    }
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
