/* Contactless field excitation of a synchronous machine through wireless power transfer.
 *
 * Sine PWM, carrier of leg b shifted by beta from the carrier of legs a and c.
 * Averaged (fundamental-harmonic) model, lossless link:
 *   switching harmonic between legs a and b        V1 = 2 (2 Vdc/pi) J0(pi m/2) sin(beta/2)
 *   series-series link tuned at fsw                I2 = V1 / (w M),  I1 = V2 / (w M),  V2 = 4/pi v
 *   rectifier                                      idc = 2/pi I2
 *   output filter and field winding                Cf dv/dt = idc - i,  Lf di/dt = v - Rf i
 *
 * <div data-animation="field-excitation"></div>                       full version with controls
 * <div data-animation="field-excitation" data-view="machine"></div>   machine only, no controls
 */
(function () {
  'use strict';
  var PI = Math.PI, TAU = 2 * PI;
  var C = { Vdc: 100, fs: 60e3, L: 120e-6, Rf: 8, Lf: 0.08, Cf: 4.7e-3, Lmd: 0.1 };
  var SLOW = 0.1;            // machine and field current run 10 times slower than real time
  var SPAN = 0.5;            // seconds of simulated time shown in the plots
  var HF = '#2f7fd8', FIELD = '#e07b1a', PH = ['#d1495b', '#2a9d8f', '#8067d9'];

  function J0(x) { var s = 0, t = 1, k; for (k = 1; k < 16; k++) { s += t; t *= -(x * x / 4) / (k * k); } return s; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function tri(u) { u -= Math.floor(u); return Math.abs(4 * u - 2) - 1; }   // carrier, +1 at whole cycles

  /* ---------- model ---------- */
  function Model() {
    this.m = 0.5; this.set = 4; this.k = 0.22; this.rpm = 600; this.auto = true; this.beta = PI / 2;
    this.v = 0; this.i = 0; this.t = 0; this.th = 0; this.hf = 0; this.hist = [];
    this.link();
  }
  Model.prototype.link = function () {
    this.wM = TAU * C.fs * this.k * C.L;
    var vmax = 2 * (2 * C.Vdc / PI) * J0(PI * this.m / 2), need = this.set * PI / 2 * this.wM;
    this.limited = this.auto && need > vmax;
    if (this.auto) this.beta = 2 * Math.asin(Math.min(1, need / vmax));
    this.V1 = vmax * Math.sin(this.beta / 2);
    this.I2 = this.V1 / this.wM;
    this.I1 = 4 / PI * this.v / this.wM;
    this.idc = 2 / PI * this.I2;
  };
  Model.prototype.ref = function (k) { return this.m * Math.cos(this.th - k * TAU / 3); };
  Model.prototype.car = function (k, u) { return tri(u - (k === 1 ? this.beta / TAU : 0)); };
  Model.prototype.gate = function (k, u) { return this.ref(k) > this.car(k, u) ? 1 : 0; };
  Model.prototype.emf = function (p) {
    return C.Lmd * this.i * TAU * this.rpm / 60 * Math.cos(this.th - p * TAU / 3);
  };
  Model.prototype.step = function (wall) {
    this.link();
    var T = wall * SLOW, n = Math.max(1, Math.ceil(T / 2e-4)), h = T / n;
    for (var j = 0; j < n; j++) {
      this.v = Math.max(0, this.v + h / C.Cf * (this.idc - this.i));
      this.i = Math.max(0, this.i + h / C.Lf * (this.v - C.Rf * this.i));
    }
    this.t += T;
    this.th = (this.th + TAU * this.rpm / 60 * T) % TAU;
    this.hf = (this.hf + wall * 0.3) % 1;                // displayed carrier phase, in cycles
    this.hist.push([this.t, this.i, this.emf(0), this.emf(1), this.emf(2)]);
    while (this.hist.length && this.hist[0][0] < this.t - SPAN) this.hist.shift();
  };

  var Pen = window.PEAnim.Pen;

  /* ---------- schematic symbols ---------- */
  // n-channel switch with antiparallel diode on a vertical wire, conducting when on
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
  // inductor drawn horizontally from x0 to x1
  function hcoil(p, x0, x1, y, n, col) {
    var g = p.g, r = (x1 - x0) / n / 2; g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y);
    for (var i = 0; i < n; i++) g.arc(x0 + r * (2 * i + 1), y, r, PI, 0);
    g.stroke();
  }

  /* ---------- circuit ---------- */
  function drawCircuit(p, M) {
    if (!p.begin()) return;
    var ink = p.ink, u = M.hf, S = [M.gate(0, u), M.gate(1, u), M.gate(2, u)], X = [96, 146, 196], TAP = [140, 160, 180], k;

    // dc link and three legs
    p.line([[40, 60], [X[2], 60]], ink, 1.6); p.line([[40, 260], [X[2], 260]], ink, 1.6); p.line([[40, 60], [40, 260]], ink, 1.6);
    p.cap(40, 160, false); p.sub('V', 'dc', 52, 160, { align: 'left', col: p.soft, size: 12.5 });
    for (k = 0; k < 3; k++) {
      p.line([[X[k], 60], [X[k], 260]], ink, 1.6);
      p.line([[X[k], TAP[k]], [262, TAP[k]]], ink, 1.6); p.dot(X[k], TAP[k], 3, ink);
      fet(p, X[k], 104, S[k]); fet(p, X[k], 216, !S[k]);
      p.text('abc'[k], X[k] + 10, TAP[k] - 8, { col: PH[k], bold: true, size: 13, align: 'left' });
    }
    p.text('Inverter', 118, 34, { bold: true, size: 13.5, col: ink });

    // stator windings in star
    for (k = 0; k < 3; k++) hcoil(p, 262, 302, TAP[k], 4, PH[k]);
    p.line([[302, 140], [302, 180]], ink, 1.6); p.dot(302, 160, 3, ink);
    p.text('Stator', 282, 202, { size: 12.5 });

    // primary of the link, between terminals a and b
    var up = [[226, 140], [226, 84], [350, 84], [350, 112]], dn = [[238, 160], [238, 240], [350, 240], [350, 212]];
    p.line(up, HF, 1.8); p.line(dn, HF, 1.8); p.dot(226, 140, 3, ink); p.dot(238, 160, 3, ink);
    p.cap(300, 84, true); p.sub('C', '1', 300, 64, { col: p.soft, size: 12.5 });
    p.coil(350, 112, 212, 5, 1, HF, 2.2);

    // air gap
    var gap = 26 + (0.32 - M.k) * 190, xR = 350 + gap + 34, mid = (350 + 11 + xR - 11) / 2;
    p.g.setLineDash([4, 5]); p.line([[mid, 40], [mid, 280]], p.soft, 1.2); p.g.setLineDash([]);
    p.text('stationary', mid - 8, 28, { align: 'right', size: 12 }); p.text('rotating', mid + 8, 28, { align: 'left', size: 12 });
    p.text('k = ' + M.k.toFixed(2), mid, 292, { size: 12 });
    p.coil(xR, 112, 212, 5, -1, FIELD, 2.2);

    // secondary, rectifier, filter and field winding
    var xb = 530, xc = 578, xf = 724;
    var su = [[xR, 112], [xR, 84], [490, 84], [490, 148], [xb, 148]], sd = [[xR, 212], [xR, 240], [490, 240], [490, 176], [xc, 176]];
    p.line(su, FIELD, 1.8); p.line(sd, FIELD, 1.8); p.cap((xR + 490) / 2, 84, true); p.sub('C', '2', (xR + 490) / 2, 64, { col: p.soft, size: 12.5 });
    p.line([[xb, 62], [xb, 262]], ink, 1.6); p.line([[xc, 62], [xc, 262]], ink, 1.6);
    p.line([[xb, 62], [xf, 62], [xf, 106]], ink, 1.6); p.line([[xb, 262], [xf, 262], [xf, 218]], ink, 1.6);
    p.dot(xb, 148, 3, ink); p.dot(xc, 176, 3, ink);
    var i2 = Math.sin(TAU * u), a2 = M.I2 > 0.05, pos = a2 && i2 > 0, neg = a2 && i2 < 0;
    p.diode(xb, 106, pos); p.diode(xb, 220, neg); p.diode(xc, 106, neg); p.diode(xc, 220, pos);
    p.line([[636, 62], [636, 262]], ink, 1.6); p.cap(636, 162, false); p.sub('C', 'f', 620, 162, { col: p.soft, size: 12.5, align: 'right' });
    p.coil(xf, 106, 218, 6, 1, FIELD, 2.2);
    p.text('Rectifier', 554, 34, { bold: true, size: 13.5, col: ink });
    p.text('Field winding', xf - 10, 288, { size: 12.5 });
    p.sub('i', 'f', xf - 14, 150, { align: 'right', col: FIELD, size: 13 });
    p.text(M.i.toFixed(2) + ' A', xf - 14, 172, { align: 'right', bold: true, size: 14, col: FIELD });
  }

  /* ---------- carrier phase shift between legs a and b ---------- */
  function drawPWM(p, M) {
    if (!p.begin()) return;
    var x0 = 70, x1 = p.W - 14, N = 3, n = 720, U0 = M.hf - N, b = M.beta / TAU, i, k;
    var X = function (u) { return x0 + (u - U0) / N * (x1 - x0); };
    p.text('Carrier phase shift between legs a and b', 14, 14, { align: 'left', bold: true, size: 13.5, col: p.ink });
    p.text('thin: carriers, thick: references, three periods at ' + (C.fs / 1000) + ' kHz', x1, 14, { align: 'right', size: 12 });
    // carriers and references
    var Yc = function (v) { return 92 - v * 50; };
    p.line([[x0, Yc(0)], [x1, Yc(0)]], p.soft, 1, 0.5);
    for (k = 0; k < 2; k++) {
      var c = [];
      for (i = 0; i <= n; i++) { var uu = U0 + N * i / n; c.push([X(uu), Yc(M.car(k, uu))]); }
      p.line(c, PH[k], 1.3, 0.8); p.line([[x0, Yc(M.ref(k))], [x1, Yc(M.ref(k))]], PH[k], 2.4);
    }
    // phase shift between the carrier peaks
    var pk = Math.ceil(U0 + 0.15), yb = 34;
    p.line([[X(pk), yb], [X(pk), Yc(1)]], p.soft, 1, 0.6); p.line([[X(pk + b), yb], [X(pk + b), Yc(1)]], p.soft, 1, 0.6);
    if (b > 0.02) p.line([[X(pk), yb], [X(pk + b), yb]], p.ink, 1.4);
    p.text('β = ' + Math.round(M.beta * 180 / PI) + '°', X(pk + b) + 8, yb, { align: 'left', size: 12.5, col: p.ink });
    // gate signals and the voltage between the legs
    function trace(f, y0, h, col, w) {
      var pts = [], last = f(U0);
      pts.push([x0, y0 - h * last]);
      for (i = 1; i <= n; i++) { var uu = U0 + N * i / n, v = f(uu); if (v !== last) { pts.push([X(uu), y0 - h * last], [X(uu), y0 - h * v]); last = v; } }
      pts.push([x1, y0 - h * last]); p.line(pts, col, w);
    }
    trace(function (uu) { return M.gate(0, uu); }, 176, 20, PH[0], 1.8); p.sub('S', 'a', x0 - 8, 166, { align: 'right', col: PH[0], size: 13 });
    trace(function (uu) { return M.gate(1, uu); }, 210, 20, PH[1], 1.8); p.sub('S', 'b', x0 - 8, 200, { align: 'right', col: PH[1], size: 13 });
    p.line([[x0, 256], [x1, 256]], p.soft, 1, 0.5);
    trace(function (uu) { return M.gate(0, uu) - M.gate(1, uu); }, 256, 22, HF, 2);
    p.sub('v', 'ab', x0 - 8, 256, { align: 'right', col: HF, size: 13 });
  }

  /* ---------- machine cross-section ---------- */
  function drawMachine(p, M) {
    if (!p.begin()) return;
    var g = p.g, cx = p.W / 2, cy = p.H / 2, Ro = 156, Rb = 112, af = clamp(M.i / 5, 0, 1), th = M.th, i, s, k;

    // stator iron with twelve open slots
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
      // conductor: colour is the phase, fill and symbol show the induced voltage
      var x = cx + 131 * ca, y = cy - 131 * sa, e = M.i * Math.cos(th - al) / 5 * (M.rpm / 600), col = PH[seq[i][0]], q = clamp(Math.abs(e), 0, 1);
      g.fillStyle = p.bg; g.strokeStyle = col; g.lineWidth = 1.8; g.beginPath(); g.arc(x, y, 8, 0, TAU); g.fill();
      g.globalAlpha = 0.7 * q; g.fillStyle = col; g.fill(); g.globalAlpha = 1; g.stroke();
      if (q > 0.05) { if (e > 0) p.dot(x, y, 1.6 + 2 * q, p.ink); else { var c = 2 + 3 * q; p.line([[x - c, y - c], [x + c, y + c]], p.ink, 1.6); p.line([[x - c, y + c], [x + c, y - c]], p.ink, 1.6); } }
      if (i % 2 === 0) p.text((seq[i][1] < 0 ? '−' : '') + 'abc'[seq[i][0]], cx + 169 * Math.cos(al + 0.26), cy - 165 * Math.sin(al + 0.26), { size: 12, col: col, bold: true });
    }

    g.save(); g.translate(cx, cy); g.rotate(-th);
    // flux paths, fixed to the rotor: across the rotor, through the gap and around the stator yoke
    g.globalAlpha = 0.85 * af; g.strokeStyle = FIELD; g.lineWidth = 1.5; g.setLineDash([7, 5]);
    for (s = -1; s <= 1; s += 2) for (k = 0; k < 2; k++) {
      var d = 0.22 + k * 0.28, ry = 150 - k * 5, yi = s * (10 + k * 12);
      g.beginPath(); g.moveTo(-70, yi); g.lineTo(70, yi); g.lineTo(100 * Math.cos(d), s * 100 * Math.sin(d));
      g.lineTo(ry * Math.cos(d), s * ry * Math.sin(d)); g.arc(0, 0, ry, s * d, s * (PI - d), s < 0);
      g.lineTo(-100 * Math.cos(d), s * 100 * Math.sin(d)); g.closePath(); g.stroke();
    }
    g.setLineDash([]); g.globalAlpha = 1;

    // salient-pole rotor: core, pole bodies and pole shoes in one outline
    var ac = Math.atan2(24, 39.2);
    g.beginPath(); g.moveTo(39.2, -24);
    g.lineTo(78, -24); g.lineTo(78, -52); g.lineTo(84.4, -60.4); g.arc(0, 0, 104, -0.62, 0.62); g.lineTo(78, 52); g.lineTo(78, 24); g.lineTo(39.2, 24);
    g.arc(0, 0, 46, ac, PI - ac);
    g.lineTo(-78, 24); g.lineTo(-78, 52); g.lineTo(-84.4, 60.4); g.arc(0, 0, 104, PI - 0.62, PI + 0.62); g.lineTo(-78, -52); g.lineTo(-78, -24); g.lineTo(-39.2, -24);
    g.arc(0, 0, 46, PI + ac, TAU - ac); g.closePath();
    g.fillStyle = p.face; g.fill(); g.strokeStyle = p.soft; g.lineWidth = 1.2; g.stroke();
    // flux inside the iron, over the fill
    g.globalAlpha = 0.85 * af; g.strokeStyle = FIELD; g.lineWidth = 1.5; g.setLineDash([7, 5]);
    for (s = -1; s <= 1; s += 2) for (k = 0; k < 2; k++) { g.beginPath(); g.moveTo(-96, s * (10 + k * 12)); g.lineTo(96, s * (10 + k * 12)); g.stroke(); }
    g.setLineDash([]); g.globalAlpha = 1;
    // field coils around each pole body: dot above, cross below, so that the right pole is north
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
  function drawPlot(p, M, kind) {
    if (!p.begin()) return;
    var x0 = 44, x1 = p.W - 12, y0 = 34, y1 = p.H - 26, i, Y;
    function axis(lo, hi, step) {
      var F = function (v) { return y1 - (v - lo) / (hi - lo) * (y1 - y0); };
      for (var v = lo; v <= hi + 1e-9; v += step) { p.line([[x0, F(v)], [x1, F(v)]], p.soft, 1, v === 0 ? 0.7 : 0.22); p.text(String(v), x0 - 8, F(v), { align: 'right', size: 11.5 }); }
      return F;
    }
    function title(s) { p.text(s, x0, 14, { align: 'left', bold: true, size: 13.5, col: p.ink }); }
    if (kind === 'hf') {
      title('Link voltage and currents'); Y = axis(-150, 150, 50);
      var n = 240, v = [], a = [], b = [];
      for (i = 0; i <= n; i++) {
        var ph = M.hf + 2 * i / n - 2, x = x0 + (x1 - x0) * i / n;
        v.push([x, Y(M.V1 * Math.cos(TAU * ph))]); a.push([x, Y(10 * M.I1 * Math.cos(TAU * ph))]); b.push([x, Y(10 * M.I2 * Math.sin(TAU * ph))]);
      }
      p.line(v, p.soft, 1.6); p.line(a, HF, 2.2); p.line(b, FIELD, 2.2);
      p.text('two cycles at 60 kHz', x1, p.H - 10, { align: 'right', size: 11.5 });
      var w = p.sub('v', '1', x0, p.H - 10, { align: 'left', col: p.soft, size: 12 }) + 8;
      w += p.sub('10 i', '1', x0 + w, p.H - 10, { align: 'left', col: HF, size: 12 }) + 8;
      p.sub('10 i', '2', x0 + w, p.H - 10, { align: 'left', col: FIELD, size: 12 });
      return;
    }
    var T = M.t, X = function (t) { return x1 - (T - t) / SPAN * (x1 - x0); };
    if (kind === 'field') {
      title('Field current (A)'); Y = axis(0, 8, 2);
      p.g.setLineDash([5, 5]); p.line([[x0, Y(M.set)], [x1, Y(M.set)]], p.ink, 1.3, 0.6); p.g.setLineDash([]);
      p.line(M.hist.map(function (h) { return [X(h[0]), Y(clamp(h[1], 0, 8))]; }), FIELD, 2.4);
      if (M.limited) p.text('phase-shift limit reached', x1, 14, { align: 'right', size: 12, col: PH[0] });
    } else {
      title('No-load stator voltages (V)'); Y = axis(-80, 80, 40);
      for (i = 0; i < 3; i++) p.line(M.hist.map(function (h) { return [X(h[0]), Y(clamp(h[2 + i], -80, 80))]; }), PH[i], 2);
    }
    p.text('last ' + SPAN * 1000 + ' ms', x1, p.H - 10, { align: 'right', size: 11.5 });
  }

  /* ---------- mounting ---------- */
  function el(tag, cls, parent, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; if (parent) parent.appendChild(e); return e; }
  function canvas(parent, W, H, label) { var c = el('canvas', '', parent); c.setAttribute('role', 'img'); c.setAttribute('aria-label', label); return new Pen(c, W, H); }

  function mount(root) {
    if (root.dataset.ready) return; root.dataset.ready = '1'; root.classList.add('anim');
    var M = new Model(), draws = [], only = root.dataset.view === 'machine', playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, visible = true, last = 0;
    if (only || !playing) for (var w = 0; w < 400; w++) M.step(0.02);
    function add(box, W, H, label, fn, arg) { var p = canvas(box, W, H, label); draws.push(function () { fn(p, M, arg); }); }
    var machineLabel = 'Cross-section of a two-pole salient-pole synchronous machine with field coils on the rotor and a three-phase stator winding';
    if (only) { add(root, 350, 340, machineLabel, drawMachine); }
    else {
      var scene = el('div', 'anim-scene', root);
      add(el('div', 'anim-panel', scene), 760, 300, 'Circuit: three-phase inverter feeding the stator, with a series-series wireless link between terminals a and b, a diode rectifier and the field winding', drawCircuit);
      add(el('div', 'anim-panel', el('div', 'anim-scene', root)), 760, 280, 'Carriers, references and gate signals of legs a and b, and the voltage between them', drawPWM);
      var row = el('div', 'anim-row', root);
      add(el('div', 'anim-panel', row), 350, 340, machineLabel, drawMachine);
      var ctl = el('div', 'anim-controls', row);
      var out = {};
      var slider = function (key, label, min, max, st, fmt) {
        var l = el('label', '', ctl), top = el('span', 'anim-label', l, label); out[key] = el('output', '', top);
        var r = el('input', '', l); r.type = 'range'; r.min = min; r.max = max; r.step = st; r.value = key === 'beta' ? M.beta * 180 / PI : M[key];
        r.setAttribute('aria-label', label);
        r.addEventListener('input', function () { M[key] = key === 'beta' ? r.value * PI / 180 : +r.value; M.link(); paint(); });
        out[key].update = function () { out[key].textContent = fmt(); r.value = key === 'beta' ? M.beta * 180 / PI : M[key]; if (key === 'beta') r.disabled = M.auto; };
      };
      slider('set', 'Field current reference', 0, 6, 0.1, function () { return M.set.toFixed(1) + ' A'; });
      slider('m', 'Motor modulation index', 0, 1, 0.01, function () { return M.m.toFixed(2); });
      slider('k', 'Coil coupling', 0.14, 0.32, 0.01, function () { return M.k.toFixed(2); });
      slider('rpm', 'Rotor speed', 0, 1200, 10, function () { return M.rpm + ' rpm'; });
      var tog = el('label', 'anim-check', ctl), box = el('input', '', tog); box.type = 'checkbox'; box.checked = M.auto; el('span', '', tog, 'Adapt the carrier phase shift automatically');
      box.addEventListener('change', function () { M.auto = box.checked; M.link(); paint(); });
      slider('beta', 'Carrier phase shift', 0, 180, 1, function () { return Math.round(M.beta * 180 / PI) + '°'; });
      var bar = el('div', 'anim-buttons', ctl), btn = el('button', 'anim-play', bar); btn.type = 'button';
      btn.addEventListener('click', function () { playing = !playing; sync(); if (playing) kick(); });
      var rst = el('button', 'anim-reset', bar, 'Reset'); rst.type = 'button';
      rst.addEventListener('click', function () { Model.call(M); box.checked = M.auto; paint(); });
      var plots = el('div', 'anim-plots', root);
      add(el('div', 'anim-panel', plots), 330, 200, 'Plot of link voltage and currents', drawPlot, 'hf');
      add(el('div', 'anim-panel', plots), 330, 200, 'Plot of field current over time', drawPlot, 'field');
      add(el('div', 'anim-panel', plots), 330, 200, 'Plot of no-load stator voltages over time', drawPlot, 'emf');
      draws.push(function () { for (var k in out) out[k].update(); });
      var sync = function () { btn.textContent = playing ? 'Pause' : 'Play'; }; sync();
    }
    function paint() { for (var i = 0; i < draws.length; i++) draws[i](); }
    function frame(now) {
      if (!playing || !visible) { last = 0; return; }
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now;
      M.step(dt); paint(); requestAnimationFrame(frame);
    }
    function kick() { last = 0; requestAnimationFrame(frame); }
    new IntersectionObserver(function (es) { var v = es[0].isIntersecting; if (v && !visible) { visible = true; kick(); } else visible = v; }).observe(root);
    new ResizeObserver(paint).observe(root);
    new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme'] });
    paint(); if (playing) kick();
    root.model = M;
  }
  function init() { document.querySelectorAll('[data-animation="field-excitation"]').forEach(mount); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
