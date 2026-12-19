/* app.js — واجهة «جرعة»: الحاسبة + قاعدة أدوية FDA + القوالب والسجل */
(function () {
  'use strict';
  var E = window.JEngine, num = E.num, fmt = E.fmt;
  var $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, rnd = function (a, b) { return a + Math.random() * (b - a); };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var tc = function (s) { return String(s || '').replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }); };
  var ls = { get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };

  /* ───────── الحالة ───────── */
  var S = { ageV: '', ageU: 'y', w: '', unit: 'kg', h: '', rule: 'kg_dose', val: '', freq: 3, form: 'liq', cmg: '', cml: '5', ust: '', step: 0.1, ustep: 0.5, maxS: '', maxD: '', days: '', pack: '' };
  var KEEP = ['rule', 'val', 'freq', 'form', 'cmg', 'cml', 'ust', 'step', 'ustep', 'maxS', 'maxD', 'days', 'pack'];
  (function () { var sv = ls.get('jr.s', {}); KEEP.forEach(function (k) { if (sv[k] != null) S[k] = sv[k]; }); })();
  var drug = null, rng = null, srcTxt = '', P = ls.get('jr.p', []), H = ls.get('jr.h', []), cur = null, unlocked = false;
  var RK = { kg_dose: 'ملغ/كغم — للجرعة', kg_day: 'ملغ/كغم — يومياً', m2_dose: 'ملغ/م² — للجرعة', m2_day: 'ملغ/م² — يومياً', fixed: 'جرعة ثابتة (ملغ)' };
  var GN = { neo: ['حديث ولادة', 'y'], inf: ['رضيع', 'o'], child: ['طفل', 'g'], teen: ['مراهق', 'b'], adult: ['بالغ', 'g'], old: ['مسن', 'o'] };

  /* ───────── أدوات واجهة ───────── */
  var tt = $('#toast'), tm;
  function toast(m, ms) { clearTimeout(tm); tt.textContent = m; tt.classList.add('on'); tm = setTimeout(function () { tt.classList.remove('on'); }, ms || 2200); }
  function sparks(cx, cy, n, far) {
    if (reduce) return; var cs = ['#E8C468', '#fff1b8', '#3FC7A5', '#fff'];
    for (var i = 0; i < n; i++) { var a = Math.PI * 2 * i / n, d = rnd(far * .4, far), s = document.createElement('span'); s.className = 'spk';
      s.style.cssText = 'left:' + cx + 'px;top:' + cy + 'px;--x:' + Math.cos(a) * d + 'px;--y:' + Math.sin(a) * d + 'px;--c:' + cs[i % 4]; document.body.appendChild(s); setTimeout(function (m) { m.remove(); }.bind(null, s), 900); }
  }
  function wipe() { if (reduce) return; var w = document.createElement('div'); w.id = 'wipe'; document.body.appendChild(w); setTimeout(function () { w.remove(); }, 950); }
  function save() { var o = {}; KEEP.forEach(function (k) { o[k] = S[k]; }); ls.set('jr.s', o); }
  function seg(id, key, cb) {
    var el = $(id), b = $('b', el), bs = $$('button', el);
    function place() { var a = bs.filter(function (x) { return String(S[key]) === x.dataset.v; })[0] || bs[0]; bs.forEach(function (x) { x.classList.toggle('on', x === a); }); b.style.width = a.offsetWidth + 'px'; b.style.transform = 'translateX(' + a.offsetLeft + 'px)'; }
    bs.forEach(function (x) { x.onclick = function () { S[key] = x.dataset.v; place(); if (cb) cb(); upd(); }; });
    el._p = place; setTimeout(place, 80); addEventListener('resize', place); return el;
  }
  function chips(id, opts, key, cb, toggle) {
    var el = $(id); el.innerHTML = opts.map(function (o) { return '<button class="chip" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('');
    var mark = function () { $$('.chip', el).forEach(function (c) { c.classList.toggle('on', String(S[key]) === c.dataset.v); }); };
    $$('.chip', el).forEach(function (c) { c.onclick = function () { var v = isNaN(+c.dataset.v) ? c.dataset.v : +c.dataset.v; S[key] = (toggle && S[key] === v) ? '' : v; mark(); if (cb) cb(); upd(); }; });
    el._m = mark; mark(); return el;
  }
  function bind(id, key) { var el = $(id); el.value = S[key]; el.addEventListener('input', function () { S[key] = el.value; if (key === 'cml' || key === 'days') { $('#vol')._m(); dchips(); } upd(); }); }
  function setVal(id, key, v) { S[key] = v; $(id).value = v; }

  /* ───────── بناء عناصر الحاسبة ───────── */
  seg('#ageu', 'ageU'); seg('#unit', 'unit'); seg('#form', 'form', formUi);
  chips('#rule', Object.keys(RK).map(function (k) { return [k, RK[k]]; }), 'rule', function () { rng = null; ruleUi(); });
  chips('#freq', [1, 2, 3, 4, 5, 6].map(function (n) { return [n, n + '×']; }), 'freq');
  chips('#step', [0.1, 0.25, 0.5, 1].map(function (n) { return [n, n + ' مل']; }), 'step');
  chips('#ustep', [[1, 'قرص كامل'], [0.5, 'نصف قرص'], [0.25, 'ربع قرص']], 'ustep');
  $('#vol').innerHTML = [1, 2.5, 5, 10].map(function (v) { return '<button class="chip" data-v="' + v + '">لكل ' + v + ' مل</button>'; }).join('');
  $('#vol')._m = function () { $$('.chip', $('#vol')).forEach(function (c) { c.classList.toggle('on', +c.dataset.v === num(S.cml)); }); };
  $$('.chip', $('#vol')).forEach(function (c) { c.onclick = function () { setVal('#cml', 'cml', c.dataset.v); $('#vol')._m(); upd(); }; });
  function dchips() { var el = $('#dchips'); if (!el.children.length) { el.innerHTML = [3, 5, 7, 10, 14].map(function (d) { return '<button class="chip" data-v="' + d + '">' + d + ' أيام</button>'; }).join(''); $$('.chip', el).forEach(function (c) { c.onclick = function () { setVal('#days', 'days', c.dataset.v); dchips(); upd(); }; }); }
    $$('.chip', el).forEach(function (c) { c.classList.toggle('on', +c.dataset.v === num(S.days)); }); }
  function packUi() { var liq = S.form === 'liq', opts = liq ? [60, 100, 120, 150, 200] : [10, 14, 20, 28, 30, 60];
    $('#phint').textContent = liq ? 'حجم العبوة بالمل (لحساب عدد العبوات)' : 'عدد الأقراص في العلبة (لحساب عدد العلب)';
    chips('#pack', opts.map(function (n) { return [n, n + (liq ? ' مل' : '')]; }), 'pack', null, true); }
  ['age:ageV', 'w:w', 'h:h', 'val:val', 'cmg:cmg', 'cml:cml', 'ust:ust', 'maxS:maxS', 'maxD:maxD', 'days:days'].forEach(function (p) { p = p.split(':'); bind('#' + p[0], p[1]); });
  $$('.step').forEach(function (b) { b.onclick = function () { var v = num(S.w) || 0; v = Math.max(0, +(v + (+b.dataset.d)).toFixed(2)); setVal('#w', 'w', v ? String(v) : ''); upd(); }; });
  function ruleUi() {
    $('#vl').textContent = { kg_dose: 'ملغ لكل كغم — للجرعة الواحدة', kg_day: 'ملغ لكل كغم — يومياً (تُقسّم على المرات)', m2_dose: 'ملغ لكل م² — للجرعة الواحدة', m2_day: 'ملغ لكل م² — يومياً (تُقسّم على المرات)', fixed: 'الجرعة الثابتة للمرة الواحدة (ملغ)' }[S.rule];
    var r = $('#rng'); r.innerHTML = rng ? [rng[0], rng[1]].map(function (v, i) { return '<button class="chip' + (num(S.val) === v ? ' on' : '') + '" data-v="' + v + '">' + (i ? 'الحد الأعلى ' : 'الحد الأدنى ') + fmt(v, 3) + '</button>'; }).join('') : '';
    $$('.chip', r).forEach(function (c) { c.onclick = function () { setVal('#val', 'val', c.dataset.v); ruleUi(); upd(); }; });
    if ($('#rule')._m) $('#rule')._m();
  }
  function formUi() { var l = S.form === 'liq'; $('#fl').style.display = l ? '' : 'none'; $('#fs').style.display = l ? 'none' : ''; packUi(); strUi(); }
  function strUi() {
    var el = $('#strc'), h = '';
    if (drug) { (drug.liq || []).forEach(function (s, i) { h += '<button class="chip" data-t="l" data-i="' + i + '">' + fmt(s.mg, 3) + ' ملغ / ' + fmt(s.ml, 2) + ' مل</button>'; });
      (drug.sol || []).forEach(function (s, i) { h += '<button class="chip" data-t="s" data-i="' + i + '">' + fmt(s.mg, 3) + ' ملغ (قرص/كبسولة)</button>'; }); }
    el.innerHTML = h ? '<div class="hint" style="width:100%;margin:0 0 2px">تراكيز مستخرجة من ملصق FDA — اضغط لتطبيقها</div>' + h : '';
    $$('.chip', el).forEach(function (c) { c.onclick = function () { var i = +c.dataset.i;
      if (c.dataset.t === 'l') { var s = drug.liq[i]; S.form = 'liq'; setVal('#cmg', 'cmg', String(s.mg)); setVal('#cml', 'cml', String(s.ml)); } else { S.form = 'sol'; setVal('#ust', 'ust', String(drug.sol[i].mg)); }
      $('#form')._p(); formUi(); $('#vol')._m(); upd(); toast('تم تطبيق التركيز'); }; });
  }

  /* ───────── الحساب والعرض ───────── */
  function inputs() {
    var w = num(S.w), kg = S.unit === 'lb' ? w * 0.45359237 : w;
    return { kg: kg, cm: num(S.h), ageM: S.ageV !== '' ? E.ageMonths(num(S.ageV), S.ageU) : NaN, rule: S.rule, val: num(S.val), freq: S.freq, form: S.form, cmg: num(S.cmg), cml: num(S.cml), ust: num(S.ust),
      step: S.step, ustep: S.ustep, maxS: num(S.maxS), maxD: num(S.maxD), days: num(S.days), pack: num(S.pack) };
  }
  function pillsSvg(u) {
    var n = Math.ceil(u - 1e-9), full = Math.floor(u + 1e-9), fr = u - full, it = Math.min(n, 10), w = it * 40 + 8, o = '<svg class="pills" viewBox="0 0 ' + w + ' 64" aria-hidden="true"><defs>';
    for (var i = 0; i < it; i++) { var f = i < full ? 1 : fr; o += '<clipPath id="pc' + i + '"><rect x="' + (8 + i * 40) + '" y="10" width="' + (34 * f) + '" height="44"/></clipPath>'; }
    o += '</defs>';
    for (var j = 0; j < it; j++) { var cx = 24 + j * 40; o += '<circle cx="' + cx + '" cy="32" r="17" fill="rgba(255,255,255,.08)" stroke="currentColor" stroke-opacity=".45" stroke-width="1.5"/><circle cx="' + cx + '" cy="32" r="17" fill="#f4f1ea" clip-path="url(#pc' + j + ')"/><path d="M' + (cx - 11) + ' 32h22" stroke="#9aa" stroke-opacity=".55" stroke-width="1.4"/>'; }
    if (n > it) o += '<text x="' + (w - 6) + '" y="58" font-size="10" font-weight="700" fill="currentColor" text-anchor="end">+' + (n - it) + '</text>';
    return o + '</svg>';
  }
  var tw = {};
  function tween(id, to, d) {
    var el = $('#' + id), from = parseFloat(el.dataset.v) || 0; el.dataset.v = to;
    if (reduce) { el.textContent = fmt(to, d); return; } cancelAnimationFrame(tw[id]); var t0 = performance.now();
    (function f(n) { var p = Math.min(1, (n - t0) / 700), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(from + (to - from) * e, d); if (p < 1) tw[id] = requestAnimationFrame(f); })(t0);
  }
  var MAXES = [5, 10, 15, 20, 30, 60, 120];
  function render() {
    var inp = inputs(), r = E.compute(inp), box = $('#res'); cur = r && !r.miss ? r : null;
    var g = isFinite(inp.ageM) && inp.ageM >= 0 ? E.ageGroup(inp.ageM) : null, bsa = inp.kg > 0 && inp.cm > 0 ? E.bsa(inp.cm, inp.kg) : NaN, bh = '';
    if (g) bh += '<span class="tg ' + GN[g][1] + '">' + GN[g][0] + '</span>';
    if (isFinite(bsa)) bh += '<span class="tg b">المساحة السطحية ' + fmt(bsa, 2) + ' م²</span>';
    if (inp.kg > 0) bh += '<span class="tg">' + fmt(inp.kg, 1) + ' كغم</span>';
    $('#agb').innerHTML = bh;
    box.classList.toggle('empty', !cur);
    $('#rph').textContent = r && r.miss ? 'ينقص: ' + r.miss.join('، ') : 'أدخل البيانات لتظهر النتيجة هنا.';
    if (!cur) return;
    var liq = r.form === 'liq', ul = liq ? 'مل' : 'قرص/كبسولة';
    $('#cupw').style.display = liq ? '' : 'none'; $('#pillw').style.display = liq ? 'none' : '';
    $('#rlab').textContent = liq ? 'مل' : (r.qty === 1 ? 'قرص' : 'أقراص'); tween('rml', r.qty, 2);
    $('#rsub').textContent = r.fq + ' مرات يومياً' + (drug ? ' · ' + tc(drug.g) : '');
    if (liq) {
      var mx = MAXES.filter(function (m) { return m >= r.qty; })[0] || 120, fr = Math.min(1, r.qty / mx);
      $('#liq').style.transform = 'translateY(' + ((1 - fr) * 128).toFixed(1) + 'px)';
      var t = ''; for (var i = 0; i <= 4; i++) { var y = 158 - 128 * i / 4; t += '<line x1="' + (i % 2 ? 100 : 96) + '" x2="106" y1="' + y + '" y2="' + y + '" stroke-width="1.3"/>' + (i % 2 === 0 ? '<text x="90" y="' + (y + 3) + '" text-anchor="end" stroke="none">' + fmt(mx * i / 4, 1) + '</text>' : ''); }
      $('#tk').innerHTML = t;
    } else $('#pillw').innerHTML = pillsSvg(r.qty);
    var st = [[fmt(r.act, 1), 'ملغ فعلياً / جرعة'], [fmt(r.dMg, 1), 'ملغ يومياً'], [fmt(r.dQty, 2), ul + ' يومياً']];
    st.push(liq ? [E.spoon(r.qty), 'ملعقة صغيرة (٥ مل)'] : [fmt(r.qty, 2), 'قرص لكل جرعة']);
    if (r.kg > 0) st.push([fmt(r.act / r.kg, 2), 'ملغ/كغم فعلياً (للجرعة)']);
    if (isFinite(r.bsa)) st.push([fmt(r.act / r.bsa, 1), 'ملغ/م² فعلياً (للجرعة)']);
    if (r.total != null) st.push([fmt(r.total, 1), 'المجموع لـ ' + fmt(r.days) + ' يوم (' + (liq ? 'مل' : 'قرص') + ')']);
    if (r.packs) st.push([r.packs, liq ? 'عبوات مطلوبة' : 'علب مطلوبة']);
    $('#stats').innerHTML = st.map(function (s) { return '<div class="st"><b>' + s[0] + '</b><span>' + s[1] + '</span></div>'; }).join('');
    $('#al').innerHTML = r.al.map(function (a) { return '<div class="' + a[0] + '">' + a[1] + '</div>'; }).join('');
  }
  function upd() { save(); render(); }
  function summary() {
    var r = cur; if (!r) return ''; var liq = r.form === 'liq';
    var L = [(drug ? tc(drug.g) + ' — ' : '') + 'الجرعة: ' + fmt(r.qty) + (liq ? ' مل' : ' قرص') + ' × ' + r.fq + ' يومياً',
      'الفعلي: ' + fmt(r.act, 1) + ' ملغ/جرعة · الإجمالي ' + fmt(r.dMg, 1) + ' ملغ يومياً'];
    var pt = []; if (r.grp) pt.push(GN[r.grp][0]); if (r.kg > 0) pt.push(fmt(r.kg, 1) + ' كغم'); if (isFinite(r.bsa)) pt.push(fmt(r.bsa, 2) + ' م²'); if (pt.length) L.push('المريض: ' + pt.join(' · '));
    L.push('الأساس: ' + RK[S.rule] + ' = ' + S.val + ' · التركيز: ' + (liq ? S.cmg + ' ملغ/' + S.cml + ' مل' : S.ust + ' ملغ/قرص'));
    if (r.total != null) L.push('المدة: ' + fmt(r.days) + ' يوم · المجموع ' + fmt(r.total, 1) + (liq ? ' مل' : ' قرص') + (r.packs ? ' (' + r.packs + (liq ? ' عبوة' : ' علبة') + ')' : ''));
    L.push('— جرعة | إعداد الصيدلاني ايمن سامي'); return L.join('\n');
  }
  $('#cp').onclick = function () { var t = summary(); if (!t) return; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('تم نسخ النتيجة ✓'); }, function () { toast('تعذّر النسخ'); }); };
  $('#sh').onclick = function () { var t = summary(); if (!t) return; if (navigator.share) navigator.share({ text: t }).catch(function () {}); else $('#cp').click(); };
  $('#go').onclick = function () {
    render(); var res = $('#res');
    if (!cur) { toast('أكمل البيانات المطلوبة أولاً'); res.scrollIntoView({ block: 'center' }); return; }
    res.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    H.unshift({ t: Date.now(), d: drug ? tc(drug.g) : '', s: summary() }); H = H.slice(0, 30); ls.set('jr.h', H); hist();
    setTimeout(function () { var r = res.getBoundingClientRect(); sparks(r.left + r.width / 2, r.top + 90, 30, 130); }, 450);
    if (navigator.vibrate) try { navigator.vibrate([12, 40, 12]); } catch (e) {}
  };

  /* ───────── اختيار الدواء في الحاسبة ───────── */
  function dselUi() {
    var el = $('#dsel'); el.classList.toggle('on', !!drug);
    if (drug) {
      el.innerHTML = '<div class="t"><b>' + esc(tc(drug.g)) + '</b><span>' + (drug.otc ? 'بدون وصفة · ' : 'بوصفة · ') + 'مصدر: ملصق FDA' + (drug.combo ? ' · دواء مركّب: تحقّق من تركيز كل مادة' : '') + '</span></div><button id="dch">تغيير</button><button class="x" id="drm" aria-label="إزالة">✕</button>';
      $('#dch').onclick = function () { go('drugs'); }; $('#drm').onclick = function () { drug = null; rng = null; srcTxt = ''; dselUi(); strUi(); ruleUi(); render(); };
    } else {
      el.innerHTML = '<div class="t"><b style="direction:rtl;text-transform:none">إدخال يدوي</b><span>اختر دواءً من قاعدة FDA ليملأ الجرعة والتركيز تلقائياً</span></div><button id="dch">اختر دواء</button>';
      $('#dch').onclick = function () { go('drugs'); };
    }
    var s = $('#ssrc'); s.style.display = srcTxt ? '' : 'none'; s.className = 'ssrc'; s.textContent = srcTxt;
  }
  function applyRule(r, rec) {
    S.rule = r.k; setVal('#val', 'val', String(r.lo)); rng = r.hi > r.lo ? [r.lo, r.hi] : null;
    var f = r.f || (r.iv ? Math.round(24 / r.iv[1]) : null); if (f) S.freq = Math.max(1, Math.min(6, f));
    setVal('#maxS', 'maxS', r.mx ? String(r.mx) : ''); setVal('#maxD', 'maxD', r.md ? String(r.md) : '');
    drug = { id: rec._id, g: rec.g, otc: rec.otc, combo: rec.combo, liq: rec.liq || [], sol: rec.sol || [] }; srcTxt = r.t || '';
    $('#rule')._m(); $('#freq')._m(); ruleUi(); dselUi(); strUi(); closeSheet(); go('calc'); upd();
    toast('طُبّقت القاعدة — راجع الوزن والتركيز' + (rng ? ' واختر الحد الأدنى/الأعلى' : ''), 3200);
  }

  /* ───────── التنقل بين الصفحات ───────── */
  var dock = $('#dock'), dbtn = $$('button', dock), di = $('b', dock), curView = 'calc';
  function dplace() { var a = $('button.on', dock); di.style.width = a.offsetWidth + 'px'; di.style.transform = 'translateX(' + a.offsetLeft + 'px)'; }
  function go(v) {
    if (v === curView) return; curView = v; wipe();
    dbtn.forEach(function (b) { b.classList.toggle('on', b.dataset.v === v); }); $$('.view').forEach(function (s) { s.classList.toggle('on', s.id === 'v-' + v); });
    dplace(); window.scrollTo({ top: 0, behavior: 'auto' }); if (v === 'drugs') openDrugs(); if (v === 'mine') { plist(); hist(); }
  }
  dbtn.forEach(function (b) { b.onclick = function () { go(b.dataset.v); }; }); setTimeout(dplace, 120); addEventListener('resize', dplace);

  /* ───────── قاعدة الأدوية ───────── */
  var DB = { idx: null, chunks: {}, p: null }, df = { q: '', f: 'all', lim: 60 };
  function loadIndex() { if (DB.idx) return Promise.resolve(DB.idx); if (DB.p) return DB.p;
    DB.p = fetch('data/index.json').then(function (r) { if (!r.ok) throw 0; return r.json(); }).catch(function () { return { v: 0, count: 0, drugs: [] }; }).then(function (d) { DB.idx = d; return d; }); return DB.p; }
  function loadDrug(id, c) { var p = DB.chunks[c] ? Promise.resolve(DB.chunks[c]) : fetch('data/chunks/' + c + '.json').then(function (r) { return r.json(); }).then(function (d) { return (DB.chunks[c] = d); });
    return p.then(function (d) { var x = d[id]; if (x) x._id = id; return x; }); }
  function search() {
    var q = df.q.trim().toLowerCase(), out = [];
    DB.idx.drugs.forEach(function (d) {
      if (df.f === 'otc' && !d.o) return; if (df.f === 'rx' && d.o) return; if (df.f === 'rules' && !d.n) return;
      var sc = 9;
      if (!q) sc = 5; else if (d.g.indexOf(q) === 0) sc = 0; else if (d.g.indexOf(q) > -1) sc = 1;
      else for (var i = 0; i < d.b.length; i++) { var b = d.b[i].toLowerCase(); if (b.indexOf(q) === 0) { sc = 2; break; } if (b.indexOf(q) > -1) sc = 3; }
      if (sc < 9) out.push([sc, d]);
    });
    out.sort(function (a, b) { return a[0] - b[0] || (a[1].g < b[1].g ? -1 : 1); }); return out.map(function (x) { return x[1]; });
  }
  function renderList() {
    var el = $('#dlist'), st = $('#dstat');
    if (!DB.idx) { st.textContent = 'جارٍ تحميل القاعدة…'; el.innerHTML = ''; return; }
    if (!DB.idx.count) {
      st.textContent = ''; el.innerHTML = '<section class="card"><div class="dbempty"><b style="color:var(--gold)">قاعدة الأدوية لم تُبنَ بعد.</b><br>شغّل سكربت FDA مرة واحدة على حاسوبك:<br><code>python tools/build_fda_db.py</code><br>ثم ارفع مجلد <code>data/</code> على GitHub. حتى ذلك الحين تعمل الحاسبة بالإدخال اليدوي كاملةً.</div></section>'; return;
    }
    var res = search(); st.textContent = fmt(res.length) + ' نتيجة · قاعدة FDA بتاريخ ' + DB.idx.built + ' (' + fmt(DB.idx.count) + ' دواء)';
    el.innerHTML = res.slice(0, df.lim).map(function (d, i) {
      var tg = (d.o ? '<span class="tg g">OTC</span>' : '<span class="tg">Rx</span>') + (d.f.indexOf('L') > -1 ? '<span class="tg b">سائل</span>' : '') + (d.f.indexOf('S') > -1 ? '<span class="tg o">أقراص</span>' : '') + (d.n ? '<span class="tg g">' + d.n + ' قواعد</span>' : '');
      return '<button class="drow" style="animation-delay:' + Math.min(i, 12) * 28 + 'ms" data-id="' + esc(d.id) + '" data-c="' + esc(d.c) + '"><div class="m"><b>' + esc(d.g) + '</b><small>' + esc(d.b.join(' · ')) + '</small></div><div class="tgs">' + tg + '</div><svg class="ic"><use href="#i-chev"/></svg></button>';
    }).join('') + (res.length > df.lim ? '<button class="ghost more" id="dmore">عرض المزيد (' + fmt(res.length - df.lim) + ')</button>' : '');
    $$('.drow', el).forEach(function (b) { b.onclick = function () { openSheet(b.dataset.id, b.dataset.c); }; });
    var m = $('#dmore'); if (m) m.onclick = function () { df.lim += 60; renderList(); };
  }
  function openDrugs() { renderList(); loadIndex().then(renderList); }
  chips('#dflt', [['all', 'الكل'], ['rx', 'وصفة'], ['otc', 'OTC'], ['rules', 'لها قواعد جرعات']], 'df_', null);
  (function () { var el = $('#dflt'); $$('.chip', el).forEach(function (c) { c.classList.toggle('on', c.dataset.v === df.f); c.onclick = function () { df.f = c.dataset.v; df.lim = 60; $$('.chip', el).forEach(function (x) { x.classList.toggle('on', x === c); }); renderList(); }; }); })();
  var dqt; $('#dq').addEventListener('input', function () { clearTimeout(dqt); var v = this.value; dqt = setTimeout(function () { df.q = v; df.lim = 60; renderList(); }, 140); });

  /* ───────── نافذة تفاصيل الدواء ───────── */
  var sheet = $('#sheet'), sc = $('#sc'), srec = null;
  function closeSheet() { sheet.classList.remove('in'); setTimeout(function () { sheet.classList.remove('on'); }, 450); }
  $('.bd', sheet).onclick = closeSheet;
  function ruleHtml(r, i) {
    var v = r.lo === r.hi ? fmt(r.lo, 3) : fmt(r.lo, 3) + ' – ' + fmt(r.hi, 3), u = { kg_dose: 'ملغ/كغم للجرعة', kg_day: 'ملغ/كغم يومياً', m2_dose: 'ملغ/م² للجرعة', m2_day: 'ملغ/م² يومياً', fixed: 'ملغ للجرعة' }[r.k];
    var fq = r.f ? '×' + r.f + ' يومياً' : r.iv ? 'كل ' + (r.iv[0] === r.iv[1] ? fmt(r.iv[0]) : fmt(r.iv[0]) + '–' + fmt(r.iv[1])) + ' ساعة' : 'التكرار غير محدد';
    var cf = { h: ['g', 'ثقة عالية'], m: ['y', 'ثقة متوسطة'], l: ['', 'محتملة'] }[r.c], pp = { peds: 'أطفال', adult: 'بالغون', any: 'عام' }[r.p] || 'عام';
    var cap = (r.mx ? ' · أقصى جرعة ' + fmt(r.mx) + ' ملغ' : '') + (r.md ? ' · أقصى يومي ' + fmt(r.md) + ' ملغ' : '');
    return '<div class="rc" style="animation-delay:' + i * 60 + 'ms"><div class="top"><span class="tg ' + cf[0] + '">' + cf[1] + '</span><span class="tg b">' + pp + '</span></div><div class="v">' + v + ' <small>' + u + '</small></div><div style="font-size:13px;color:var(--muted)">' + fq + cap + '</div><div class="q">“' + esc(r.t) + '”</div><button class="ap" data-r="' + i + '">طبّق في الحاسبة</button></div>';
  }
  function openSheet(id, c) {
    sc.innerHTML = '<div class="grab"></div><div class="dbempty">جارٍ التحميل…</div>'; sheet.classList.add('on'); requestAnimationFrame(function () { requestAnimationFrame(function () { sheet.classList.add('in'); }); });
    loadDrug(id, c).then(function (r) {
      if (!r) { sc.innerHTML = '<div class="grab"></div><div class="dbempty">تعذّر تحميل هذا الدواء.</div>'; return; } srec = r;
      var h = '<div class="grab"></div><h2>' + esc(r.g) + '</h2><div class="agebadge">' + (r.otc ? '<span class="tg g">OTC</span>' : '<span class="tg">Rx</span>') + (r.combo ? '<span class="tg y">دواء مركّب</span>' : '') + (r.rt || []).map(function (x) { return '<span class="tg b">' + esc(x) + '</span>'; }).join('') + '</div>';
      if (r.b && r.b.length) h += '<p class="hint" style="direction:ltr;text-align:left;text-transform:capitalize">' + esc(r.b.join(' · ')) + '</p>';
      if (r.boxed) h += '<div class="al"><div class="bad" style="direction:ltr;text-align:left;font-weight:500">⚠ Boxed warning: ' + esc(r.boxed) + '…</div></div>';
      if ((r.liq || []).length || (r.sol || []).length) h += '<h4>التراكيز / العيارات المستخرجة</h4><div class="chips">' + (r.liq || []).map(function (s) { return '<span class="tg o">' + fmt(s.mg, 3) + ' mg / ' + fmt(s.ml, 2) + ' mL</span>'; }).join('') + (r.sol || []).map(function (s) { return '<span class="tg o">' + fmt(s.mg, 3) + ' mg</span>'; }).join('') + '</div>';
      var rs = r.rules || [], good = rs.filter(function (x) { return x.c !== 'l'; }), low = rs.filter(function (x) { return x.c === 'l'; });
      h += '<h4>قواعد الجرعات المستخرجة آلياً</h4>' + (good.length ? good.map(function (x) { return ruleHtml(x, rs.indexOf(x)); }).join('') : '<div class="dbempty">لم تُستخرج قواعد موثوقة آلياً؛ راجع نص الملصق أدناه وأدخل الجرعة يدوياً.</div>');
      if (low.length) h += '<details><summary>قواعد محتملة (ثقة منخفضة) — ' + low.length + '</summary><div style="padding:0 12px 12px">' + low.map(function (x) { return ruleHtml(x, rs.indexOf(x)); }).join('') + '</div></details>';
      if (r.peds) h += '<details><summary>مقتطفات الأطفال من الملصق</summary><div class="tx">' + esc(r.peds) + '</div></details>';
      if (r.adult) h += '<details><summary>مقتطفات البالغين من الملصق</summary><div class="tx">' + esc(r.adult) + '</div></details>';
      if (r.pu) h += '<details><summary>Pediatric use (الملصق)</summary><div class="tx">' + esc(r.pu) + '</div></details>';
      h += '<details><summary>النص الكامل: Dosage and Administration</summary><div class="tx">' + esc(r.dose) + '</div></details>';
      var s = r.src || {}, ef = String(s.eff || ''); ef = ef.length === 8 ? ef.slice(0, 4) + '-' + ef.slice(4, 6) + '-' + ef.slice(6) : ef;
      h += '<div class="warnbox">القواعد أعلاه مستخرجة آلياً من نص الملصق، ولا تُطبَّق إلا بضغطتك. قارنها دائماً بالنص الأصلي وبالمرجع المعتمد، وراعِ الحالة السريرية ووظائف الكلى والكبد.</div>' +
        (s.set ? '<p class="hint" style="direction:ltr;text-align:left"><a style="color:var(--accent)" target="_blank" rel="noopener" href="https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=' + encodeURIComponent(s.set) + '">DailyMed ↗</a> · label date ' + esc(ef) + ' · ' + (s.n || 1) + ' label(s) merged</p>' : '');
      sc.innerHTML = h;
      $$('.ap', sc).forEach(function (b) { b.onclick = function () { applyRule(srec.rules[+b.dataset.r], srec); }; });
    }).catch(function () { sc.innerHTML = '<div class="grab"></div><div class="dbempty">تعذّر تحميل بيانات الدواء (تحقق من الاتصال أو من وجود ملفات data/chunks).</div>'; });
  }

  /* ───────── القوالب والسجل ───────── */
  var TK = ['rule', 'val', 'freq', 'form', 'cmg', 'cml', 'ust', 'step', 'ustep', 'maxS', 'maxD'];
  function plist() {
    var el = $('#pl'); el.innerHTML = P.length ? P.map(function (p, i) { return '<button class="chip" data-i="' + i + '">' + esc(p.n) + '<span class="x" data-x="' + i + '">×</span></button>'; }).join('') : '<span class="none">لا توجد قوالب بعد.</span>';
    $$('.chip', el).forEach(function (c) { c.onclick = function (e) {
      var x = e.target.dataset.x; if (x != null) { P.splice(+x, 1); ls.set('jr.p', P); plist(); return; }
      var p = P[+c.dataset.i]; TK.forEach(function (k) { if (p[k] != null) S[k] = p[k]; }); rng = null;
      drug = p.drug ? { id: p.drug.id, g: p.drug.g, otc: p.drug.otc, combo: p.drug.combo, liq: p.drug.liq || [], sol: p.drug.sol || [] } : null; srcTxt = '';
      ['val', 'cmg', 'cml', 'ust', 'maxS', 'maxD'].forEach(function (k) { $('#' + k).value = S[k]; });
      $('#form')._p(); formUi(); ruleUi(); dselUi(); $('#freq')._m(); $('#step')._m(); $('#ustep')._m(); $('#vol')._m(); upd(); go('calc'); toast('تم تحميل القالب'); }; });
  }
  $('#ps').onclick = function () {
    var n = $('#pn').value.trim(); if (!n) { toast('اكتب اسماً للقالب أولاً'); return; }
    var o = { n: n, drug: drug ? { id: drug.id, g: drug.g, otc: drug.otc, combo: drug.combo, liq: drug.liq, sol: drug.sol } : null }; TK.forEach(function (k) { o[k] = S[k]; });
    P.push(o); ls.set('jr.p', P); $('#pn').value = ''; plist(); toast('تم حفظ القالب ✓');
  };
  function hist() {
    var el = $('#hl'), c = $('#hclr'); c.textContent = H.length ? 'مسح الكل' : '';
    el.innerHTML = H.length ? H.map(function (h, i) { var d = new Date(h.t); return '<div class="hist"><div class="tx2"><b>' + d.toLocaleDateString('ar-IQ') + ' ' + d.toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' }) + '</b>\n' + esc(h.s) + '</div><button data-i="' + i + '">نسخ</button></div>'; }).join('') : '<span class="none">لا توجد حسابات بعد. اضغط «احسب الجرعة» لحفظ النتيجة هنا.</span>';
    $$('button', el).forEach(function (b) { b.onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(H[+b.dataset.i].s) : Promise.reject()).then(function () { toast('تم النسخ ✓'); }, function () { toast('تعذّر النسخ'); }); }; });
    c.onclick = function () { H = []; ls.set('jr.h', H); hist(); };
  }

  /* ───────── شرارات التوقيع والشعار + PWA ───────── */
  $('#logo').onclick = function () { var r = this.getBoundingClientRect(); sparks(r.left + r.width / 2, r.top + r.height / 2, 18, 110); };
  $('#credit').onclick = function () { var r = this.getBoundingClientRect(); sparks(r.left + r.width / 2, r.top + r.height / 2, 24, 120); if (navigator.vibrate) try { navigator.vibrate([10, 40, 10]); } catch (e) {} };
  addEventListener('offline', function () { toast('بدون إنترنت — التطبيق يعمل بدون اتصال', 3200); });
  addEventListener('online', function () { toast('عاد الاتصال ✓'); });
  if ('serviceWorker' in navigator) {
    var had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch(function () {});
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (had) toast('تم تحديث التطبيق — أعد فتحه لتفعيل النسخة الجديدة', 4500); had = true; });
  }

  /* ───────── تشغيل ───────── */
  ruleUi(); formUi(); dchips(); dselUi(); plist(); hist(); render();
  function start(fresh) {
    unlocked = true; loadIndex();
    if (fresh) setTimeout(function () { var l = $('#logo').getBoundingClientRect(); sparks(innerWidth / 2, innerHeight / 2, 40, Math.min(innerWidth, 520) * .7); }, 200);
  }
  if (window.TDKGate) TDKGate.run({ name: 'جرعة', onUnlock: start }); else start(false);
})();
