// Los 5 fondos de la bambalina, con relieve por niveles.
// Cada adorno se dibuja en mm (centro del aro en 0,0) y se reparte en alturas:
//   base · mid · high (ver DIM en ornament.js). El nombre queda por encima de todo.
// "groove" baja una zona hasta la base (tallado) y "hole" la cala de lado a lado.
// "inside" se recorta al aro; "outside" puede romper el borde y sobresalir de la silueta.
// El nombre ocupa la franja central de borde a borde; los adornos viven arriba y abajo.
// Con el nombre a 25° la escena se gira con él, pero lo que tiene peso (árboles,
// muñeco, guirnaldas) se mantiene vertical.
import { P, union, diff, inter, offset, miter, stroke, circle, ellipse, star, rect, transform, SCALE } from './poly.js';

const D = Math.PI / 180;
const pol = (a, r) => [Math.cos(a * D) * r, Math.sin(a * D) * r];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const KEYS = ['base', 'mid', 'high', 'groove', 'hole'];
const L = () => ({ base: [], mid: [], high: [], groove: [], hole: [] });
function put(dst, src) {
  for (const k of KEYS) if (src[k] && src[k].length) dst[k].push(src[k]);
  return dst;
}
function flat(x, out = []) {
  if (!x || !x.length) return out;
  if (x[0] && x[0].X !== undefined) {
    if (x.length > 2) out.push(x);
    return out;
  }
  for (const y of x) flat(y, out);
  return out;
}
// Polígono dibujado a mano, siempre antihorario (así nunca se cancela al unirlo).
function S(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return P(a < 0 ? [...pts].reverse() : pts);
}
// Mueve, gira, escala o refleja caminos de Clipper (x, y en mm).
function xform(paths, { x = 0, y = 0, rot = 0, s = 1, flip = false } = {}) {
  const c = Math.cos(rot), sn = Math.sin(rot);
  return flat(paths).map((p) => {
    const q = p.map(({ X, Y }) => {
      const px = (flip ? -X : X) * s, py = Y * s;
      return { X: Math.round(px * c - py * sn + x * SCALE), Y: Math.round(px * sn + py * c + y * SCALE) };
    });
    return flip ? q.reverse() : q;
  });
}
function xg(g, o) {
  const out = L();
  for (const k of KEYS) out[k] = g[k] && g[k].length ? xform(union(g[k]), o) : [];
  return out;
}
// Gira todo un grupo alrededor del centro del aro (con mirror, primero lo refleja).
const turn = (g, deg, mirror = false) => (deg ? xg(g, { rot: deg * D, flip: mirror }) : g);
const spin = (deg) => (x, y) => {
  const c = Math.cos(deg * D), s = Math.sin(deg * D);
  return [x * c - y * s, x * s + y * c];
};
const finish = (inside, outside) => ({
  inside,
  outside,
  holes: [...flat(inside.hole), ...flat(outside.hole)],
  grooves: [...flat(inside.groove), ...flat(outside.groove)],
});

const poly = (n, cx, cy, r, rot = 0) => {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return P(pts);
};
const dot = (x, y, r) => P(circle(x, y, r, Math.max(16, Math.round(r * 14))));
// Posición sobre el aro (push negativo: hacia adentro).
const onRim = (ctx, ang, push = -2.5) => pol(ang, ctx.R + push);

// Trazo de ancho variable a lo largo de una polilínea. w(t) con t de 0 a 1.
export function ribbon(pts, w0, w1) {
  const wf = typeof w0 === 'function' ? w0 : (t) => lerp(w0, w1, t);
  const left = [], right = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    const w = wf(i / (pts.length - 1)) / 2;
    left.push([pts[i][0] - ty * w, pts[i][1] + tx * w]);
    right.push([pts[i][0] + ty * w, pts[i][1] - tx * w]);
  }
  // remate redondo para que no queden puntas frágiles
  const caps = [pts[0], pts[pts.length - 1]].map((p, i) => dot(p[0], p[1], wf(i) / 2));
  return union(S([...left, ...right.reverse()]), caps);
}
export const bez = (p0, p1, p2, p3, n = 40) => {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, m = 1 - t;
    out.push([
      m * m * m * p0[0] + 3 * m * m * t * p1[0] + 3 * m * t * t * p2[0] + t * t * t * p3[0],
      m * m * m * p0[1] + 3 * m * m * t * p1[1] + 3 * m * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
};
// Termina una polilínea en un rizo (espiral) tangente. dir 1 gira a la izquierda.
function curl(pts, r, turns = 1.1, dir = 1, shrink = 0.62, n = 36) {
  const [ex, ey] = pts[pts.length - 1], [px, py] = pts[pts.length - 2];
  let dx = ex - px, dy = ey - py;
  const l = Math.hypot(dx, dy) || 1;
  dx /= l; dy /= l;
  const cx = ex - dy * r * dir, cy = ey + dx * r * dir;
  const a0 = Math.atan2(ey - cy, ex - cx);
  const out = [...pts];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const a = a0 + dir * t * turns * Math.PI * 2;
    const rr = r * (1 - shrink * t);
    out.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return out;
}
// Arco de circunferencia (grados).
const arc = (cx, cy, r, a0, a1, n = 30) => Array.from({ length: n + 1 }, (_, i) => {
  const a = lerp(a0, a1, i / n) * D;
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
});
// Remolino caligráfico: grueso en el centro, fino en las puntas.
const swirl = (pts, w = 1.9) => ribbon(pts, (t) => Math.max(1.05, w * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.15)))));

