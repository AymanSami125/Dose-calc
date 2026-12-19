/* gate.js — تفعيل الجهاز (يعمل بدون إنترنت).
   هذا هو نفس منطق تطبيق «تداخل» بالضبط: توقيع Ed25519 على النص  tdk1:<رقم الجهاز>  والمفتاح العام نفسه،
   ولذلك أداة الإصدار (activation-tool-PRIVATE.html) تُصدر مفاتيح تعمل للتطبيقين دون أي تعديل.
   مفاتيح التخزين المحلي (tdk_dev / tdk_act) هي نفسها أيضاً: إذا استُضيف التطبيقان تحت نفس النطاق
   (مثلاً username.github.io) فالتفعيل في أحدهما يفعّل الآخر تلقائياً على نفس الجهاز. */
(function () {
  'use strict';
  const TDKED = (() => {   // Ed25519 (RFC 8032) + SHA-512 بدون أي مكتبة خارجية، تعمل بدون إنترنت
  const P = (1n << 255n) - 19n, L = (1n << 252n) + 27742317777372353535851937790883648493n, M64 = (1n << 64n) - 1n;
  const mod = (a, m = P) => { const r = a % m; return r >= 0n ? r : r + m; };
  const pw = (b, e, m = P) => { let r = 1n; b = mod(b, m); while (e > 0n) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; };
  const inv = a => pw(a, P - 2n);
  const CD = mod(-121665n * inv(121666n)), SQM1 = pw(2n, (P - 1n) / 4n);
  const le = b => { let n = 0n; for (let i = b.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(b[i]); return n; };
  const unle = (n, len) => { const o = new Uint8Array(len); for (let i = 0; i < len; i++) { o[i] = Number(n & 0xffn); n >>= 8n; } return o; };
  const cat = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
  const isqrt = n => { if (n < 2n) return n; let x = 1n << BigInt((n.toString(2).length + 1) >> 1); for (;;) { const y = (x + n / x) >> 1n; if (y >= x) return x; x = y; } };
  const icbrt = n => { let lo = 0n, hi = 1n << BigInt(Math.ceil(n.toString(2).length / 3) + 1); while (lo < hi) { const mid = (lo + hi + 1n) >> 1n; if (mid * mid * mid <= n) lo = mid; else hi = mid - 1n; } return lo; };
  const primes = []; for (let n = 2; primes.length < 80; n++) if (primes.every(q => n % q)) primes.push(n);
  const IV = primes.slice(0, 8).map(p => isqrt(BigInt(p) << 128n) & M64);
  const K = primes.map(p => icbrt(BigInt(p) << 192n) & M64);
  const rotr = (x, n) => ((x >> n) | (x << (64n - n))) & M64;
  function sha512(m) {
    const l = m.length, nb = ((l + 17 + 127) >> 7) << 7;
    const p = new Uint8Array(nb); p.set(m); p[l] = 0x80;
    const bits = BigInt(l) * 8n;
    for (let i = 0; i < 16; i++) p[nb - 1 - i] = Number((bits >> BigInt(8 * i)) & 0xffn);
    const H = IV.slice(), w = new Array(80);
    for (let o = 0; o < nb; o += 128) {
      for (let i = 0; i < 16; i++) { let x = 0n; for (let j = 0; j < 8; j++) x = (x << 8n) | BigInt(p[o + i * 8 + j]); w[i] = x; }
      for (let i = 16; i < 80; i++) {
        const a = w[i - 15], b = w[i - 2];
        w[i] = (w[i - 16] + (rotr(a, 1n) ^ rotr(a, 8n) ^ (a >> 7n)) + w[i - 7] + (rotr(b, 19n) ^ rotr(b, 61n) ^ (b >> 6n))) & M64;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 80; i++) {
        const t1 = (h + (rotr(e, 14n) ^ rotr(e, 18n) ^ rotr(e, 41n)) + ((e & f) ^ (~e & M64 & g)) + K[i] + w[i]) & M64;
        const t2 = ((rotr(a, 28n) ^ rotr(a, 34n) ^ rotr(a, 39n)) + ((a & b) ^ (a & c) ^ (b & c))) & M64;
        h = g; g = f; f = e; e = (d + t1) & M64; d = c; c = b; b = a; a = (t1 + t2) & M64;
      }
      [a, b, c, d, e, f, g, h].forEach((x, i) => H[i] = (H[i] + x) & M64);
    }
    return cat(...H.map(x => unle(x, 8).reverse()));
  }
  const add = (p, q) => {
    const A = mod((p[1] - p[0]) * (q[1] - q[0])), B = mod((p[1] + p[0]) * (q[1] + q[0])),
      C = mod(2n * p[3] * q[3] * CD), D = mod(2n * p[2] * q[2]), E = B - A, F = D - C, G = D + C, H = B + A;
    return [mod(E * F), mod(G * H), mod(F * G), mod(E * H)];
  };
  const ID = [0n, 1n, 1n, 0n];
  const mul = (p, s) => { let r = ID, q = p; while (s > 0n) { if (s & 1n) r = add(r, q); q = add(q, q); s >>= 1n; } return r; };
  const recoverX = (y, sign) => {
    const y2 = y * y % P, x2 = mod((y2 - 1n) * inv(CD * y2 + 1n));
    if (x2 === 0n) return sign ? null : 0n;
    let x = pw(x2, (P + 3n) / 8n);
    if (mod(x * x - x2) !== 0n) x = mod(x * SQM1);
    if (mod(x * x - x2) !== 0n) return null;
    if ((x & 1n) !== BigInt(sign)) x = P - x;
    return x;
  };
  const By = mod(4n * inv(5n)), Bx = recoverX(By, 0), B = [Bx, By, 1n, mod(Bx * By)];
  const enc = p => { const zi = inv(p[2]), x = mod(p[0] * zi), y = mod(p[1] * zi); return unle(y | ((x & 1n) << 255n), 32); };
  const dec = b => {
    let y = le(b); const sign = Number(y >> 255n); y &= (1n << 255n) - 1n;
    if (y >= P) return null; const x = recoverX(y, sign); if (x === null) return null;
    return [x, y, 1n, mod(x * y)];
  };
  const eq = (p, q) => mod(p[0] * q[2] - q[0] * p[2]) === 0n && mod(p[1] * q[2] - q[1] * p[2]) === 0n;
  const expand = seed => { const h = sha512(seed); let a = le(h.slice(0, 32)); a = (a & ((1n << 254n) - 8n)) | (1n << 254n); return [a, h.slice(32)]; };
  const pub = seed => enc(mul(B, expand(seed)[0]));
  const sign = (seed, msg) => {
    const [a, pre] = expand(seed), A = enc(mul(B, a));
    const r = le(sha512(cat(pre, msg))) % L, R = enc(mul(B, r));
    const k = le(sha512(cat(R, A, msg))) % L;
    return cat(R, unle((r + k * a) % L, 32));
  };
  const verify = (pk, msg, sig) => {
    if (sig.length !== 64 || pk.length !== 32) return false;
    const R = dec(sig.slice(0, 32)), A = dec(pk), S = le(sig.slice(32));
    if (!R || !A || S >= L) return false;
    const k = le(sha512(cat(sig.slice(0, 32), pk, msg))) % L;
    return eq(mul(B, S), add(R, mul(A, k)));
  };
  const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  const unhex = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16));
  const b64u = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  return { sha512, pub, sign, verify, hex, unhex, b64u, unb64u };
})();

  const ACT = { pub: 'dcf914bc71dd09008d1560c6b33b6640243973b6a3ddd2397578e02b3871b065', revoked: [] };
  const ID_AL = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const idFmt = id => id.slice(0, 5) + '-' + id.slice(5);
  function newDevId() {
    const r = new Uint8Array(10);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(r); else for (let i = 0; i < 10; i++) r[i] = Math.floor(Math.random() * 256);
    return Array.from(r, x => ID_AL[x % ID_AL.length]).join('');
  }
  function devId() {
    let id = lsGet('tdk_dev');
    if (!id || !/^[A-Z2-9]{10}$/.test(id)) { id = newDevId(); lsSet('tdk_dev', id); }
    return id;
  }
  const actValid = (id, key) => {
    try { return TDKED.verify(TDKED.unhex(ACT.pub), new TextEncoder().encode('tdk1:' + id), TDKED.unb64u(String(key).replace(/\s+/g, ''))); }
    catch (e) { return false; }
  };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rnd = (a, b) => a + Math.random() * (b - a);

  function dress(g) {
    const box = g.querySelector('.gbox'); if (!box) return;
    if (!reduce) {
      const au = document.createElement('div'); au.className = 'aura'; au.setAttribute('aria-hidden', 'true'); au.innerHTML = '<i></i><i></i>';
      for (let i = 0; i < 20; i++) { const p = document.createElement('b'), s = rnd(3, 7);
        p.style.cssText = 'left:' + rnd(2, 98) + '%;width:' + s + 'px;height:' + s + 'px;--dx:' + rnd(-40, 40) + 'px;animation-duration:' + rnd(10, 22) + 's;animation-delay:-' + rnd(0, 18) + 's'; au.appendChild(p); }
      g.insertBefore(au, g.firstChild);
      const o = document.createElement('div'); o.className = 'orbit'; o.setAttribute('aria-hidden', 'true');
      [['#3FC7A5', '0deg', '9s'], ['#E8C468', '60deg', '13s'], ['#6BA8EC', '-60deg', '17s']].forEach(c => { const r = document.createElement('i'); r.style.cssText = '--c:' + c[0] + ';--ty:' + c[1] + ';--d:' + c[2]; o.appendChild(r); });
      box.insertBefore(o, box.firstChild);
    }
    const lk = document.createElement('div'); lk.className = 'glk'; lk.setAttribute('aria-hidden', 'true');
    lk.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2.5" fill="currentColor" stroke="none"/><path class="sh" d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
    box.appendChild(lk);
    Array.prototype.forEach.call(box.children, (c, i) => c.style.setProperty('--k', i));
    const sp = document.getElementById('splash');
    if (sp && !reduce) {
      g.classList.add('hold');
      new MutationObserver(() => { if (sp.classList.contains('out') || !sp.isConnected) g.classList.remove('hold'); }).observe(sp, { attributes: true });
      setTimeout(() => g.classList.remove('hold'), 4500);
    }
  }

  function showGate(id, opt) {
    const logo = document.querySelector('.logo img');
    const g = document.createElement('div'); g.id = 'gate';
    const revoked = ACT.revoked.includes(id), canSave = lsGet('tdk_dev') === id;
    g.innerHTML = `<div class="gbox">${logo ? `<div class="glogo"><img alt="" src="${logo.src}"></div>` : ''}
    <h2>${opt.name}</h2>
    ${revoked ? `<p>تم إيقاف تفعيل هذا الجهاز. تواصل مع المطوّر.</p>` : !canSave ? `<p>تعذّر حفظ بيانات التفعيل على هذا الجهاز، فعّل التخزين المحلي ثم أعد فتح التطبيق.</p>` : `
    <p>١. أرسل رقم جهازك هذا إلى المطوّر</p>
    <div class="gid" id="gid" dir="ltr">${idFmt(id)}</div>
    <div class="grow"><button class="g2" id="gcopy" type="button">نسخ الرقم</button><button class="g2" id="gshare" type="button" style="display:none">مشاركة</button></div>
    <p style="margin-top:18px">٢. الصق مفتاح التفعيل الذي يصلك منه</p>
    <textarea id="gkey" rows="3" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" dir="ltr" placeholder="مفتاح التفعيل"></textarea>
    <button id="gbtn" type="button">تفعيل</button><div id="gmsg" aria-live="polite"></div>
    <small>المفتاح يعمل على هذا الجهاز فقط ولا يصلح لجهاز آخر.</small>`}</div>`;
    document.body.appendChild(g); dress(g);
    if (revoked || !canSave) return;
    const txt = 'رقم جهازي لتطبيق ' + opt.name + ': ' + idFmt(id);
    const msg = g.querySelector('#gmsg'), key = g.querySelector('#gkey');
    g.querySelector('#gcopy').onclick = async e => {
      const b = e.currentTarget;
      try { await navigator.clipboard.writeText(idFmt(id)); }
      catch (er) { const r = document.createRange(); r.selectNodeContents(g.querySelector('#gid')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); try { document.execCommand('copy'); } catch (e2) {} }
      b.textContent = 'تم النسخ ✓'; setTimeout(() => b.textContent = 'نسخ الرقم', 1500);
    };
    if (navigator.share) { const sb = g.querySelector('#gshare'); sb.style.display = ''; sb.onclick = () => navigator.share({ text: txt }).catch(() => {}); }
    key.addEventListener('input', () => msg.textContent = '');
    g.querySelector('#gbtn').onclick = () => {
      const k = key.value.replace(/\s+/g, '');
      if (!k) { msg.textContent = 'الصق مفتاح التفعيل أولاً.'; return; }
      if (!actValid(id, k)) { msg.textContent = 'المفتاح غير صحيح أو لا يخص هذا الجهاز.'; return; }
      lsSet('tdk_act', k); g.remove(); opt.onUnlock(true);
    };
  }

  window.TDKGate = {
    run(opt) {
      const id = devId(), saved = lsGet('tdk_act');
      if (saved && !ACT.revoked.includes(id) && actValid(id, saved)) opt.onUnlock(false); else showGate(id, opt);
    },
    _ed: TDKED
  };
})();
