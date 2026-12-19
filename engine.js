/* engine.js — محرك حساب الجرعات (دوال نقية، قابلة للاختبار بدون واجهة).
   يدعم: ملغ/كغم (للجرعة أو يومياً)، ملغ/م² (مساحة السطح Mosteller)، الجرعة الثابتة،
   الحدود القصوى، التكرار، التركيز السائل (ملغ/مل) أو الأقراص، التقريب لأصغر تدريج قياس،
   فروقات التقريب، العمر والفئة العمرية، مجموع الكورس وعدد العبوات. */
(function (root) {
  'use strict';
  var E = {};
  E.num = function (v) {
    v = String(v == null ? '' : v).replace(/[٠-٩]/g, function (d) { return d.charCodeAt(0) - 1632; }).replace(/[٫,،]/g, '.');
    var n = parseFloat(v); return isFinite(n) ? n : NaN;
  };
  E.fmt = function (n, d) { return (+n).toLocaleString('en', { maximumFractionDigits: d == null ? 2 : d }); };
  E.ageMonths = function (v, u) { v = +v; if (!isFinite(v)) return NaN; return u === 'y' ? v * 12 : u === 'm' ? v : v / 30.4375; };
  E.ageGroup = function (m) { return m < 1 ? 'neo' : m < 12 ? 'inf' : m < 144 ? 'child' : m < 216 ? 'teen' : m < 780 ? 'adult' : 'old'; };
  E.bsa = function (cm, kg) { return Math.sqrt(cm * kg / 3600); };           // Mosteller
  E.spoon = function (ml) {
    var q = Math.round(ml / 5 * 4) / 4, w = Math.floor(q), f = q - w, fs = { 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' }[f];
    return q === 0 ? '0' : (w ? w : '') + (w && fs ? ' و' : '') + fs;
  };
  var r3 = function (x) { return +x.toFixed(3); };

  E.compute = function (p) {
    var al = [], miss = [], isW = p.rule === 'kg_dose' || p.rule === 'kg_day', isB = p.rule === 'm2_dose' || p.rule === 'm2_day';
    var kg = p.kg, bsa = (isB && kg > 0 && p.cm > 0) ? E.bsa(p.cm, kg) : NaN;
    if (!(p.val > 0)) miss.push(p.rule === 'fixed' ? 'الجرعة (ملغ)' : 'قيمة الجرعة');
    if ((isW || isB) && !(kg > 0)) miss.push('الوزن');
    if (isB && !(p.cm > 0)) miss.push('الطول');
    if (p.form === 'liq' ? !(p.cmg > 0 && p.cml > 0) : !(p.ust > 0)) miss.push('التركيز');
    if (miss.length) return { miss: miss };

    var fq = p.freq, dose;
    if (p.rule === 'kg_dose') dose = kg * p.val; else if (p.rule === 'kg_day') dose = kg * p.val / fq;
    else if (p.rule === 'm2_dose') dose = bsa * p.val; else if (p.rule === 'm2_day') dose = bsa * p.val / fq; else dose = p.val;
    var target = dose;

    if (p.maxS > 0 && dose > p.maxS) { dose = p.maxS; al.push(['warn', 'قُيّدت الجرعة الواحدة بالحد الأقصى (' + E.fmt(p.maxS) + ' ملغ)']); }
    if (p.maxD > 0 && dose * fq > p.maxD) { dose = p.maxD / fq; al.push(['warn', 'قُيّد الإجمالي اليومي بالحد الأقصى (' + E.fmt(p.maxD) + ' ملغ)']); }

    var qty, act, c, unitStrength;
    if (p.form === 'liq') {
      c = p.cmg / p.cml; var ml = dose / c; qty = r3(Math.round(ml / p.step) * p.step);
      if (ml > 0 && qty <= 0) { qty = p.step; al.push(['bad', 'الجرعة أصغر من أصغر تدريج؛ اختر دقة أعلى أو تركيزاً أخفّ']); }
      act = qty * c;
    } else {
      unitStrength = p.ust; var u = dose / unitStrength; qty = r3(Math.round(u / p.ustep) * p.ustep);
      if (u > 0 && qty <= 0) { qty = p.ustep; al.push(['bad', 'الجرعة أصغر من أصغر جزء من القرص؛ اختر عياراً أقل']); }
      act = qty * unitStrength;
      if (qty % 1 !== 0) al.push(['inf', 'جرعة بجزء من قرص: تأكد أن القرص قابل للتقسيم (مخدّد) وليس ممتدّ المفعول']);
    }
    var dev = dose > 0 ? (act - dose) / dose * 100 : 0;
    if (Math.abs(dev) >= 10) al.push(['bad', 'فرق التقريب كبير (' + (dev > 0 ? '+' : '') + E.fmt(dev, 1) + '٪)، قلّل التدريج أو غيّر التركيز']);
    else if (Math.abs(dev) >= 5) al.push(['warn', 'فرق التقريب ' + (dev > 0 ? '+' : '') + E.fmt(dev, 1) + '٪ عن الجرعة المحسوبة']);
    if (p.maxD > 0 && act * fq > p.maxD * 1.0001) al.push(['bad', 'التقريب رفع الإجمالي اليومي فوق الحد الأقصى']);
    if (p.maxS > 0 && act > p.maxS * 1.0001) al.push(['bad', 'التقريب رفع الجرعة فوق الحد الأقصى للجرعة الواحدة']);

    // العمر والوزن
    var grp = isFinite(p.ageM) && p.ageM >= 0 ? E.ageGroup(p.ageM) : null;
    if (grp === 'neo') al.push(['warn', 'حديث الولادة: الجرعات تتبع العمر الحملي والبعدي، راجع مرجعاً مختصاً بحديثي الولادة']);
    if (grp === 'old') al.push(['inf', 'كبار السن: راجع وظائف الكلى والكبد وتفاعلات الأدوية قبل الصرف']);
    if (kg > 150) al.push(['warn', 'الوزن مرتفع (' + E.fmt(kg, 1) + ' كغم)، تأكد من الإدخال أو الوحدة']);
    if (kg > 0 && kg < 2) al.push(['warn', 'الوزن منخفض جداً، تأكد من الإدخال أو الوحدة']);
    if (grp && kg > 0 && p.ageM < 12 && kg > 20) al.push(['warn', 'الوزن لا يتناسب مع عمر رضيع، تأكد من الإدخال']);
    if (grp && kg > 0 && p.ageM >= 216 && kg < 30) al.push(['warn', 'الوزن منخفض بالنسبة لعمر بالغ، تأكد من الإدخال']);
    if (isW && grp && (grp === 'adult' || grp === 'old') && !(p.maxS > 0 || p.maxD > 0)) al.push(['inf', 'للبالغين: الجرعات بالوزن قد تتجاوز جرعة البالغين القصوى؛ حدّد حداً أقصى للأمان']);
    if (!al.length) al.push(['ok', 'لا توجد تنبيهات. الجرعة ضمن الحدود المُدخلة.']);

    var r = { form: p.form, kg: kg, bsa: bsa, target: target, dose: dose, qty: qty, act: act, dev: dev, fq: fq, dMg: act * fq, dQty: qty * fq, grp: grp, al: al };
    if (p.days > 0) { r.days = p.days; r.total = r3(qty * fq * p.days); if (p.pack > 0) r.packs = Math.ceil(r.total / p.pack - 1e-9); }
    return r;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = E; else root.JEngine = E;
})(typeof window !== 'undefined' ? window : this);