// Ráfaga de viento: una línea ondulada que nace en el aro y termina en un rizo.
function gust({ from, to, y0, amp = 1.6, curlR = 4.2, turns = 1.15, dir = 1, w = 1.9, phase = 0 }) {
  const pts = [];
  for (let i = 0; i <= 46; i++) {
    const t = i / 46;
    pts.push([lerp(from, to, t), y0 + amp * Math.sin(t * Math.PI * 1.6 + phase) * (1 - t * 0.4)]);
  }
  const sgn = Math.sign(to - from);
  const all = curl(pts, curlR, turns, dir * sgn, 0.62, 40);
  const k = 46 / (all.length - 1);
  return ribbon(all, (t) => (t < k ? w : lerp(w, w * 0.62, (t - k) / (1 - k))));
}

// ---------- copos de nieve: altos, con el centro tallado ----------
function flake(cx, cy, r, aim, kind = 'royal') {
  const w = clamp(r * 0.12, 1.1, 1.9);
  const lines = [], body = [], groove = [];
  const at = (a, t) => [cx + Math.cos(a) * r * t, cy + Math.sin(a) * r * t];
  const branch = (a, t, len, ang = 52) => {
    const [bx, by] = at(a, t);
    for (const s of [-1, 1]) {
      const b = a + s * ang * D;
      lines.push([[bx, by], [bx + Math.cos(b) * r * len, by + Math.sin(b) * r * len]]);
    }
  };
  const B = {
    royal: [[0.36, 0.3], [0.6, 0.26], [0.8, 0.16]],
    crystal: [[0.64, 0.25, 62], [0.84, 0.15, 62]],
    plume: [[0.42, 0.2, 38], [0.6, 0.3, 38], [0.8, 0.2, 38]],
    mini: [[0.5, 0.3]],
  }[kind];
  const rot = aim * D;
  for (let k = 0; k < 6; k++) {
    const a = rot + (k * Math.PI) / 3;
    lines.push([[cx, cy], at(a, 1)]);
    for (const [t, len, ang] of B) branch(a, t, len, ang);
    if (kind === 'royal') {
      const [tx, ty] = at(a, 0.93);
      body.push(S(transform([[0, -1], [1.8, 0], [0, 1], [-1.8, 0]].map(([x, y]) => [x * r * 0.085, y * r * 0.085]), { x: tx, y: ty, rot: a })));
    }
  }
  if (kind === 'royal') {
    body.push(poly(6, cx, cy, r * 0.3, rot));
    if (r >= 9) groove.push(diff(poly(6, cx, cy, r * 0.22, rot + Math.PI / 6), poly(6, cx, cy, r * 0.14, rot + Math.PI / 6)));
  }
  if (kind === 'crystal') {
    body.push(poly(6, cx, cy, r * 0.46, rot));
    if (r >= 8) groove.push(diff(poly(6, cx, cy, r * 0.35, rot), poly(6, cx, cy, r * 0.26, rot)));
  }
  if (kind === 'plume') body.push(poly(6, cx, cy, r * 0.22, rot + Math.PI / 6));
  if (kind === 'mini') body.push(poly(6, cx, cy, r * 0.24, rot));
  return { high: union(stroke(lines, w), body), groove: union(groove) };
}

