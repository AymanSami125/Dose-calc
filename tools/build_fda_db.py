#!/usr/bin/env python3
"""يبني مجلد data/ من ملفات openFDA الكاملة (ملصقات الأدوية + دليل NDC) للأدوية الفموية.

لا يستخرج أي قاعدة جرعة رقمية: الأدوية المجلوبة تعرض نص الملصق والعيارات فقط،
والصيدلاني يُدخل الجرعة بنفسه. العيارات تؤخذ للأدوية ذات المادة الواحدة فقط،
لأن عيار المركّب لا يصلح للحساب مباشرة.
"""
import argparse, base64, gzip, io, json, os, pathlib, re, shutil, subprocess, urllib.request, zipfile

INDEX_URL = os.environ.get('OPENFDA_INDEX', 'https://api.fda.gov/download.json')
TEXT_LIMIT = 1800
TYPES = ('HUMAN PRESCRIPTION DRUG', 'HUMAN OTC DRUG')


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'jorea-db-builder'})
    with urllib.request.urlopen(req, timeout=600) as r:
        return r.read()


def records(partitions):
    for n, part in enumerate(partitions, 1):
        print(f'  تحميل {n}/{len(partitions)}', flush=True)
        with zipfile.ZipFile(io.BytesIO(fetch(part['file']))) as z:
            for name in z.namelist():
                with z.open(name) as f:
                    yield from json.load(f)['results']


def key_of(names):
    return tuple(sorted({n.strip().lower() for n in names if n}))


def parse_strength(s):
    """'250 mg/5mL' -> (250, 5.0) سائل، '500 mg/1' -> (500, None) وحدة صلبة."""
    m = re.fullmatch(r'\s*([\d.]+)\s*(mg|g|ug)\s*/\s*([\d.]*)\s*(mL|1)?\s*', s or '')
    if not m:
        return None
    mg = float(m[1]) * {'mg': 1, 'g': 1000, 'ug': 0.001}[m[2]]
    mg = round(mg, 4)
    mg = int(mg) if mg == int(mg) else mg
    if m[4] == 'mL':
        ml = float(m[3] or 1)
        return mg, int(ml) if ml == int(ml) else ml
    if m[4] == '1' or m[3] == '1':
        return mg, None
    return None


