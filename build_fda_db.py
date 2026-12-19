#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build_fda_db.py — بناء قاعدة بيانات جرعات الأدوية لتطبيق «جرعة» من ملصقات FDA.

المصدر: ملفات openFDA الجماعية «Drug Label» (مأخوذة من ملصقات DailyMed / SPL).
مكتبات بايثون القياسية فقط (بدون pip).

الاستعمال:
  python build_fda_db.py                      # ينزّل كل الملفات ويبني ../data
  python build_fda_db.py --zip a.zip b.zip    # من ملفات نزّلتها يدوياً من open.fda.gov/data/downloads
  python build_fda_db.py --limit 3000         # تجربة سريعة على أول 3000 ملصق
  python build_fda_db.py --no-otc             # أدوية الوصفة فقط  (أو --no-rx للـ OTC فقط)

الناتج:
  ../data/index.json        فهرس خفيف للبحث
  ../data/chunks/<حرف>.json تفاصيل الأدوية مقسّمة بالحرف الأول
  fda_report.txt            تقرير جودة الاستخراج (أرسله لتحسين المستخرِج)

ملاحظة مهمة: القواعد المستخرجة (mg/kg، التكرار، الحدود القصوى) تُستخرج آلياً من نص الملصق
وتُعرض في التطبيق بدرجة ثقة، ولا تُطبَّق دون ضغطة من الصيدلاني. نص الملصق الأصلي يُحفظ دائماً.
"""
import argparse, collections, datetime, html, io, json, os, re, sys, time, urllib.request, zipfile

MANIFEST = 'https://api.fda.gov/download.json'
UA = {'User-Agent': 'jorea-db-builder/1.0'}
TEXT_CAP = 14000


def log(*a):
    print(*a, file=sys.stderr, flush=True)


# ───────────── التنزيل ─────────────
def download(url, dest, retries=4):
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        log('  (موجود مسبقاً)', os.path.basename(dest)); return dest
    os.makedirs(os.path.dirname(dest) or '.', exist_ok=True)
    tmp = dest + '.part'
    for n in range(1, retries + 1):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r, open(tmp, 'wb') as f:
                total = int(r.headers.get('Content-Length') or 0); got = 0
                while True:
                    b = r.read(1 << 20)
                    if not b: break
                    f.write(b); got += len(b)
                    if total: print('\r  %s %3d%%' % (os.path.basename(dest), got * 100 // total), end='', file=sys.stderr, flush=True)
            print('', file=sys.stderr); os.replace(tmp, dest); return dest
        except Exception as e:
            log('  فشل التنزيل (%d/%d): %s' % (n, retries, e)); time.sleep(3 * n)
    raise SystemExit('تعذّر تنزيل ' + url)


def manifest_parts():
    with urllib.request.urlopen(urllib.request.Request(MANIFEST, headers=UA), timeout=60) as r:
        d = json.load(r)
    return [p['file'] for p in d['results']['drug']['label']['partitions']]


# ───────────── قراءة JSON كبير تدفقياً ─────────────
def iter_results(fp):
    dec = json.JSONDecoder(); buf = ''

    def more():
        nonlocal buf
        s = fp.read(1 << 20)
        if not s: return False
        buf += s; return True
    while True:
        i = buf.find('"results"')
        j = buf.find('[', i) if i >= 0 else -1
        if j >= 0: buf = buf[j + 1:]; break
        if not more(): return
    while True:
        buf = buf.lstrip(' \r\n\t,')
        while not buf:
            if not more(): return
            buf = buf.lstrip(' \r\n\t,')
        if buf[0] == ']': return
        while True:
            try:
                obj, end = dec.raw_decode(buf); break
            except json.JSONDecodeError:
                if not more(): return
        yield obj; buf = buf[end:]


def iter_zip(path):
    with zipfile.ZipFile(path) as z:
        for name in z.namelist():
            if name.endswith('.json'):
                with z.open(name) as raw:
                    yield from iter_results(io.TextIOWrapper(raw, encoding='utf-8'))


# ───────────── أدوات النص ─────────────
def clean(t):
    t = html.unescape(str(t)); t = re.sub(r'<[^>]+>', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()


def joined(rec, *keys):
    out = []
    for k in keys:
        v = rec.get(k)
        if isinstance(v, list): out += [clean(x) for x in v]
        elif v: out.append(clean(v))
    return ' '.join(x for x in out if x)


UNIT = {'mg': 1.0, 'mcg': 0.001, 'µg': 0.001, 'ug': 0.001, 'g': 1000.0}
NUM = r'(\d+(?:,\d{3})*(?:\.\d+)?)'


def num(x): return float(x.replace(',', ''))
def mgv(x, u): return round(num(x) * UNIT[u.lower()], 4)


# ───────────── التراكيز ─────────────
RE_LIQ1 = re.compile(NUM + r'\s*(mg|mcg|µg|g)\s*(?:/|per|in each|in every|in)\s*(?:' + NUM + r'\s*)?mL\b', re.I)
RE_LIQ2 = re.compile(r'(?:each|per)\s*' + NUM + r'\s*mL\s*(?:\([^)]{0,40}\)\s*)?(?:of [^.\d]{0,40}?)?(?:contains|contain|provides|supplies)[^.\d]{0,60}?' + NUM + r'\s*(mg|mcg|g)\b', re.I)
RE_LIQ3 = re.compile(r'\(in each\s+' + NUM + r'\s*mL\)\s*[A-Za-z][^\d]{0,70}?' + NUM + r'\s*(mg|mcg|g)\b', re.I)
RE_SOL = re.compile(NUM + r'\s*(mg|mcg|g)\s*(?:film[- ]coated |extended[- ]release |delayed[- ]release |chewable |orally disintegrating |scored )*(?:tablets?|capsules?|caplets?|softgels?)\b', re.I)


def strengths(text):
    liq = {}
    def put(mg, ml):
        if mg > 0 and 0 < ml <= 100:
            r = round(mg / ml, 4)
            if r not in liq or ml == 5: liq[r] = (round(mg, 4), ml)
    for m in RE_LIQ1.finditer(text):
        put(mgv(m.group(1), m.group(2)), num(m.group(3)) if m.group(3) else 1.0)
    for m in RE_LIQ2.finditer(text):
        put(mgv(m.group(2), m.group(3)), num(m.group(1)))
    for m in RE_LIQ3.finditer(text):
        put(mgv(m.group(2), m.group(3)), num(m.group(1)))
    sol = sorted({mgv(m.group(1), m.group(2)) for m in RE_SOL.finditer(text) if mgv(m.group(1), m.group(2)) > 0})
    return ([{'mg': a, 'ml': b} for a, b in sorted(liq.values())][:10], [{'mg': s} for s in sol][:12])


# ───────────── القواعد (mg/kg ، mg/m² ، حدود قصوى ، تكرار) ─────────────
SENT = re.compile(r'(?<=[.;])\s+(?=[A-Z•\d])')
RANGE = r'(?:\s*(?:to|-|–|—)\s*' + NUM + r')?'
RE_KG = re.compile(NUM + RANGE + r'\s*(mg|mcg|µg|g)\s*(?:/|per)\s*kg(?:\s*(?:/|per)\s*(day|dose|hr|hour|24\s*hours?))?', re.I)
RE_M2 = re.compile(NUM + RANGE + r'\s*(mg|mcg|µg|g)\s*(?:/|per)\s*m\s*(?:2|²|\^2)(?:\s*(?:/|per)\s*(day|dose))?', re.I)
RE_FIX = re.compile(NUM + RANGE + r'\s*(mg|mcg|µg|g)\b(?!\s*(?:/|per)\s*(?:kg|m|mL|dL|L|day|hr))', re.I)
RE_IV = re.compile(r'every\s*' + NUM + RANGE + r'\s*hours?', re.I)
RE_DIV = re.compile(r'(?:in|into)\s*(\d+|two|three|four|five|six)\s*(?:equally\s*)?(?:divided\s*)?doses', re.I)
RE_FREQ = re.compile(r'\b(once|twice)\s+(?:a\s+day|daily|per\s+day)|\b(\d+|two|three|four|five|six)\s+times\s+(?:a\s+day|daily|per\s+day)|\b(QD|BID|TID|QID)\b', re.I)
RE_MAX = re.compile(r'(?:maximum|max\.?|not\s+to\s+exceed|do\s+not\s+exceed|no\s+more\s+than)[^.]{0,80}?' + NUM + r'\s*(mg|g|mcg)\b', re.I)
WORD = {'once': 1, 'twice': 2, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'qd': 1, 'bid': 2, 'tid': 3, 'qid': 4}
RE_PEDS = re.compile(r'pediatric|paediatric|child|infant|neonat|years? of age|months? of age|weighing', re.I)


def freq_of(s):
    m = RE_IV.search(s)
    if m:
        a = num(m.group(1)); b = num(m.group(2)) if m.group(2) else a
        return None, [a, b]
    m = RE_DIV.search(s)
    if m:
        w = m.group(1).lower(); return (WORD.get(w) or int(w)), None
    m = RE_FREQ.search(s)
    if m:
        w = (m.group(1) or m.group(2) or m.group(3)).lower(); return (WORD.get(w) or int(w)), None
    return None, None


def max_of(s):
    mx = md = None
    for m in RE_MAX.finditer(s):
        mg = mgv(m.group(1), m.group(2))
        ctx = s[m.start():m.end() + 40].lower()
        if re.search(r'single|per dose|each dose|/dose', ctx): mx = max(mx or 0, mg)
        elif re.search(r'per day|daily|/day|24 hours|a day|total', ctx): md = max(md or 0, mg)
        else: mx = max(mx or 0, mg)
    return mx, md


def extract_rules(text):
    rules, seen = [], set()
    sents = [s.strip() for s in SENT.split(text) if s.strip()]

    def add(k, lo, hi, f, iv, mx, md, p, c, t):
        key = (k, lo, hi, f, tuple(iv) if iv else None, p)
        if key in seen: return
        seen.add(key)
        r = {'k': k, 'lo': lo, 'hi': hi, 'f': f, 'iv': iv, 'mx': mx, 'md': md, 'p': p, 'c': c, 't': t[:320]}
        rules.append({a: b for a, b in r.items() if b is not None})

    for i, s in enumerate(sents):
        win = s
        for nx in sents[i + 1:i + 3]:   # سياق الحدود/التكرار: الجملتان التاليتان ما لم تبدأ قاعدة أخرى أو فئة عمرية أخرى
            if RE_KG.search(nx) or RE_M2.search(nx) or (RE_PEDS.search(s) and re.search(r'adult', nx, re.I)): break
            win += ' ' + nx
        mx, md = max_of(win)
        f, iv = freq_of(s)
        if f is None and iv is None: f, iv = freq_of(win)
        found = False
        for rx, base in ((RE_KG, 'kg'), (RE_M2, 'm2')):
            for m in rx.finditer(s):
                lo = mgv(m.group(1), m.group(3)); hi = mgv(m.group(2), m.group(3)) if m.group(2) else lo
                per = (m.group(4) or '').lower()
                if per.startswith(('hr', 'hour')): continue
                day = per.startswith(('day', '24')) or (not per and re.search(r'divided|per day|daily|/day|a day', s, re.I) and not re.search(r'per dose|/dose|each dose', s, re.I))
                add(base + ('_day' if day else '_dose'), lo, hi, f, iv, mx, md, 'peds' if RE_PEDS.search(s) else 'any', 'h' if (f or iv) else 'm', s)
                found = True
        if not found and (f or iv) and not re.search(r'\bkg\b|m2|m²', s, re.I) and re.search(r'tablet|capsule|orally|by mouth|oral|take|adults?', s, re.I):
            m = RE_FIX.search(s)
            if m:
                lo = mgv(m.group(1), m.group(3)); hi = mgv(m.group(2), m.group(3)) if m.group(2) else lo
                add('fixed', lo, hi, f, iv, mx, md, 'peds' if RE_PEDS.search(s) else 'adult', 'l', s)
    order = {'h': 0, 'm': 1, 'l': 2}
    rules.sort(key=lambda r: order[r['c']])
    return rules[:14]


def pop_text(text, pat, cap=2500):
    out = [s for s in SENT.split(text) if re.search(pat, s, re.I)]
    return ' '.join(out)[:cap]


# ───────────── معالجة ملصق واحد ─────────────
def process(rec, a):
    of = rec.get('openfda') or {}
    gen = [clean(x) for x in (of.get('generic_name') or of.get('substance_name') or []) if x]
    ptype = ' '.join(of.get('product_type') or []).upper()
    if not gen or 'HUMAN' not in ptype: return None
    otc = 'OTC' in ptype
    if (otc and a.no_otc) or (not otc and a.no_rx): return None
    dose = joined(rec, 'dosage_and_administration', 'dosage_and_administration_table')
    if not dose: return None
    g = gen[0].lower()
    blob = joined(rec, 'active_ingredient', 'description', 'dosage_forms_and_strengths', 'how_supplied')[:60000]
    liq, sol = strengths(blob + ' ' + dose[:6000])
    setid = rec.get('set_id') or ((of.get('spl_set_id') or [''])[0])
    return {
        'id': (re.sub(r'[^a-z0-9]+', '-', g).strip('-')[:60] or 'x') + ('-otc' if otc else ''),
        'g': g, 'otc': otc, 'eff': str(rec.get('effective_time') or ''), 'set': setid,
        'brands': sorted({clean(b).title() for b in (of.get('brand_name') or []) if b})[:6],
        'ingr': sorted({clean(x).lower() for x in (of.get('substance_name') or [])})[:6],
        'routes': sorted({x.lower() for x in (of.get('route') or [])}),
        'liq': liq, 'sol': sol, 'dose': dose, 'rules': extract_rules(dose),
        'boxed': joined(rec, 'boxed_warning')[:700], 'pu': joined(rec, 'pediatric_use')[:1500],
    }


def merge(cands):
    cands.sort(key=lambda c: (c['eff'], len(c['dose'])), reverse=True)
    p = cands[0]
    brands = sorted({b for c in cands for b in c['brands']})[:8]
    liq = {}
    for c in cands:
        for s in c['liq']: liq.setdefault(round(s['mg'] / s['ml'], 4), s)
    sol = sorted({s['mg'] for c in cands for s in c['sol']})
    rules = next((c['rules'] for c in cands if c['rules']), [])
    full = {
        'g': p['g'], 'b': brands, 'otc': p['otc'], 'ingr': p['ingr'], 'rt': sorted({r for c in cands for r in c['routes']}),
        'combo': len(p['ingr']) > 1 or ' and ' in p['g'],
        'liq': sorted(liq.values(), key=lambda s: s['mg'] / s['ml'])[:10], 'sol': [{'mg': x} for x in sol[:12]],
        'rules': rules, 'peds': pop_text(p['dose'], RE_PEDS.pattern), 'adult': pop_text(p['dose'], r'adult'),
        'dose': p['dose'][:TEXT_CAP], 'pu': p['pu'], 'boxed': p['boxed'], 'src': {'set': p['set'], 'eff': p['eff'], 'n': len(cands)},
    }
    return full


# ───────────── الإخراج ─────────────
def write_out(groups, out):
    cdir = os.path.join(out, 'chunks'); os.makedirs(cdir, exist_ok=True)
    for f in os.listdir(cdir):
        if f.endswith('.json'): os.remove(os.path.join(cdir, f))
    chunks, index = collections.defaultdict(dict), []
    for id_ in sorted(groups):
        r = groups[id_]; c = id_[0] if id_[0].isalpha() else '0'
        chunks[c][id_] = r
        good = [x for x in r['rules'] if x['c'] in ('h', 'm')]
        index.append({'id': id_, 'g': r['g'], 'b': r['b'][:4], 'f': ('L' if r['liq'] else '') + ('S' if r['sol'] else ''),
                      'o': 1 if r['otc'] else 0, 'n': len(good), 'c': c})
    for c, d in chunks.items():
        with open(os.path.join(cdir, c + '.json'), 'w', encoding='utf-8') as f: json.dump(d, f, ensure_ascii=False, separators=(',', ':'))
    meta = {'v': 1, 'built': datetime.date.today().isoformat(), 'count': len(index), 'source': 'openFDA drug label (DailyMed SPL)', 'drugs': index}
    with open(os.path.join(out, 'index.json'), 'w', encoding='utf-8') as f: json.dump(meta, f, ensure_ascii=False, separators=(',', ':'))
    return index


def report(groups, total_labels, path):
    n = len(groups); wr = sum(1 for r in groups.values() if any(x['c'] in ('h', 'm') for x in r['rules']))
    ws = sum(1 for r in groups.values() if r['liq'] or r['sol']); wp = sum(1 for r in groups.values() if r['peds'])
    lines = ['تقرير جودة استخراج قاعدة «جرعة»  ' + datetime.datetime.now().isoformat(timespec='minutes'),
             'ملصقات مقروءة: %d | أدوية بعد الدمج: %d' % (total_labels, n),
             'لها قواعد جرعات (ثقة عالية/متوسطة): %d (%.0f%%)' % (wr, 100 * wr / max(n, 1)),
             'لها تراكيز/عيارات مستخرجة: %d (%.0f%%)' % (ws, 100 * ws / max(n, 1)),
             'لها نص جرعات أطفال: %d (%.0f%%)' % (wp, 100 * wp / max(n, 1)), '',
             'عيّنة أدوية بلا قواعد مستخرجة (للتحسين):']
    lines += ['  - ' + k for k in sorted(k for k, r in groups.items() if not any(x['c'] in ('h', 'm') for x in r['rules']))[:60]]
    with open(path, 'w', encoding='utf-8') as f: f.write('\n'.join(lines))
    print('\n'.join(lines[:5]))


def main():
    ap = argparse.ArgumentParser(description='بناء قاعدة جرعات FDA لتطبيق جرعة')
    ap.add_argument('--zip', nargs='*', help='ملفات zip محلية بدل التنزيل')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data'))
    ap.add_argument('--cache', default='.fda_cache'); ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--parts', nargs='*', type=int, help='أرقام أجزاء محددة للتنزيل (1..N)')
    ap.add_argument('--no-otc', action='store_true'); ap.add_argument('--no-rx', action='store_true')
    a = ap.parse_args()
    files = a.zip
    if not files:
        urls = manifest_parts()
        if a.parts: urls = [u for i, u in enumerate(urls, 1) if i in a.parts]
        log('عدد الأجزاء:', len(urls))
        files = [download(u, os.path.join(a.cache, os.path.basename(u))) for u in urls]
    cands, total = collections.defaultdict(list), 0
    for fp in files:
        log('قراءة', os.path.basename(fp))
        for rec in iter_zip(fp):
            total += 1
            r = process(rec, a)
            if r: cands[r['id']].append(r)
            if total % 5000 == 0: log('  ... %d ملصق، %d دواء' % (total, len(cands)))
            if a.limit and total >= a.limit: break
        if a.limit and total >= a.limit: break
    groups = {k: merge(v) for k, v in cands.items()}
    idx = write_out(groups, a.out)
    report(groups, total, 'fda_report.txt')
    log('تم. الأدوية: %d  →  %s' % (len(idx), os.path.abspath(a.out)))


if __name__ == '__main__':
    main()