// ---------- estrellas ----------
// Estrella de 5 puntas alta, con su contorno interior tallado y un halo más bajo.
function star5(cx, cy, ro, aim = 90, halo = 0) {
  const s = P(star(cx, cy, ro, ro * (ro < 5.5 ? 0.52 : 0.46), 5, aim * D));
  const out = { high: s };
  if (halo) out.mid = offset(s, halo, miter);
  if (ro >= 5.5) {
    const a = P(star(cx, cy, ro * 0.56, ro * 0.56 * 0.46, 5, aim * D));
    out.groove = diff(offset(a, 0.38, miter), offset(a, -0.38, miter));
  }
  return out;
}
const sparkle = (cx, cy, ro, aim = 90) => ({
  high: union(P(star(cx, cy, ro, Math.max(ro * 0.3, 0.95), 4, aim * D)), P(star(cx, cy, ro * 0.55, Math.max(ro * 0.26, 0.8), 4, (aim + 45) * D))),
});
// Rama de pino: tallo con agujas largas inclinadas hacia la punta.
function bough(pts, { needle = 4.2, w = 1.15, gap = 1.45, ang = 42, stem = 1.7, lvl = 'base', tip = false } = {}) {
  const even = [pts[0]];
  let left = gap;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const seg = Math.hypot(bx - ax, by - ay);
    let pos = 0;
    while (seg - pos >= left) {
      pos += left;
      even.push([lerp(ax, bx, pos / seg), lerp(ay, by, pos / seg)]);
      left = gap;
    }
    left -= seg - pos;
  }
  const needles = [];
  for (let i = 1; i < even.length; i++) {
    const [ax, ay] = even[i - 1], [bx, by] = even[Math.min(even.length - 1, i + 1)];
    const a = Math.atan2(by - ay, bx - ax);
    const t = i / (even.length - 1);
    const l = tip ? needle * (1 - 0.6 * t) : needle * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.95)));
    const [px, py] = even[i];
    for (const s of [-1, 1]) {
      const b = a + s * ang * D;
      needles.push([[px, py], [px + Math.cos(b) * l, py + Math.sin(b) * l]]);
    }
  }
  const out = { mid: stroke([pts], stem) };
  out[lvl] = lvl === 'mid' ? union(out.mid, stroke(needles, w)) : stroke(needles, w);
  return out;
}
// Bola de Navidad con su tapita y un brillo tallado.
function bauble(cx, cy, r) {
  return {
    high: union(dot(cx, cy, r), P(rect(cx - r * 0.38, cy + r * 0.82, cx + r * 0.38, cy + r * 1.22))),
    groove: stroke([arc(cx, cy, r * 0.62, 105, 165, 10)], 0.7),
  };
}

