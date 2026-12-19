/* fx.js — المؤثرات البصرية (3D، جسيمات، مقدّمة سينمائية). مستقل عن منطق التطبيق. */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); }, $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, dark = !matchMedia('(prefers-color-scheme: light)').matches;
  var rnd = function (a, b) { return a + Math.random() * (b - a); }, clamp = function (v) { return Math.max(-1, Math.min(1, v)); };
  /* ===== مؤثرات: ريبل، ميلان، بارالاكس، تقدّم، كشف عند التمرير ===== */
  document.addEventListener('pointerdown', function (e) {
    var b = e.target.closest && e.target.closest('.cta,.ghost,.chip,.step,.seg button'); if (!b) return;
    if (navigator.vibrate && e.pointerType === 'touch') try { navigator.vibrate(6); } catch (x) {}
    if (reduce) return; var r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2, s = document.createElement('span'); s.className = 'rp';
    s.style.cssText = 'width:' + d + 'px;height:' + d + 'px;left:' + (e.clientX - r.left - d / 2) + 'px;top:' + (e.clientY - r.top - d / 2) + 'px'; b.appendChild(s); setTimeout(function () { s.remove(); }, 650);
  }, { passive: true });
  var root = document.documentElement, hdr = $('header'), sp = $('#sp'), tk = false, pr = 0;
  function setN(x, y) { if (pr) return; pr = requestAnimationFrame(function () { pr = 0; root.style.setProperty('--nx', x.toFixed(3)); root.style.setProperty('--ny', y.toFixed(3)); }); }
  if (!reduce) {
    var cg = document.createElement('div'); cg.className = 'cglow'; cg.setAttribute('aria-hidden', 'true'); document.body.insertBefore(cg, document.body.firstChild);
    addEventListener('pointermove', function (e) { setN(clamp((e.clientX / innerWidth - .5) * 2), clamp((e.clientY / innerHeight - .5) * 2)); cg.style.setProperty('--gx', e.clientX + 'px'); cg.style.setProperty('--gy', e.clientY + 'px');
      var c = e.target.closest && e.target.closest('.card'), b = e.target.closest && e.target.closest('.cta'), o = c || b; if (!o || e.pointerType === 'touch') return; var r = o.getBoundingClientRect();
      o.style.setProperty('--mx', (e.clientX - r.left) + 'px'); o.style.setProperty('--my', (e.clientY - r.top) + 'px');
      o.style.setProperty('--ry', ((e.clientX - r.left) / r.width - .5) * (b ? 8 : 5) + 'deg'); o.style.setProperty('--rx', (.5 - (e.clientY - r.top) / r.height) * (b ? 10 : 5) + 'deg'); }, { passive: true });
    addEventListener('deviceorientation', function (e) { if (e.gamma != null) setN(clamp(e.gamma / 35), clamp(((e.beta || 45) - 45) / 35)); }, { passive: true });
    document.addEventListener('pointerout', function (e) { var o = e.target.closest && e.target.closest('.card,.cta'); if (o && !o.contains(e.relatedTarget)) { o.style.removeProperty('--rx'); o.style.removeProperty('--ry'); } }, { passive: true });
    var orb = document.createElement('div'); orb.className = 'orbit'; orb.setAttribute('aria-hidden', 'true');
    [['#3FC7A5', '0deg', '9s'], ['#E8C468', '60deg', '13s'], ['#6BA8EC', '-60deg', '17s']].forEach(function (a) { var i = document.createElement('i'); i.style.cssText = '--c:' + a[0] + ';--ty:' + a[1] + ';--d:' + a[2]; orb.appendChild(i); }); hdr.insertBefore(orb, hdr.firstChild);
    var cr = $('#credit');
    cr.addEventListener('pointermove', function (e) { var r = cr.getBoundingClientRect(); cr.style.transform = 'perspective(500px) rotateY(' + (((e.clientX - r.left) / r.width - .5) * 22).toFixed(1) + 'deg) rotateX(' + ((.5 - (e.clientY - r.top) / r.height) * 22).toFixed(1) + 'deg) scale(1.05)'; });
    cr.addEventListener('pointerleave', function () { cr.style.transform = ''; });
    var au = $('.aura'); for (var i = 0; i < 16; i++) { var p = document.createElement('b'), s = rnd(3, 7); p.style.cssText = 'left:' + rnd(2, 98) + '%;width:' + s + 'px;height:' + s + 'px;--dx:' + rnd(-40, 40) + 'px;animation-duration:' + rnd(12, 26) + 's;animation-delay:-' + rnd(0, 20) + 's'; au.appendChild(p); }
  }
  addEventListener('scroll', function () { if (tk) return; tk = true; requestAnimationFrame(function () { tk = false; var h = root.scrollHeight - innerHeight, y = pageYOffset; sp.style.setProperty('--p', h > 0 ? Math.min(1, y / h) : 0); hdr.style.setProperty('--sy', Math.min(y, 700)); }); }, { passive: true });
  $$('.card').forEach(function (c, i) { if (c.getBoundingClientRect().top > innerHeight * .9 && 'IntersectionObserver' in window && !reduce) c.classList.add('rv'); });
  if ('IntersectionObserver' in window) { var io = new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }); }, { rootMargin: '0px 0px -6% 0px' }); $$('.card.rv').forEach(function (c) { io.observe(c); }); }

  /* ===== كوكبة ثلاثية الأبعاد (Canvas) مع حارس أداء ===== */
  var TE = dark ? '63,199,165' : '15,118,110', GO = dark ? '232,196,104' : '176,126,22', BL = dark ? '107,168,236' : '37,99,176', lite = navigator.deviceMemory && navigator.deviceMemory <= 2, tx = 0, ty = 0;
  addEventListener('pointermove', function (e) { tx = clamp((e.clientX / innerWidth - .5) * 2); ty = clamp((e.clientY / innerHeight - .5) * 2); }, { passive: true });
  function constel(n) { var nd = [], bd = [], cs = [TE, GO, BL]; while (nd.length < n) { var x = rnd(-1, 1), y = rnd(-1, 1), z = rnd(-1, 1); if (x * x + y * y + z * z <= 1) nd.push({ x: x, y: y, z: z, c: cs[nd.length % 3], r: rnd(.5, 1.2) }); }
    for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) if (Math.hypot(nd[i].x - nd[j].x, nd[i].y - nd[j].y, nd[i].z - nd[j].z) < .5) bd.push([i, j]); return { nd: nd, bd: bd }; }
  function scene(cv, o) {
    var ctx = cv.getContext('2d'), W = 0, H = 0, dpr = Math.min(devicePixelRatio || 1, 1.5), yaw = 0, pit = 0, t0 = performance.now(), gf = 0, g0 = 0, G = constel(o.n);
    function size() { var r = cv.getBoundingClientRect(); if (!r.width) return false; W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return true; }
    addEventListener('resize', size);
    function dp(p) { return Math.max(.08, Math.min(1, .55 - p.z * .3)); }
    (function fr(now) {
      if (!cv.isConnected) return; requestAnimationFrame(fr);
      if (document.hidden) { gf = 0; g0 = 0; return; } if (!W && !size()) return;
      var t = (now - t0) / 1000, k = o.intro ? 1 - Math.pow(1 - Math.min(1, t / o.intro), 3) : 1;
      if (o.gov) { if (!g0) g0 = now; gf++; if (now - g0 > 2600) { if (gf / ((now - g0) / 1000) < 40) { root.classList.add('lowfx'); cv.remove(); return; } o.gov = 0; } }
      yaw += (tx * .35 - yaw) * .05; pit += (ty * .2 - pit) * .05;
      var a = t * o.spin + yaw + pageYOffset * .0011 + (o.intro ? (1 - k) * 4 : 0), b = .28 + pit, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), S0 = Math.max(W, H) * o.sc * (o.intro ? .4 + .6 * k : 1);
      ctx.clearRect(0, 0, W, H);
      var pts = G.nd.map(function (n) { var x = n.x * ca + n.z * sa, z = -n.x * sa + n.z * ca, y = n.y * cb - z * sb, z2 = n.y * sb + z * cb, f = 1 / (1 + z2 * .32); return { x: W / 2 + x * S0 * f, y: H / 2 + y * S0 * f, z: z2, f: f, n: n }; });
      ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over'; ctx.lineCap = 'round';
      G.bd.forEach(function (e) { var p = pts[e[0]], q = pts[e[1]]; ctx.strokeStyle = 'rgba(' + o.line + ',' + (o.la * (dp(p) + dp(q)) / 2).toFixed(3) + ')'; ctx.lineWidth = (p.f + q.f) / 2; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); });
      pts.slice().sort(function (m, n) { return n.z - m.z; }).forEach(function (p) { var d = dp(p), r = .0045 * S0 * p.n.r * p.f * 1.5, h = r * 2.7, g = ctx.createRadialGradient(p.x - r * .3, p.y - r * .3, r * .08, p.x, p.y, h);
        g.addColorStop(0, 'rgba(255,255,255,' + (d * (dark ? 1 : .9)).toFixed(2) + ')'); g.addColorStop(.32, 'rgba(' + p.n.c + ',' + d.toFixed(2) + ')'); g.addColorStop(1, 'rgba(' + p.n.c + ',0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, h, 0, 6.2832); ctx.fill(); });
    })(t0);
  }
  function mk(par, first) { var c = document.createElement('canvas'); c.className = 'fxc'; c.setAttribute('aria-hidden', 'true'); first ? par.insertBefore(c, par.firstChild) : par.appendChild(c); return c; }
  if (!reduce) scene(mk(document.body, true), { n: lite ? 28 : 50, spin: .035, sc: .78, line: TE, la: dark ? .26 : .2, gov: 1 });

  /* ===== المقدّمة السينمائية ===== */
  var seen = false; try { seen = sessionStorage.getItem('jr_sp') === '1'; sessionStorage.setItem('jr_sp', '1'); } catch (e) {}
  if (!reduce && !seen) {
    var sc = document.createElement('div'); sc.id = 'splash'; sc.setAttribute('aria-hidden', 'true');
    var en = 'PHARMACIST DOSING TOOL'.split('').map(function (ch, i) { return '<span style="animation-delay:' + (1.3 + i * .05).toFixed(2) + 's">' + (ch === ' ' ? '&nbsp;' : ch) + '</span>'; }).join('');
    sc.innerHTML = '<div class="sb"><div class="sr"><svg viewBox="0 0 182 182"><circle class="r1" cx="91" cy="91" r="86"/><circle class="r2" cx="91" cy="91" r="78"/></svg><div class="sl"><img src="assets/icon-512.png" alt=""></div></div>' +
      '<h2 class="st1">جرعة</h2><div class="ss">' + en + '</div><div class="sline"></div><div class="sa">حاسبة الجرعات بدقّة الصيدلاني</div></div>';
    document.body.appendChild(sc); scene(mk(sc, true), { n: lite ? 30 : 56, spin: .12, sc: .9, line: GO, la: .5, intro: 2.6 });
    var done = false; function close() { if (done) return; done = true; sc.classList.add('out'); setTimeout(function () { sc.remove(); }, 1000); }
    sc.onclick = close; setTimeout(close, 3300);
  }

  
})();
