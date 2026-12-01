/* Contactless field excitation with the variable carrier phase-shift method (VCPSM),
 * after Ayaz, Altun and Keysan, IEEE Trans. Power Electron. 38(10), 2023, doi 10.1109/TPEL.2023.3300531.
 *
 * Sine PWM, duty cycles DA = (1 + ma sin th)/2, DB = (1 + ma sin(th - 2pi/3))/2           (7)
 * switching-frequency component between legs a and b, normalized to Vdc:
 *   S = 2/pi sqrt(sin^2(pi DA) + sin^2(pi DB) - 2 sin(pi DA) sin(pi DB) cos phi)              (10)
 * VCPSM: phi from (11) in every switching interval, so that S stays at 0.44.
 * Series-none link, first harmonic approximation: gain G(fs) from CTX, LR = (1-k^2) LTX, LM = k^2 LTX,
 * turns ratio n and the rectifier load RRX = 8/pi^2 RF. Field winding: LF dIF/dt = pi/4 G S Vdc / n - RF IF.
 * The field current is regulated by detuning the switching frequency above resonance (integral controller).
 *
 * <div data-animation="field-excitation"></div>                       full version with controls
 * <div data-animation="field-excitation" data-view="machine"></div>   machine only, no controls
 */
(function () {
  'use strict';
  var PI = Math.PI, TAU = 2 * PI;
  var C = { Vdc: 100, fo: 100, S: 0.44, LTX: 1500e-6, k: 0.456, CTX: 5.9e-9, LF: 5e-3, RF: 1.2, fmin: 60e3, fmax: 65e3 };
  C.LR = (1 - C.k * C.k) * C.LTX; C.LM = C.k * C.k * C.LTX; C.RRX = 8 / (PI * PI) * C.RF;
  var SLOW = 1 / 400;        // one 10 ms fundamental period takes 4 s on screen
  var SPAN = 0.03;           // simulated seconds in the field current plot
  var KI = 6e4;          // detuning controller, Hz per (A s)
  var HF = '#2f7fd8', FIELD = '#e07b1a', PH = ['#d1495b', '#2a9d8f', '#8067d9'];
  var METHODS = ['SPWM', 'Constant shift', 'VCPSM'];

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function tri(u) { u -= Math.floor(u); return Math.abs(4 * u - 2) - 1; }   // carrier, +1 at whole cycles
  function gain(f) {
    var w = TAU * f, X = w * C.LR - 1 / (w * C.CTX), XM = w * C.LM, R = C.n * C.n * C.RRX, d = R * R + XM * XM;
    var re = XM * XM * R / d, im = XM * R * R / d;
    return Math.hypot(re, im) / Math.hypot(re, im + X);
  }
  // turns ratio chosen so that S = 0.44 gives 5 A at 60 kHz, as in the design of Table I
  C.n = 5.8; for (var it = 0; it < 4; it++) C.n = PI / 4 * C.S * C.Vdc * gain(C.fmin) / (5 * C.RF);
  function sines(ma, th) { return [Math.sin(PI * (1 + ma * Math.sin(th)) / 2), Math.sin(PI * (1 + ma * Math.sin(th - TAU / 3)) / 2)]; }
  function shat(s, phi) { return 2 / PI * Math.sqrt(Math.max(0, s[0] * s[0] + s[1] * s[1] - 2 * s[0] * s[1] * Math.cos(phi))); }
  function vcps(s) { return Math.acos(clamp((s[0] * s[0] + s[1] * s[1] - Math.pow(PI / 2 * C.S, 2)) / (2 * s[0] * s[1]), -1, 1)); }
  // limits of S over a fundamental period, from the triangle inequality (12)
  function limits(ma) {
    var hi = 9, lo = 0;
    for (var j = 0; j < 180; j++) { var s = sines(ma, TAU * j / 180); hi = Math.min(hi, 2 / PI * (s[0] + s[1])); lo = Math.max(lo, 2 / PI * Math.abs(s[0] - s[1])); }
    return [lo, hi];
  }
  var REGION = []; for (var q = 0; q <= 50; q++) REGION.push(limits(q / 50));

  /* ---------- model ---------- */
  function Model() {
    this.method = 2; this.ma = 0.5; this.reg = true; this.ref = 4; this.fs = C.fmin;
    this.i = 0; this.t = 0; this.th = 0; this.hf = 0; this.hist = [];
    this.link();
  }
  Model.prototype.link = function () {
    // the constant shift is the mean of the variable shift over one fundamental period
    var sum = 0; for (var j = 0; j < 72; j++) sum += vcps(sines(this.ma, TAU * j / 72));
    this.phic = sum / 72; this.lim = limits(this.ma); this.ok = this.lim[0] <= C.S && C.S <= this.lim[1];
  };
  Model.prototype.phi = function (th) { return this.method === 0 ? 0 : this.method === 1 ? this.phic : vcps(sines(this.ma, th)); };
  Model.prototype.S = function (th) { return shat(sines(this.ma, th), this.phi(th)); };
  Model.prototype.ref3 = function (k, th) { return this.ma * Math.sin(th - k * TAU / 3); };
  Model.prototype.car = function (k, u, th) { return tri(u - (k === 1 ? this.phi(th) / TAU : 0)); };
  Model.prototype.gate = function (k, u, th) { return this.ref3(k, th) > this.car(k, u, th) ? 1 : 0; };
  Model.prototype.step = function (wall) {
    var T = wall * SLOW, n = Math.max(1, Math.ceil(T / 2e-5)), h = T / n, G = gain(this.fs);
    for (var j = 0; j < n; j++) {
      var uf = PI / 4 * G * this.S(this.th) * C.Vdc / C.n;
      this.i = Math.max(0, this.i + h / C.LF * (uf - C.RF * this.i));
      this.th = (this.th + TAU * C.fo * h) % TAU;
      if (this.reg) this.fs = clamp(this.fs + KI * (this.i - this.ref) * h, C.fmin, C.fmax);
    }
    this.G = G; this.t += T;
    this.hf = (this.hf + wall * 0.3) % 1;                // displayed carrier phase, in cycles
    this.hist.push([this.t, this.i]);
    while (this.hist.length && this.hist[0][0] < this.t - SPAN) this.hist.shift();
  };

  var Pen = window.PEAnim.Pen;

  /* ---------- schematic symbols ---------- */
  function fet(p, x, y, on) {
    var g = p.g, c = on ? HF : p.soft, w = on ? 2.2 : 1.5;
    g.fillStyle = p.bg; g.fillRect(x - 20, y - 16, 40, 32);
    p.line([[x, y - 17], [x, y - 9], [x - 6, y - 9]], c, w); p.line([[x - 6, y + 9], [x, y + 9], [x, y + 17]], c, w);
    p.line([[x - 6, y - 12], [x - 6, y + 12]], c, w);
    p.line([[x - 11, y - 10], [x - 11, y + 10]], p.ink, 1.4); p.line([[x - 11, y + 10], [x - 18, y + 10]], p.ink, 1.4);
    p.line([[x, y - 13], [x + 12, y - 13], [x + 12, y + 13], [x, y + 13]], p.soft, 1.2);
    g.fillStyle = p.bg; g.strokeStyle = p.soft; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(x + 7, y + 4); g.lineTo(x + 17, y + 4); g.lineTo(x + 12, y - 4); g.closePath(); g.fill(); g.stroke();
    p.line([[x + 7, y - 4], [x + 17, y - 4]], p.soft, 1.2);
  }
  function hcoil(p, x0, x1, y, n, col) {
    var g = p.g, r = (x1 - x0) / n / 2; g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y);
    for (var i = 0; i < n; i++) g.arc(x0 + r * (2 * i + 1), y, r, PI, 0);
    g.stroke();
  }
  function resistor(p, x, y0, y1, col) {
    var pts = [[x, y0]], n = 6, h = (y1 - y0) / n;
    for (var i = 0; i < n; i++) pts.push([x + (i % 2 ? -6 : 6), y0 + h * (i + 0.5)]);
    pts.push([x, y1]); p.line(pts, col, 1.8);
  }

  /* ---------- circuit ---------- */
  function drawCircuit(p, M) {
    if (!p.begin()) return;
    var ink = p.ink, u = M.hf, X = [96, 146, 196], TAP = [140, 160, 180], k;
    var S = [M.gate(0, u, M.th), M.gate(1, u, M.th), M.gate(2, u, M.th)];
    p.line([[40, 60], [X[2], 60]], ink, 1.6); p.line([[40, 260], [X[2], 260]], ink, 1.6); p.line([[40, 60], [40, 260]], ink, 1.6);
    p.cap(40, 160, false); p.sub('V', 'dc', 52, 160, { align: 'left', col: p.soft, size: 12.5 });
    for (k = 0; k < 3; k++) {
      p.line([[X[k], 60], [X[k], 260]], ink, 1.6);
      p.line([[X[k], TAP[k]], [262, TAP[k]]], ink, 1.6); p.dot(X[k], TAP[k], 3, ink);
      fet(p, X[k], 104, S[k]); fet(p, X[k], 216, !S[k]);
      p.text('abc'[k], X[k] + 10, TAP[k] - 8, { col: PH[k], bold: true, size: 13, align: 'left' });
    }
    p.text('Inverter', 118, 34, { bold: true, size: 13.5, col: ink });
    for (k = 0; k < 3; k++) hcoil(p, 262, 302, TAP[k], 4, PH[k]);
    p.line([[302, 140], [302, 180]], ink, 1.6); p.dot(302, 160, 3, ink);
    p.text('Stator', 282, 120, { size: 12.5 });

    // series-compensated transmitter between terminals a and b
    var up = [[226, 140], [226, 84], [350, 84], [350, 112]], dn = [[238, 160], [238, 240], [350, 240], [350, 212]];
    p.line(up, HF, 1.8); p.line(dn, HF, 1.8); p.dot(226, 140, 3, ink); p.dot(238, 160, 3, ink);
    p.cap(300, 84, true); p.sub('C', 'TX', 300, 64, { col: p.soft, size: 12.5 });
    p.sub('v', 'ab', 246, 200, { col: HF, size: 12.5, align: 'left' });
    p.coil(350, 112, 212, 5, 1, HF, 2.2); p.sub('L', 'TX', 340, 98, { col: p.soft, size: 12, align: 'right' });
    var mid = 384, xR = 418;
    p.g.setLineDash([4, 5]); p.line([[mid, 40], [mid, 280]], p.soft, 1.2); p.g.setLineDash([]);
    p.text('stationary', mid - 8, 28, { align: 'right', size: 12 }); p.text('rotating', mid + 8, 28, { align: 'left', size: 12 });
    p.text('k = ' + C.k.toFixed(2), mid, 292, { size: 12 });
    // uncompensated receiver, diode rectifier, output capacitor and field winding
    p.coil(xR, 112, 212, 5, -1, FIELD, 2.2); p.sub('L', 'RX', xR + 6, 98, { col: p.soft, size: 12, align: 'left' });
    var xb = 520, xc = 568, xo = 630, xf = 718;
    p.line([[xR, 112], [xR, 84], [480, 84], [480, 148], [xb, 148]], FIELD, 1.8); p.line([[xR, 212], [xR, 240], [480, 240], [480, 176], [xc, 176]], FIELD, 1.8);
    p.line([[xb, 62], [xb, 262]], ink, 1.6); p.line([[xc, 62], [xc, 262]], ink, 1.6);
    p.line([[xb, 62], [xf, 62], [xf, 92]], ink, 1.6); p.line([[xb, 262], [xf, 262], [xf, 236]], ink, 1.6);
    p.dot(xb, 148, 3, ink); p.dot(xc, 176, 3, ink);
    var i2 = Math.sin(TAU * u), on = M.i > 0.05, pos = on && i2 > 0, neg = on && i2 < 0;
    p.diode(xb, 106, pos); p.diode(xb, 220, neg); p.diode(xc, 106, neg); p.diode(xc, 220, pos);
    p.line([[xo, 62], [xo, 262]], ink, 1.6); p.cap(xo, 162, false); p.sub('C', 'out', xo - 16, 162, { col: p.soft, size: 12.5, align: 'right' });
    p.coil(xf, 92, 170, 4, 1, FIELD, 2.2); resistor(p, xf, 178, 228, FIELD); p.line([[xf, 170], [xf, 178]], FIELD, 1.8); p.line([[xf, 228], [xf, 236]], FIELD, 1.8);
    p.sub('L', 'F', xf + 14, 131, { col: p.soft, size: 12.5, align: 'left' }); p.sub('R', 'F', xf + 14, 203, { col: p.soft, size: 12.5, align: 'left' });
    p.text('Rectifier', 544, 34, { bold: true, size: 13.5, col: ink }); p.text('Field winding', xf - 6, 288, { size: 12.5 });
    p.sub('I', 'F', xf - 20, 150, { align: 'right', col: FIELD, size: 13 });
    p.text(M.i.toFixed(2) + ' A', xf - 20, 172, { align: 'right', bold: true, size: 14, col: FIELD });
  }

  /* ---------- carriers of legs a and b in the present switching interval ---------- */
  function drawPWM(p, M) {
    if (!p.begin()) return;
    var x0 = 70, x1 = p.W - 14, N = 3, n = 720, U0 = M.hf - N, th = M.th, b = M.phi(th) / TAU, i, k;
    var X = function (u) { return x0 + (u - U0) / N * (x1 - x0); };
    p.text('Carriers and gate signals of legs a and b', 14, 14, { align: 'left', bold: true, size: 13.5, col: p.ink });
    p.text('thin: carriers, thick: references, three switching periods', x1, 14, { align: 'right', size: 12 });
    var Yc = function (v) { return 92 - v * 50; };
    p.line([[x0, Yc(0)], [x1, Yc(0)]], p.soft, 1, 0.5);
    for (k = 0; k < 2; k++) {
      var c = [];
      for (i = 0; i <= n; i++) { var uu = U0 + N * i / n; c.push([X(uu), Yc(M.car(k, uu, th))]); }
      p.line(c, PH[k], 1.3, 0.8); p.line([[x0, Yc(M.ref3(k, th))], [x1, Yc(M.ref3(k, th))]], PH[k], 2.4);
    }
    var pk = Math.ceil(U0 + 0.15), yb = 34;
    p.line([[X(pk), yb], [X(pk), Yc(1)]], p.soft, 1, 0.6); p.line([[X(pk + b), yb], [X(pk + b), Yc(1)]], p.soft, 1, 0.6);
    if (b > 0.02) p.line([[X(pk), yb], [X(pk + b), yb]], p.ink, 1.4);
    var w = p.sub('φ', 'CPS', X(pk + b) + 8, yb, { align: 'left', size: 12.5 });
    p.text(' = ' + Math.round(b * 360) + '°', X(pk + b) + 8 + w, yb, { align: 'left', size: 12.5, col: p.ink });
    function trace(f, y0, hgt, col, lw) {
      var pts = [], last = f(U0);
      pts.push([x0, y0 - hgt * last]);
      for (i = 1; i <= n; i++) { var uu = U0 + N * i / n, v = f(uu); if (v !== last) { pts.push([X(uu), y0 - hgt * last], [X(uu), y0 - hgt * v]); last = v; } }
      pts.push([x1, y0 - hgt * last]); p.line(pts, col, lw);
    }
    trace(function (uu) { return M.gate(0, uu, th); }, 176, 20, PH[0], 1.8); p.sub('S', 'a', x0 - 8, 166, { align: 'right', col: PH[0], size: 13 });
    trace(function (uu) { return M.gate(1, uu, th); }, 210, 20, PH[1], 1.8); p.sub('S', 'b', x0 - 8, 200, { align: 'right', col: PH[1], size: 13 });
    p.line([[x0, 256], [x1, 256]], p.soft, 1, 0.5);
    trace(function (uu) { return M.gate(0, uu, th) - M.gate(1, uu, th); }, 256, 22, HF, 2);
    p.sub('v', 'ab', x0 - 8, 256, { align: 'right', col: HF, size: 13 });
  }

  /* ---------- excitation voltage over one fundamental period, as in Fig. 5 of the paper ---------- */
  function drawVab(p, M) {
    if (!p.begin()) return;
    var x0 = 50, x1 = p.W - 14, y0 = 40, y1 = p.H - 28, R = 30, n = 2400, i, v = [], f = [], last = null;
    var X = function (t) { return x0 + t * (x1 - x0); }, Y = function (s) { return (y0 + y1) / 2 - s * (y1 - y0) / 2; };
    p.text('Voltage between legs a and b over one fundamental period', x0, 14, { align: 'left', bold: true, size: 13.5, col: p.ink });
    p.text('switching frequency drawn at ' + R + ' fo for clarity', x1, 14, { align: 'right', size: 12 });
    [-1, -0.5, 0, 0.5, 1].forEach(function (s) { p.line([[x0, Y(s)], [x1, Y(s)]], p.soft, 1, s === 0 ? 0.6 : 0.22); p.text(String(s), x0 - 8, Y(s), { align: 'right', size: 11.5 }); });
    for (i = 0; i <= n; i++) {
      var t = i / n, th = TAU * t, u = R * t, ph = M.phi(th), s = sines(M.ma, th), x = X(t);
      var a = M.ref3(0, th) > tri(u) ? 1 : 0, b = M.ref3(1, th) > tri(u - ph / TAU) ? 1 : 0, d = a - b;
      if (last === null) v.push([x, Y(d)]); else if (d !== last) v.push([x, Y(last)], [x, Y(d)]);
      last = d;
      f.push([x, Y(-2 / PI * (s[0] * Math.cos(TAU * u) - s[1] * Math.cos(TAU * u - ph)))]);
    }
    v.push([x1, Y(last)]);
    p.line(v, HF, 1.1, 0.55); p.line(f, FIELD, 1.8);
    p.g.setLineDash([5, 5]); p.line([[x0, Y(C.S)], [x1, Y(C.S)]], p.ink, 1.2, 0.6); p.line([[x0, Y(-C.S)], [x1, Y(-C.S)]], p.ink, 1.2, 0.6); p.g.setLineDash([]);
    var xc = X(M.th / TAU); p.line([[xc, y0], [xc, y1]], p.ink, 1.4, 0.7);
    var w = p.sub('v', 'ab', x0, p.H - 10, { align: 'left', col: HF, size: 12 }) + 14;
    w += p.sub('its component at f', 's', x0 + w, p.H - 10, { align: 'left', col: FIELD, size: 12 }) + 14;
    p.text('dashed: ±0.44 · Vdc target', x0 + w, p.H - 10, { align: 'left', size: 12 });
    p.text('normalized to Vdc', x1, p.H - 10, { align: 'right', size: 12 });
  }

  /* ---------- machine cross-section ---------- */
  function drawMachine(p, M) {
    if (!p.begin()) return;
    var g = p.g, cx = p.W / 2, cy = p.H / 2, Ro = 156, Rb = 112, af = clamp(M.i / 5, 0, 1), th = M.th, i, s, k;
    g.fillStyle = p.face; g.strokeStyle = p.soft; g.lineWidth = 1.2;
    g.beginPath(); g.arc(cx, cy, Ro, 0, TAU); g.arc(cx, cy, Rb, 0, TAU, true); g.fill('evenodd');
    g.beginPath(); g.arc(cx, cy, Ro, 0, TAU); g.stroke();
    var seq = [[0, 1], [0, 1], [2, -1], [2, -1], [1, 1], [1, 1], [0, -1], [0, -1], [2, 1], [2, 1], [1, -1], [1, -1]];
    for (i = 0; i < 12; i++) {
      var al = (i + 0.5) * TAU / 12 - TAU / 12, ca = Math.cos(al), sa = Math.sin(al);
      var P = function (r, d) { return [cx + r * (ca * Math.cos(d) - sa * Math.sin(d)), cy - r * (sa * Math.cos(d) + ca * Math.sin(d))]; };
      var poly = [P(Rb - 1, -0.05), P(118, -0.05), P(120, -0.1), P(142, -0.11), P(142, 0.11), P(120, 0.1), P(118, 0.05), P(Rb - 1, 0.05)];
      g.fillStyle = p.bg; g.beginPath(); poly.forEach(function (q, j) { g[j ? 'lineTo' : 'moveTo'](q[0], q[1]); }); g.fill();
      g.strokeStyle = p.soft; g.lineWidth = 1.2; g.beginPath(); poly.forEach(function (q, j) { g[j ? 'lineTo' : 'moveTo'](q[0], q[1]); }); g.stroke();
      var x = cx + 131 * ca, y = cy - 131 * sa, e = af * Math.cos(th - al), col = PH[seq[i][0]], q = Math.abs(e);
      g.fillStyle = p.bg; g.strokeStyle = col; g.lineWidth = 1.8; g.beginPath(); g.arc(x, y, 8, 0, TAU); g.fill();
      g.globalAlpha = 0.7 * q; g.fillStyle = col; g.fill(); g.globalAlpha = 1; g.stroke();
      if (q > 0.05) { if (e > 0) p.dot(x, y, 1.6 + 2 * q, p.ink); else { var c = 2 + 3 * q; p.line([[x - c, y - c], [x + c, y + c]], p.ink, 1.6); p.line([[x - c, y + c], [x + c, y - c]], p.ink, 1.6); } }
      if (i % 2 === 0) p.text((seq[i][1] < 0 ? '−' : '') + 'abc'[seq[i][0]], cx + 169 * Math.cos(al + 0.26), cy - 165 * Math.sin(al + 0.26), { size: 12, col: col, bold: true });
    }
    g.save(); g.translate(cx, cy); g.rotate(-th);
    g.globalAlpha = 0.85 * af; g.strokeStyle = FIELD; g.lineWidth = 1.5; g.setLineDash([7, 5]);
    for (s = -1; s <= 1; s += 2) for (k = 0; k < 2; k++) {
      var d = 0.22 + k * 0.28, ry = 150 - k * 5, yi = s * (10 + k * 12);
      g.beginPath(); g.moveTo(-70, yi); g.lineTo(70, yi); g.lineTo(100 * Math.cos(d), s * 100 * Math.sin(d));
      g.lineTo(ry * Math.cos(d), s * ry * Math.sin(d)); g.arc(0, 0, ry, s * d, s * (PI - d), s < 0);
      g.lineTo(-100 * Math.cos(d), s * 100 * Math.sin(d)); g.closePath(); g.stroke();
    }
    g.setLineDash([]); g.globalAlpha = 1;
    var ac = Math.atan2(24, 39.2);
    g.beginPath(); g.moveTo(39.2, -24);
    g.lineTo(78, -24); g.lineTo(78, -52); g.lineTo(84.4, -60.4); g.arc(0, 0, 104, -0.62, 0.62); g.lineTo(78, 52); g.lineTo(78, 24); g.lineTo(39.2, 24);
    g.arc(0, 0, 46, ac, PI - ac);
    g.lineTo(-78, 24); g.lineTo(-78, 52); g.lineTo(-84.4, 60.4); g.arc(0, 0, 104, PI - 0.62, PI + 0.62); g.lineTo(-78, -52); g.lineTo(-78, -24); g.lineTo(-39.2, -24);
    g.arc(0, 0, 46, PI + ac, TAU - ac); g.closePath();
    g.fillStyle = p.face; g.fill(); g.strokeStyle = p.soft; g.lineWidth = 1.2; g.stroke();
    g.globalAlpha = 0.85 * af; g.strokeStyle = FIELD; g.lineWidth = 1.5; g.setLineDash([7, 5]);
    for (s = -1; s <= 1; s += 2) for (k = 0; k < 2; k++) { g.beginPath(); g.moveTo(-96, s * (10 + k * 12)); g.lineTo(96, s * (10 + k * 12)); g.stroke(); }
    g.setLineDash([]); g.globalAlpha = 1;
    for (s = -1; s <= 1; s += 2) for (k = -1; k <= 1; k += 2) {
      var fx = s * 61, fy = k * 37;
      g.fillStyle = p.bg; g.fillRect(fx - 14, fy - 9, 28, 18);
      g.globalAlpha = 0.15 + 0.55 * af; g.fillStyle = FIELD; g.fillRect(fx - 14, fy - 9, 28, 18); g.globalAlpha = 1;
      g.strokeStyle = FIELD; g.lineWidth = 1.5; g.strokeRect(fx - 14, fy - 9, 28, 18);
      for (var j = -1; j <= 1; j += 2) {
        var qx = fx + j * 7;
        if (af > 0.04) { if (k < 0) p.dot(qx, fy, 1.4 + 1.6 * af, p.ink); else { p.line([[qx - 3, fy - 3], [qx + 3, fy + 3]], p.ink, 1.4); p.line([[qx - 3, fy + 3], [qx + 3, fy - 3]], p.ink, 1.4); } }
      }
    }
    g.fillStyle = p.soft; g.beginPath(); g.arc(0, 0, 14, 0, TAU); g.fill();
    [['N', 90], ['S', -90]].forEach(function (l) { g.save(); g.translate(l[1], 0); g.rotate(th); p.text(l[0], 0, 0, { bold: true, size: 15, col: p.ink }); g.restore(); });
    g.restore();
  }

  /* ---------- plots ---------- */
  function frame(p, title, lo, hi, step, fmt) {
    var f = { x0: 44, x1: p.W - 12, y0: 34, y1: p.H - 28 };
    f.Y = function (v) { return f.y1 - (v - lo) / (hi - lo) * (f.y1 - f.y0); };
    p.text(title, f.x0, 14, { align: 'left', bold: true, size: 13.5, col: p.ink });
    for (var v = lo; v <= hi + 1e-9; v += step) { p.line([[f.x0, f.Y(v)], [f.x1, f.Y(v)]], p.soft, 1, 0.22); p.text(fmt(v), f.x0 - 8, f.Y(v), { align: 'right', size: 11.5 }); }
    return f;
  }
  function drawField(p, M) {
    if (!p.begin()) return;
    // the axis follows the current so that a ripple of a few percent stays visible
    var lo = M.hist.reduce(function (a, h) { return Math.min(a, h[1]); }, M.reg ? M.ref : 9);
    lo = Math.max(0, Math.floor(lo * 2) / 2 - 0.5);
    var f = frame(p, 'Field current (A)', lo, lo + 2, 0.5, function (v) { return v.toFixed(1); }), T = M.t, X = function (t) { return f.x1 - (T - t) / SPAN * (f.x1 - f.x0); };
    if (M.reg && M.ref <= lo + 2) { p.g.setLineDash([5, 5]); p.line([[f.x0, f.Y(M.ref)], [f.x1, f.Y(M.ref)]], p.ink, 1.3, 0.6); p.g.setLineDash([]); }
    p.line(M.hist.map(function (h) { return [X(h[0]), f.Y(clamp(h[1], lo, lo + 2))]; }), FIELD, 2.2);
    p.text('last three fundamental periods', f.x1, p.H - 10, { align: 'right', size: 11.5 });
    var stuck = M.reg && ((M.fs <= C.fmin + 1 && M.i < M.ref - 0.1) || (M.fs >= C.fmax - 1 && M.i > M.ref + 0.1));
    if (stuck) p.text('detuning limit reached', f.x1, 14, { align: 'right', size: 12, col: PH[0] });
  }
  function drawRegion(p, M) {
    if (!p.begin()) return;
    var f = frame(p, 'Reachable excitation voltage', 0, 1.2, 0.4, function (v) { return v.toFixed(1); });
    var X = function (m) { return f.x0 + m * (f.x1 - f.x0); };
    p.line(REGION.map(function (r, j) { return [X(j / 50), f.Y(r[1])]; }), HF, 2);
    p.line(REGION.map(function (r, j) { return [X(j / 50), f.Y(r[0])]; }), HF, 2);
    p.g.setLineDash([5, 5]); p.line([[f.x0, f.Y(C.S)], [f.x1, f.Y(C.S)]], p.ink, 1.2, 0.6); p.g.setLineDash([]);
    p.text('maximum', X(0.06), f.Y(REGION[3][1]) + 12, { align: 'left', size: 11.5, col: HF });
    p.text('minimum', X(0.06), f.Y(REGION[3][0]) - 10, { align: 'left', size: 11.5, col: HF });
    p.dot(X(M.ma), f.Y(C.S), 5, M.ok ? FIELD : PH[0]);
    p.text('modulation index', f.x1, p.H - 10, { align: 'right', size: 11.5 });
    p.text(M.ok ? 'VCPSM can hold 0.44' : '0.44 is out of reach', f.x0, p.H - 10, { align: 'left', size: 11.5, col: M.ok ? p.soft : PH[0] });
  }

  /* ---------- mounting ---------- */
  function el(tag, cls, parent, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; if (parent) parent.appendChild(e); return e; }
  function canvas(parent, W, H, label) { var c = el('canvas', '', parent); c.setAttribute('role', 'img'); c.setAttribute('aria-label', label); return new Pen(c, W, H); }

  function mount(root) {
    if (root.dataset.ready) return; root.dataset.ready = '1'; root.classList.add('anim');
    var M = new Model(), draws = [], syncs = [], only = root.dataset.view === 'machine', playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, visible = true, last = 0;
    for (var w = 0; w < 800; w++) M.step(0.05);
    function add(box, W, H, label, fn) { var p = canvas(box, W, H, label); draws.push(function () { fn(p, M); }); }
    var machineLabel = 'Cross-section of a two-pole salient-pole synchronous machine with field coils on the rotor and a three-phase stator winding';
    if (only) { add(root, 350, 340, machineLabel, drawMachine); }
    else {
      add(el('div', 'anim-panel', el('div', 'anim-scene', root)), 760, 300, 'Circuit: three-phase inverter feeding the stator, with a series-compensated transmitter coil between terminals a and b, an uncompensated receiver coil, a diode rectifier and the field winding', drawCircuit);
      add(el('div', 'anim-panel', el('div', 'anim-scene', root)), 760, 280, 'Carriers, references and gate signals of legs a and b in the present switching interval, and the voltage between them', drawPWM);
      var row = el('div', 'anim-row', root);
      add(el('div', 'anim-panel', row), 350, 340, machineLabel, drawMachine);
      var ctl = el('div', 'anim-controls', row);
      var ch = el('div', 'anim-choice', ctl); ch.setAttribute('role', 'group'); ch.setAttribute('aria-label', 'Modulation method');
      METHODS.forEach(function (name, j) {
        var b = el('button', '', ch, name); b.type = 'button';
        b.addEventListener('click', function () { M.method = j; paint(); });
        syncs.push(function () { b.setAttribute('aria-pressed', String(M.method === j)); });
      });
      var slider = function (label, min, max, st, get, set, fmt, off) {
        var l = el('label', '', ctl), top = el('span', 'anim-label', l, label), o = el('output', '', top), r = el('input', '', l);
        r.type = 'range'; r.min = min; r.max = max; r.step = st; r.setAttribute('aria-label', label);
        r.addEventListener('input', function () { set(+r.value); M.link(); paint(); });
        syncs.push(function () { o.textContent = fmt(); if (document.activeElement !== r) r.value = get(); r.disabled = !!(off && off()); });
      };
      slider('Modulation index', 0, 1, 0.01, function () { return M.ma; }, function (v) { M.ma = v; }, function () { return M.ma.toFixed(2); });
      var tog = el('label', 'anim-check', ctl), box = el('input', '', tog); box.type = 'checkbox'; el('span', '', tog, 'Regulate the field current by detuning the switching frequency');
      box.addEventListener('change', function () { M.reg = box.checked; paint(); });
      syncs.push(function () { box.checked = M.reg; });
      slider('Field current reference', 2, 5, 0.1, function () { return M.ref; }, function (v) { M.ref = v; }, function () { return M.ref.toFixed(1) + ' A'; }, function () { return !M.reg; });
      slider('Switching frequency', C.fmin / 1e3, C.fmax / 1e3, 0.05, function () { return M.fs / 1e3; }, function (v) { M.fs = v * 1e3; }, function () { return (M.fs / 1e3).toFixed(2) + ' kHz'; }, function () { return M.reg; });
      var bar = el('div', 'anim-buttons', ctl), btn = el('button', 'anim-play', bar); btn.type = 'button';
      btn.addEventListener('click', function () { playing = !playing; sync(); if (playing) kick(); });
      var rst = el('button', 'anim-reset', bar, 'Reset'); rst.type = 'button';
      rst.addEventListener('click', function () { Model.call(M); for (var w = 0; w < 800; w++) M.step(0.05); paint(); });
      add(el('div', 'anim-panel', el('div', 'anim-scene', root)), 760, 230, 'Plot of the voltage between legs a and b and its switching-frequency component over one fundamental period', drawVab);
      var plots = el('div', 'anim-plots', root);
      add(el('div', 'anim-panel', plots), 330, 210, 'Plot of the field current over the last three fundamental periods', drawField);
      add(el('div', 'anim-panel', plots), 330, 210, 'Plot of the minimum and maximum reachable excitation voltage against modulation index, with the operating point', drawRegion);
      var sync = function () { btn.textContent = playing ? 'Pause' : 'Play'; }; sync();
    }
    function paint() { var i; for (i = 0; i < draws.length; i++) draws[i](); for (i = 0; i < syncs.length; i++) syncs[i](); }
    function frameLoop(now) {
      if (!playing || !visible) { last = 0; return; }
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
      M.step(dt); paint(); requestAnimationFrame(frameLoop);
    }
    function kick() { last = 0; requestAnimationFrame(frameLoop); }
    new IntersectionObserver(function (es) { var v = es[0].isIntersecting; if (v && !visible) { visible = true; kick(); } else visible = v; }).observe(root);
    new ResizeObserver(paint).observe(root);
    new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme'] });
    paint(); if (playing) kick();
    root.model = M;
  }
  function init() { document.querySelectorAll('[data-animation="field-excitation"]').forEach(mount); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