// ---------- Santa en su trineo y sus renos (silueta en relieve alto) ----------
function reindeer() {
  const sh = [];
  sh.push(S(ellipse(0, 0, 4.4, 2.0, 6 * D, 40)));
  sh.push(stroke([[[2.4, 0.7], [4.2, 2.5], [5.3, 3.6]]], 2.0));
  sh.push(S(ellipse(6.1, 3.8, 1.8, 1.0, -16 * D, 28)));
  sh.push(S([[4.9, 4.4], [3.9, 5.3], [5.3, 4.9]]));
  sh.push(stroke([
    [[5.3, 4.5], [4.8, 6.1], [3.7, 7.5]], [[4.8, 6.1], [5.8, 7.4]], [[4.2, 6.9], [3.2, 6.6]],
  ], 0.95));
  sh.push(stroke([
    [[2.6, -1.0], [4.4, -2.7], [6.3, -2.6]], [[1.7, -1.4], [3.1, -3.4], [4.8, -4.0]],
    [[-2.8, -1.0], [-5.0, -2.3], [-7.3, -1.9]], [[-2.0, -1.5], [-3.8, -3.3], [-6.0, -3.9]],
  ], 1.05));
  sh.push(S(ellipse(-4.6, 0.9, 1.1, 0.6, 35 * D, 16)));
  return union(sh);
}
// Trineo con Santa, por capas: el trineo a media altura y Santa con su saco
// en alto, asomándose por encima del borde. El cinturón, la barba, el borde del
// gorro y la voluta del trineo van tallados para que se lean al imprimir.
function sleigh() {
  const out = L();
  // patín con su rizo delantero y dos soportes
  const run = curl([[-15.5, 0], [-6, 0], [0.6, 0]], 1.8, 0.8, 1, 0.3, 20);
  out.mid.push(stroke([run], 1.25));
  out.mid.push(stroke([[[-12.0, 0], [-12.0, 2.4]], [[-4.4, 0], [-4.4, 2.4]]], 1.2));
  // caja del trineo: respaldo alto atrás, borde bajo en el medio y proa curva
  const body = S([
    ...bez([-15.6, 9.6], [-16.4, 6.0], [-16.0, 3.4], [-14.6, 1.8], 10),
    ...bez([-14.6, 1.8], [-10, 1.6], [-5, 1.6], [-2.2, 1.9], 10).slice(1),
    ...bez([-2.2, 1.9], [0.6, 2.2], [1.8, 4.4], [1.2, 6.6], 10).slice(1),
    ...bez([1.2, 6.6], [0.8, 7.4], [-0.4, 7.4], [-0.6, 6.4], 6).slice(1),
    ...bez([-0.6, 6.4], [-1.6, 5.0], [-5, 4.6], [-9.6, 4.8], 10).slice(1),
    ...bez([-9.6, 4.8], [-12.0, 5.2], [-12.8, 8.0], [-13.6, 9.8], 10).slice(1),
  ]);
  out.mid.push(body);
  out.groove.push(inter(stroke([bez([-14.2, 7.4], [-13.4, 3.4], [-7.4, 3.6], [-2.4, 3.4], 20)], 0.7), offset(body, -0.55)));
  // Santa
  const torso = P(ellipse(-7.0, 7.0, 3.1, 3.5, 0, 40));
  const head = dot(-6.3, 11.4, 1.85);
  const hat = S([[-8.2, 12.5], [-4.5, 12.8], [-6.6, 15.2], [-9.0, 15.9], [-10.0, 15.4]]);
  const pom = dot(-10.2, 15.0, 1.05);
  const arm = union(stroke([[[-5.6, 8.4], [-2.0, 7.9]]], 1.5), dot(-1.9, 7.9, 1.0));
  // saco de regalos detrás, con su amarre
  const sack = union(dot(-12.2, 8.6, 2.9), S([[-13.1, 10.9], [-11.7, 11.1], [-11.4, 12.4], [-13.4, 12.2]]));
  out.high.push(diff(union(torso, head, hat, pom, arm, sack), body));
  const cut = (pts, w, inside) => out.groove.push(inter(stroke([pts], w), offset(inside, -0.4)));
  cut([[-10.5, 6.7], [-3.6, 6.9]], 0.75, torso); // cinturón
  cut(arc(-6.3, 11.4, 1.95, 195, 345, 14), 0.65, union(torso, head)); // barba
  cut([[-8.8, 12.6], [-4.2, 12.9]], 0.7, union(hat, head)); // borde del gorro
  cut([[-13.8, 10.7], [-10.9, 11.0]], 0.65, sack); // amarre del saco
  return out;
}
// Trineo + un reno + arneses, en coordenadas locales (mirando a la derecha).
function santaGroup() {
  const out = sleigh();
  const r1 = [11.2, 4.8];
  out.high.push(xform(reindeer(), { x: r1[0], y: r1[1] }));
  out.mid.push(stroke([
    [[-0.8, 4.0], [r1[0] + 2.8, r1[1] + 0.2]],
    [[-2.6, 7.6], [r1[0] + 4.6, r1[1] + 2.6]],
  ], 1.1));
  return out;
}
// Pino de tres pisos con las puntas de las ramas nevadas.
function pine(cx, by, h, w, snow = false) {
  const parts = [P(rect(cx - w * 0.08, by - 0.8, cx + w * 0.08, by + h * 0.22))];
  const caps = [];
  for (let i = 0; i < 3; i++) {
    const base = by + h * 0.16 + i * h * 0.25;
    const hw = (w / 2) * (1 - i * 0.24);
    const apex = i === 2 ? by + h : base + h * 0.42;
    parts.push(S([[cx - hw, base], [cx - hw * 0.35, base + h * 0.07], [cx, base + h * 0.035], [cx + hw * 0.35, base + h * 0.07], [cx + hw, base], [cx, apex]]));
    if (snow) {
      const top = apex, sh = (apex - base) * 0.42;
      caps.push(S([[cx - hw * 0.42, top - sh], [cx - hw * 0.14, top - sh * 0.78], [cx, top - sh * 0.92], [cx + hw * 0.16, top - sh * 0.74], [cx + hw * 0.42, top - sh], [cx, top]]));
    }
  }
  return { tree: union(parts), snow: union(caps) };
}
function cabin(cx, by, s) {
  const out = L();
  const w = 9 * s, h = 6.2 * s;
  out.mid.push(P(rect(cx - w / 2, by, cx + w / 2, by + h)));
  out.high.push(S([[cx - w / 2 - 1.6 * s, by + h - 0.4 * s], [cx + w / 2 + 1.6 * s, by + h - 0.4 * s], [cx + w / 2 - 0.4 * s, by + h + 4.6 * s], [cx - w / 2 + 0.4 * s, by + h + 4.6 * s]]));
  const chx = cx + w * 0.26;
  out.mid.push(P(rect(chx - 0.9 * s, by + h + 2.0 * s, chx + 0.9 * s, by + h + 6.4 * s)));
  out.hole.push(P(rect(cx - w * 0.36, by + h * 0.36, cx - w * 0.36 + 2.6 * s, by + h * 0.36 + 2.4 * s)));
  out.groove.push(P(rect(cx + w * 0.08, by, cx + w * 0.08 + 2.6 * s, by + h * 0.62)));
  return out;
}

// ---------- muñeco de nieve ----------
// Origen en la base del muñeco; mide ~28 mm de alto con el sombrero.
function snowman() {
  const out = L();
  const yB = 7.0, rB = 7.4, rH = 4.9, yH = yB + rB + rH - 1.6;
  out.mid.push(dot(0, yB, rB), dot(0, yH, rH));
  const top = yH + rH;
  // sombrero de copa con cinta tallada y una hojita de acebo
  out.high.push(P(rect(-5.7, top - 1.2, 5.7, top + 0.2)), S([[-3.7, top], [3.7, top], [3.4, top + 5.4], [-3.4, top + 5.4]]));
  out.groove.push(P(rect(-3.6, top + 0.9, 3.6, top + 1.8)));
  out.high.push(S(ellipse(4.3, top + 1.6, 1.6, 0.8, 25 * D, 16)), dot(3.2, top + 1.3, 0.95));
  // zanahoria
  out.high.push(S([[0.3, yH + 0.4], [6.2, yH - 0.6], [0.3, yH - 1.1]]));
  // bufanda: vuelta al cuello y punta colgando
  const ny = yB + rB - 0.9;
  out.high.push(ribbon(arc(0, ny + 6.5, 7.6, 238, 302, 16), 2.4, 2.4));
  out.high.push(ribbon(bez([2.6, ny - 0.4], [3.4, ny - 2.6], [5.0, ny - 4.2], [5.6, ny - 6.4], 14), 2.5, 2.2));
  // brazos de ramita: uno saludando
  out.high.push(stroke([
    [[-6.0, yB + 3.4], [-11.0, yB + 7.8]], [[-9.6, yB + 6.6], [-9.9, yB + 9.2]], [[-11.0, yB + 7.8], [-12.9, yB + 8.2]],
    [[6.0, yB + 3.0], [11.4, yB + 1.2]], [[10.1, yB + 1.7], [11.2, yB + 3.7]], [[11.4, yB + 1.2], [12.9, yB + 0.1]],
  ], 1.15));
  // ojos y botones calados, sonrisa tallada
  out.hole.push(dot(-1.6, yH + 1.3, 0.78), dot(1.6, yH + 1.3, 0.78));
  out.hole.push(dot(0, yB + 3.0, 0.85), dot(0, yB - 0.4, 0.85), dot(0, yB - 3.8, 0.85));
  out.groove.push(stroke([arc(0, yH + 0.4, 2.6, 215, 325, 12)], 0.72));
  return out;
}