def text(rec, field):
    t = ' '.join(rec.get(field) or []).strip()
    return t if len(t) <= TEXT_LIMIT else t[:TEXT_LIMIT].rsplit(' ', 1)[0] + ' … [النص مقطوع، راجع الملصق الكامل]'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='data')
    ap.add_argument('--limit', type=int, default=0, help='0 = كل الأدوية')
    ap.add_argument('--min', type=int, default=500, help='يفشل إن كانت النتيجة أقل من هذا')
    ap.add_argument('--html', default='', help='الملف الذي تُدمج فيه الأدوية')
    a = ap.parse_args()
    files = json.loads(fetch(INDEX_URL))['results']['drug']

    print('دليل NDC (العيارات)')
    ndc = {}
    for r in records(files['ndc']['partitions']):
        ing = r.get('active_ingredients') or []
        form = (r.get('dosage_form') or '').upper()
        if 'ORAL' not in (r.get('route') or []) or r.get('product_type') not in TYPES or not ing:
            continue
        e = ndc.setdefault(key_of(i.get('name') for i in ing), {'liq': set(), 'sol': set()})
        if len(ing) != 1 or 'EXTENDED RELEASE' in form:
            continue
        st = parse_strength(ing[0].get('strength'))
        if not st:
            continue
        if st[1] is not None:
            e['liq'].add(st)
        elif 'TABLET' in form or 'CAPSULE' in form:
            e['sol'].add(st[0])

    print('ملصقات الأدوية (النصوص)')
    best = {}
    for r in records(files['label']['partitions']):
        o = r.get('openfda') or {}
        kind = (o.get('product_type') or [''])[0]
        key = key_of(o.get('substance_name') or [])
        dose = text(r, 'dosage_and_administration')
        if not key or not dose or kind not in TYPES or 'ORAL' not in (o.get('route') or []) or key not in ndc:
            continue
        # الأفضلية: ملصق الشركة الأصلية (NDA) ثم بوصفة ثم فيه قسم الأطفال ثم الأحدث
        score = (any(x.startswith('NDA') for x in o.get('application_number') or []),
                 kind == TYPES[0], bool(r.get('pediatric_use')), r.get('effective_time', ''))
        e = best.setdefault(key, {'score': None, 'brands': set()})
        e['brands'].update(b.strip().title() for b in o.get('brand_name') or [])
        if e['score'] is None or score > e['score']:
            e.update(score=score, data={
                'g': (o.get('generic_name') or [' and '.join(key)])[0].lower(),
                'otc': kind == TYPES[1], 'combo': len(key) > 1, 'rt': ['oral'], 'rules': [],
                'pu': text(r, 'pediatric_use'), 'dose': dose, 'boxed': text(r, 'boxed_warning'),
                'src': {'set': r.get('set_id', ''), 'eff': r.get('effective_time', '')}})

    keys = sorted(best, key=lambda k: best[k]['data']['g'])
    if a.limit:
        keys = keys[:a.limit]
    if len(keys) < a.min:
        raise SystemExit(f'خرج {len(keys)} دواء فقط (أقل من {a.min}). لم يُكتب شيء، فربما تغيّر شكل بيانات openFDA.')

    index, chunks = [], {}
    for k in keys:
        d, s = best[k]['data'], ndc[k]
        generic = d['g']
        d['b'] = sorted((b for b in best[k]['brands'] if b.lower() != generic), key=len)[:8]
        d['liq'] = [{'mg': mg, 'ml': ml} for mg, ml in sorted(s['liq'])][:10]
        d['sol'] = [{'mg': mg} for mg in sorted(s['sol'])][:10]
        did = 'fda-' + re.sub(r'[^a-z0-9]+', '-', '-'.join(k)).strip('-')[:80]
        c = generic[0] if 'a' <= generic[0] <= 'z' else 'other'
        chunks.setdefault(c, {})[did] = d
        index.append({'id': did, 'g': generic, 'b': d['b'], 'o': int(d['otc']), 'n': 0, 'c': c,
                      'f': ('L' if d['liq'] else '') + ('S' if d['sol'] else '')})

    out = pathlib.Path(a.out)
    shutil.rmtree(out, ignore_errors=True)
    (out / 'chunks').mkdir(parents=True)
    dump = lambda p, o: p.write_text(json.dumps(o, ensure_ascii=False, separators=(',', ':'), sort_keys=True), encoding='utf-8')
    for c, v in chunks.items():
        dump(out / 'chunks' / f'{c}.json', v)
    built = max(best[k]['data']['src']['eff'] for k in keys)
    dump(out / 'index.json', {'v': 1, 'built': built, 'count': len(index), 'source': 'openFDA', 'drugs': index})
    print(f'تم: {len(index)} دواء في {out}/')
    embed(pathlib.Path(a.html or out.resolve().parent / 'index.html'),
          {'index': {'built': built, 'drugs': index}, 'chunks': chunks})


def embed(page, bundle):
    """يدمج كل الأدوية مضغوطة داخل index.html ليعمل بدون إنترنت وعند مشاركته."""
    raw = json.dumps(bundle, ensure_ascii=False, separators=(',', ':'), sort_keys=True).encode()
    packed = base64.b64encode(gzip.compress(raw, 9, mtime=0)).decode()
    html = page.read_text(encoding='utf-8')
    html, n = re.subn(r'(<script id="fdadata" type="text/plain">).*?(</script>)',
                      lambda m: m[1] + packed + m[2], html, count=1, flags=re.S)
    if not n:
        raise SystemExit('index.html قديم: لا يوجد فيه مكان لدمج الأدوية.')
    page.write_text(html, encoding='utf-8')
    print(f'دُمجت الأدوية في {page.name}: حجمه {page.stat().st_size / 1e6:.1f} ميغابايت')
    if os.environ.get('GITHUB_ACTIONS'):
        subprocess.run(['git', 'add', str(page)], check=True)


if __name__ == '__main__':
    main()