// ---------- moño, cortinas y acebo ----------
function holly(x, y, len, wid, ang) {
  const up = [[0, 0]], dn = [];
  [0.1, 0.24, 0.38, 0.52, 0.66, 0.8, 0.92].forEach((t, i) => {
    const w = (wid / 2) * Math.sin(Math.PI * Math.min(1, t * 1.05)) * (i % 2 ? 1.12 : 0.68);
    up.push([t * len, w]);
    dn.unshift([t * len, -w]);
  });
  const leaf = S(transform([...up, [len, 0], ...dn], { x, y, rot: ang * D }));
  const vein = stroke([transform([[len * 0.12, 0], [len * 0.84, 0]], { x, y, rot: ang * D })], 0.8);
  return { base: leaf, mid: diff(offset(leaf, -0.25), vein), vein: inter(vein, offset(leaf, -0.6)) };
}
const berry = (x, y, r) => ({ mid: dot(x, y, r), high: dot(x - r * 0.18, y + r * 0.18, r * 0.6) });
// Guirnalda de luces: un cable que cuelga entre dos puntos del aro con bombillos.
function lights(p0, p1, sag, n) {
  const out = L();
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48;
    pts.push([lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t) - sag * 4 * t * (1 - t)]);
  }
  out.base.push(stroke([pts], 1.25));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const j = Math.round(t * 48);
    const [ax, ay] = pts[Math.max(0, j - 1)], [bx, by] = pts[Math.min(48, j + 1)];
    let tx = bx - ax, ty = by - ay;
    const l = Math.hypot(tx, ty);
    tx /= l; ty /= l;
    const nx = ty, ny = -tx;
    const [px, py] = pts[j];
    const tilt = Math.atan2(ny, nx) + (i % 2 ? 0.22 : -0.22);
    const ux = Math.cos(tilt), uy = Math.sin(tilt);
    const at = (d) => [px + ux * d, py + uy * d];
    const [sx, sy] = at(1.3);
    out.high.push(S(transform([[-1.0, -1.15], [1.0, -1.15], [1.0, 1.15], [-1.0, 1.15]], { x: sx, y: sy, rot: tilt + Math.PI / 2 })));
    const [bx2, by2] = at(4.1);
    out.mid.push(P(ellipse(bx2, by2, 2.9, 2.0, tilt, 40)));
    out.high.push(P(ellipse(bx2 - ux * 0.4 + uy * 0.5, by2 - uy * 0.4 - ux * 0.5, 1.2, 0.7, tilt, 24)));
  }
  return out;
}
// Moño que hace de colgante.
function bow(ctx) {
  const yb = ctx.R + 1.6;
  const out = L();
  for (const s of [-1, 1]) {
    const cx = s * 8.6, cy = yb + 3.0, rot = s * 18 * D;
    const hole = P(ellipse(cx + s * 0.9, cy + 0.2, 5.4, 2.5, rot));
    out.mid.push(diff(P(ellipse(cx, cy, 8.8, 5.6, rot)), hole));
    out.high.push(diff(offset(hole, 1.1), hole));
    const tail = [[1.0, yb + 0.8], [17.8, ctx.R - 1.0], [15.0, ctx.R - 3.4], [15.6, ctx.R - 6.6], [0.8, yb - 3.2]].map(([x, y]) => [s * x, y]);
    out.mid.push(S(tail));
  }
  out.high.push(P(ellipse(0, yb + 0.8, 4.3, 4.7)));
  out.hole.push(dot(0, yb + 1.4, 1.6));
  return out;
}
// Cortina (festón) colgando entre dos puntos, con pliegues tallados.
function swag(a, b, sagTop, sagBot, folds = 2) {
  const n = 44, top = [], bot = [];
  const yAt = (t, k) => {
    const y = lerp(a[1], b[1], t);
    return y - lerp(sagTop * 4 * t * (1 - t), sagBot * Math.pow(4 * t * (1 - t), 0.8), k);
  };
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    top.push([lerp(a[0], b[0], t), yAt(t, 0)]);
    bot.push([lerp(a[0], b[0], t), yAt(t, 1)]);
  }
  const body = S([...top, ...bot.reverse()]);
  const lines = [];
  for (let f = 1; f <= folds; f++) {
    const k = f / (folds + 1), pts = [];
    for (let i = 5; i <= n - 5; i++) pts.push([lerp(a[0], b[0], i / n), yAt(i / n, k)]);
    lines.push(pts);
  }
  return { mid: body, groove: inter(stroke(lines, 0.75), offset(body, -0.55)) };
}
// Roseta que recoge la cortina, con su borla.
function rosette(cx, cy, r, tail = 7) {
  const petals = [];
  for (let i = 0; i < 6; i++) petals.push(dot(cx + Math.cos(i * 60 * D) * r * 0.55, cy + Math.sin(i * 60 * D) * r * 0.55, r * 0.46));
  const tassel = ribbon(bez([cx, cy], [cx + 0.6, cy - tail * 0.35], [cx - 0.6, cy - tail * 0.7], [cx, cy - tail], 14), 2.6, 1.6);
  return {
    high: union(petals, dot(cx, cy, r * 0.5)),
    mid: union(tassel, dot(cx, cy - tail - 0.6, 1.7)),
    groove: diff(dot(cx, cy, r * 0.42), dot(cx, cy, r * 0.42 - 0.72)),
  };
}

// ---------- los 5 fondos ----------
export const THEMES = [
  {
    id: 'copos',
    nombre: 'Ventisca de copos',
    corto: 'Copos',
    text: { 0: { y: 0, hmax: 52 }, 25: { y: 0, hmax: 52 } },
    decor(ctx) {
      const inside = L(), outside = L();
      // dos copos grandes arriba, montados sobre el aro y saliéndose del marco
      put(outside, flake(...onRim(ctx, 50, -2.2), 17, 0, 'royal'));
      put(outside, flake(...onRim(ctx, 132, -3.6), 13.5, 0, 'crystal'));
      put(inside, flake(...pol(100, 34.6), 4.4, 10, 'mini'));
      // abajo: ráfagas de viento con rizo y copos que viajan con ellas
      inside.mid.push(gust({ from: -40, to: 3, y0: -21.5, amp: 1.4, curlR: 4.0, dir: 1, w: 1.9, phase: 0.4 }));
      inside.mid.push(gust({ from: 40, to: -8, y0: -29.8, amp: 1.2, curlR: 3.4, dir: -1, w: 1.7, phase: 2.2 }));
      put(outside, flake(...onRim(ctx, 214, -1.2), 10, 8, 'plume'));
      put(outside, flake(...onRim(ctx, 326, -2.0), 8.8, 20, 'royal'));
      put(inside, flake(...pol(238, 32.8), 4.8, 30, 'mini'));
      put(inside, flake(...pol(279, 33.0), 4.3, 0, 'mini'));
      for (const [x, y, r] of [[13, -24.5, 1.5], [-6, -27.6, 1.5], [22, 21.5, 1.4]]) inside.high.push(dot(x, y, r));
      return finish(turn(inside, ctx.rotDeg, true), turn(outside, ctx.rotDeg, true));
    },
  },
  {
    id: 'estrellas',
    nombre: 'Estrella de Navidad',
    corto: 'Estrellas',
    text: { 0: { y: 0, hmax: 52 }, 25: { y: 0, hmax: 52 } },
    decor(ctx) {
      const inside = L(), outside = L();
      // estrella grande saliéndose por arriba a la izquierda
      put(outside, star5(...onRim(ctx, 130, -2.4), 12.5, 104, 1.1));
      // remolinos que nacen de ella y cruzan la parte alta con estrellas
      inside.mid.push(swirl(curl(bez([-13, 27], [-3, 20.5], [6, 35], [16, 28.5], 32), 3.6, 1.05, -1), 2.7));
      inside.mid.push(swirl(curl(bez([-14, 22.5], [-6, 15.8], [4, 17], [9.5, 21.5], 26), 2.8, 1.0, 1), 2.1));
      put(inside, star5(4.2, 32.3, 5.2, 82));
      put(outside, star5(...onRim(ctx, 34, -3.2), 7.6, 98, 0.9));
      put(outside, sparkle(...onRim(ctx, 60, 1.0), 6.0, 90));
      put(inside, sparkle(-6.5, 34.3, 4.4, 90));
      // abajo: dos ramas de pino que nacen detrás de una estrella y se abren bajo el nombre
      for (const sg of [-1, 1]) {
        const stem = bez([sg * 1.5, -34.5], [sg * 9, -33.5], [sg * 17, -29], [sg * 24.5, -21], 30);
        put(inside, bough(stem, { needle: 6.2, w: 1.25, gap: 3.3, ang: 38, stem: 1.8, lvl: 'mid', tip: true }));
      }
      put(outside, star5(0, -ctx.R + 0.4, 9.0, 90, 1.0));
      put(inside, star5(-8.0, -27.4, 4.4, 96));
      put(inside, star5(8.0, -27.4, 4.4, 84));
      put(inside, sparkle(-16.5, -21.5, 3.8, 90));
      put(inside, sparkle(16.5, -21.0, 3.6, 90));
      put(inside, sparkle(-33.0, -12.5, 3.4, 90));
      return finish(turn(inside, ctx.rotDeg), turn(outside, ctx.rotDeg));
    },
  },
  {
    id: 'bosque',
    nombre: 'Santa sobre el bosque',
    corto: 'Bosque',
    text: { 0: { y: 0, hmax: 52 }, 25: { y: 0, hmax: 52 } },
    decor(ctx) {
      const inside = L(), outside = L();
      const a = ctx.rotDeg;
      const R = spin(a);
      // cielo: luna llena con cráteres y Santa cruzándola con sus renos
      const [mx, my] = R(13.5, 23.5);
      const moonD = dot(mx, my, 12.2);
      // con el nombre inclinado, Santa sube menos para no montarse en el aro
      const [gx0, gy0] = a ? [-12.5, 16.5] : R(-1.5, 21.4);
      const sg = xg(santaGroup(), { x: gx0, y: gy0, rot: (a ? 18 : 6) * D, s: 1.2 });
      const santa = union(sg.mid, sg.high);
      outside.base.push(diff(dot(mx, my, 13.8), moonD));
      outside.mid.push(moonD);
      put(outside, sg);
      const craters = [[-5, 4.5, 2.0], [4.5, 6.5, 1.4], [6.5, -1.5, 2.3], [-2, -6.5, 1.5], [-7.5, -3, 1.1]]
        .map(([dx, dy, r]) => diff(dot(mx + dx, my + dy, r), dot(mx + dx, my + dy, r - 0.72)));
      outside.groove.push(diff(union(craters), offset(santa, 0.8)));
      for (const [x, y, r] of [[-28.5, 19.5, 3.4], [-22.5, 29.0, 2.8], [-31.5, 26.5, 2.2], [33.4, 11.5, 2.4]]) {
        const [px, py] = R(x, y);
        put(inside, sparkle(px, py, r + 0.8, 90));
      }
      // bosque: dos colinas, pinos en dos filas y la cabaña
      const back = (x) => -20 + 2.0 * Math.sin(x * 0.075 + 2.1);
      const front = (x) => -27 + 1.8 * Math.sin(x * 0.09 + 0.6) - 0.5 * Math.cos(x * 0.23);
      const band = (f, below) => {
        const top = [];
        for (let x = -48; x <= 48; x += 2) top.push(R(x, f(x)));
        return S([...top, R(48, below), R(-48, below)]);
      };
      inside.base.push(band(back, -70));
      inside.mid.push(band(front, -70));
      const drift = [];
      for (let x = -48; x <= 48; x += 2) drift.push(R(x, front(x)));
      for (let x = 48; x >= -48; x -= 2) drift.push(R(x, front(x) - 1.6));
      inside.high.push(S(drift));
      // ladera en escalones bajo la casa: cada terraza tiene un escalón bajo y una
      // pisada alta, y se curvan un poco más a medida que bajan, como una colina
      const step = (x, k) => front(x) - 1.6 - k * 2.8 - 0.0011 * k * x * x + 0.3 * Math.sin(x * 0.13 + k * 1.7);
      for (let k = 0; k < 4; k++) {
        const tread = [];
        for (let x = -48; x <= 48; x += 2) tread.push(R(x, step(x, k) - 1.0));
        for (let x = 48; x >= -48; x -= 2) tread.push(R(x, step(x, k) - 2.8));
        inside.high.push(S(tread));
      }
      for (const [x, h, w] of [[-25, 8, 6.5], [-15.5, 9.5, 7.5], [12.5, 9, 7], [23, 8, 6.5]]) {
        const [px, py] = R(x, back(x) - 1.0);
        inside.base.push(pine(px, py, h, w).tree);
      }
      for (const [x, h, w] of [[-27.5, 11, 9], [-18.5, 12.5, 10.5], [19.5, 11.5, 9.5]]) {
        const [px, py] = R(x, front(x) - 0.8);
        const p = pine(px, py, h, w, true);
        inside.mid.push(p.tree);
        inside.high.push(p.snow);
      }
      const [cx, cy] = R(1, front(1) - 0.8);
      put(inside, cabin(cx, cy, 0.95));
      // pino gigante que rompe el marco por la derecha
      const [px, py] = R(33.5, front(33.5) - 1.5);
      const g = pine(px, py, 16, 12.5, true);
      outside.mid.push(g.tree);
      outside.high.push(g.snow);
      return finish(inside, outside);
    },
  },
  {
    id: 'muneco',
    nombre: 'Muñeco de nieve',
    corto: 'Muñeco',
    text: { 0: { y: 0.5, hmax: 52 }, 25: { y: 0.5, hmax: 52 } },
    decor(ctx) {
      const inside = L(), outside = L();
      const a = ctx.rotDeg;
      const R = spin(a);
      // remolinos a cada lado del muñeco, sobre una loma de nieve
      const g = L();
      const ground = [];
      for (let x = -48; x <= 48; x += 2) ground.push([x, -33.5 + 1.2 * Math.sin(x * 0.2 + 0.8)]);
      g.base.push(S([...ground, [48, -70], [-48, -70]]));
      for (const sg of [-1, 1]) {
        const main = curl(bez([sg * 8, -34.5], [sg * 16, -35.5], [sg * 26, -31], [sg * 28.5, -21.5], 26), 3.4, 1.15, sg < 0 ? -1 : 1);
        g.mid.push(swirl(main, 2.4));
        const small = curl(bez([sg * 16, -33.6], [sg * 17.5, -28.5], [sg * 15, -24.5], [sg * 11.5, -24.2], 16), 2.2, 1.0, sg < 0 ? 1 : -1);
        g.mid.push(swirl(small, 1.8));
        put(g, flake(sg * 21.8, -24.2, 3.7, 0, 'mini'));
      }
      put(inside, turn(g, a));
      // el muñeco, siempre de pie, saliéndose por abajo
      const [sx, sy] = R(0, -ctx.R - 5.2);
      put(outside, xg(snowman(), { x: sx, y: sy, s: 1.0 }));
      // arriba: guirnalda de copos colgando del aro
      const p0 = pol(133 + a, ctx.Ri + 0.4), p1 = pol(47 + a, ctx.Ri + 0.4);
      const cord = [];
      for (let i = 0; i <= 40; i++) {
        const t = i / 40;
        cord.push([lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t) - 4.2 * 4 * t * (1 - t)]);
      }
      inside.base.push(stroke([cord], 1.2));
      [[0.12, 3.9, 'mini'], [0.31, 4.6, 'mini'], [0.5, 5.4, 'mini'], [0.69, 4.6, 'mini'], [0.88, 3.9, 'mini']].forEach(([t, r, kind], i) => {
        const [x, y] = cord[Math.round(t * 40)];
        put(inside, flake(x, y - 0.4, r, i * 13 + 90, kind));
      });
      put(outside, flake(...onRim(ctx, 152 + a, -1.2), 8.2, 15, 'royal'));
      put(outside, flake(...onRim(ctx, 28 + a, -1.2), 7.4, 40, 'plume'));
      return finish(inside, outside);
    },
  },
  {
    id: 'mono',
    nombre: 'Moño y guirnalda',
    corto: 'Moño',
    hanger: 'bow',
    text: { 0: { y: 0, hmax: 52 }, 25: { y: 0, hmax: 52 } },
    decor(ctx) {
      const inside = L(), outside = L();
      put(outside, bow(ctx));
      // cortinas que nacen del moño y se recogen en el aro con una roseta
      const knot = (s) => [s * 3.2, ctx.R - 2.6];
      const ends = ctx.rotDeg ? { '-1': [168, 12.5, 4.2], 1: [64, 5.5, 2.4] } : { '-1': [146, 10, 3.6], 1: [34, 10, 3.6] };
      for (const s of [-1, 1]) {
        const [ang, sag, top] = ends[s];
        const e = pol(ang, ctx.Ri + 0.6);
        put(outside, swag(knot(s), e, top, sag + top, 2));
        put(outside, rosette(e[0] - s * 0.8, e[1] - 0.6, 3.6, ctx.rotDeg && s > 0 ? 5 : 7.5));
      }
      // acebo sobre el aro: hojas con la vena tallada y racimos de bayas
      const wr = L();
      const Rg = ctx.R - 1.6;
      for (const [a, k, spread] of [[232, 0.8, 48], [270, 1.1, 58], [308, 0.8, 48]]) {
        const c = pol(a, Rg);
        for (const da of [spread, -spread]) {
          const h = holly(c[0], c[1], 15.5 * k, 7.6 * k, a + da);
          wr.base.push(h.base);
          wr.mid.push(h.base);
          wr.groove.push(h.vein);
        }
        const rad = [Math.cos(a * D), Math.sin(a * D)], tan = [-rad[1], rad[0]];
        for (const [u, v, r] of [[1.4, 0, 2.5], [-0.9, -2.2, 2.2], [-0.9, 2.2, 2.2]]) {
          put(wr, berry(c[0] + rad[0] * u + tan[0] * v, c[1] + rad[1] * u + tan[1] * v, r * k));
        }
      }
      put(outside, turn(wr, ctx.rotDeg));
      // luces colgando dentro del aro
      put(inside, ctx.rotDeg
        ? lights(pol(236, ctx.Ri + 0.6), pol(352, ctx.Ri + 0.6), 7.5, 6)
        : lights(pol(212, ctx.Ri + 0.6), pol(328, ctx.Ri + 0.6), 8.5, 6));
      return finish(inside, outside);
    },
  },
];

export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
