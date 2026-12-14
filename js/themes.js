// Los 5 fondos de la bambalina, con relieve por niveles.
// Cada adorno se dibuja en mm (centro del aro en 0,0) y se reparte en tres alturas:
//   base · mid · high (ver DIM en ornament.js). El nombre queda por encima de todo.
// "inside" se recorta al aro; "outside" puede romper el borde y sobresalir de la silueta.
// Con el nombre a 25° los fondos sin "suelo" se giran junto con el nombre; los que
// tienen suelo (bosque, muñeco) se recomponen para dejarle sitio.
import { P, union, diff, inter, offset, miter, stroke, circle, ellipse, star, rect, transform, rotatePaths } from './poly.js';

const D = Math.PI / 180;
const pol = (a, r) => [Math.cos(a * D) * r, Math.sin(a * D) * r];
const lerp = (a, b, t) => a + (b - a) * t;
const L = () => ({ base: [], mid: [], high: [] });
function put(dst, src) {
  for (const k of ['base', 'mid', 'high']) if (src[k]) dst[k].push(src[k]);
  return dst;
}
// Gira todos los niveles de un grupo de adornos alrededor del centro del aro.
// Con mirror, primero se refleja (izquierda <-> derecha) para dejar libre el lado
// hacia el que sube el nombre.
function turn(g, deg, mirror = false) {
  if (!deg) return g;
  const flip = (ps) => (mirror ? ps.map((p) => p.map(({ X, Y }) => ({ X: -X, Y })).reverse()) : ps);
  const out = {};
  for (const k of ['base', 'mid', 'high']) out[k] = (g[k] || []).map((x) => rotatePaths(flip(union(x)), deg * D));
  return out;
}
const poly = (n, cx, cy, r, rot = 0) => {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return P(pts);
};
const dot = (x, y, r) => P(circle(x, y, r, Math.max(16, Math.round(r * 14))));

// Posición de un adorno: apoyado por dentro del aro, o montado sobre el borde.
const inner = (ctx, ang, ext, over = 1.7) => pol(ang, ctx.Ri + over - ext);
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
  return union(P([...left, ...right.reverse()]), caps);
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

// Ráfaga de viento: una línea ondulada que nace en el aro y termina en un rizo.
function gust(ctx, { from, to, y0, amp = 1.6, curl = 4.2, turns = 1.15, dir = 1, w = 1.9, phase = 0 }) {
  const pts = [];
  const xs = from, xe = to;
  const n = 46;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = lerp(xs, xe, t);
    pts.push([x, y0 + amp * Math.sin(t * Math.PI * 1.6 + phase) * (1 - t * 0.4)]);
  }
  // el rizo: espiral que se cierra hacia adentro
  const [ex, ey] = pts[pts.length - 1];
  const sgn = Math.sign(xe - xs);
  const cx = ex, cy = ey + dir * curl;
  const a0 = Math.atan2(ey - cy, ex - cx);
  const m = 40;
  for (let i = 1; i <= m; i++) {
    const t = i / m;
    const a = a0 + sgn * dir * t * turns * Math.PI * 2;
    const r = curl * (1 - 0.62 * t);
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  const total = pts.length - 1;
  return ribbon(pts, (t) => (t < n / total ? w : lerp(w, w * 0.62, (t - n / total) / (1 - n / total))));
}

// ---------- copos de nieve: cuatro diseños distintos ----------
function flake(cx, cy, r, aim, kind = 'royal', wMul = 1) {
  const w = Math.min(1.75, Math.max(1.05, r * 0.12)) * wMul;
  const lines = [], high = [];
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
    fern: [[0.26, 0.22, 46], [0.42, 0.25, 46], [0.58, 0.21, 46], [0.73, 0.15, 46], [0.87, 0.08, 46]],
    crystal: [[0.64, 0.25, 62], [0.84, 0.15, 62]],
    mini: [[0.5, 0.3]],
  }[kind];
  for (let k = 0; k < 6; k++) {
    const a = (aim + k * 60) * D;
    lines.push([[cx, cy], at(a, 1)]);
    for (const [t, len, ang] of B) branch(a, t, len, ang);
    if (kind === 'royal') {
      const [tx, ty] = at(a, 0.92);
      high.push(P(transform([[0, -1], [1.8, 0], [0, 1], [-1.8, 0]].map(([x, y]) => [x * r * 0.085, y * r * 0.085]), { x: tx, y: ty, rot: a })));
      const [mx, my] = at(a, 0.48);
      high.push(dot(mx, my, Math.max(0.75, r * 0.055)));
    }
  }
  const mid = [stroke(lines, w)];
  const rot = aim * D;
  if (kind === 'royal') {
    mid.push(poly(6, cx, cy, r * 0.3, rot));
    high.push(diff(poly(6, cx, cy, r * 0.25, rot + Math.PI / 6), poly(6, cx, cy, r * 0.12, rot)));
  }
  if (kind === 'fern') high.push(diff(poly(6, cx, cy, r * 0.25, rot), poly(6, cx, cy, r * 0.1, rot)));
  if (kind === 'crystal') {
    mid.push(poly(6, cx, cy, r * 0.48, rot));
    high.push(diff(poly(6, cx, cy, r * 0.38, rot), poly(6, cx, cy, r * 0.2, rot + Math.PI / 6)));
  }
  if (kind === 'mini') high.push(poly(6, cx, cy, r * 0.22, rot));
  return { mid: union(mid), high: union(high) };
}

// ---------- estrellas en terrazas: halo bajo, estrella, corazón alto ----------
const stepStar = (cx, cy, ro, aim = 90, inn = 0.56, halo = 0) => {
  const s = P(star(cx, cy, ro, ro * 0.45, 5, aim * D));
  return {
    base: halo ? offset(s, halo, miter) : undefined,
    mid: s,
    high: P(star(cx, cy, ro * inn, ro * inn * 0.45, 5, aim * D)),
  };
};
const sparkle = (cx, cy, ro, aim = 90) => ({
  mid: union(P(star(cx, cy, ro, ro * 0.24, 4, aim * D)), P(star(cx, cy, ro * 0.55, ro * 0.22, 4, (aim + 45) * D))),
  high: P(star(cx, cy, ro * 0.48, ro * 0.14, 4, aim * D)),
});

// Cometa: estrella con tres estelas que se curvan y se funden con el aro.
function comet(ctx, ang, dist, sweep, dir, ro) {
  const out = L();
  for (const k of [-1, 0, 1]) {
    const r0 = dist + k * 4.4, sw = sweep + k * 12, pts = [];
    for (let i = 0; i <= 44; i++) {
      const t = i / 44;
      const th = ang + dir * (4 + t * sw);
      pts.push(pol(th, lerp(r0, ctx.Ri + 1.0, t ** 1.7)));
    }
    out[k ? 'base' : 'mid'].push(ribbon(pts, 2.5 - Math.abs(k) * 0.5, 1.2));
    if (k === 0) [0.3, 0.55, 0.78].forEach((t) => {
      const p = pts[Math.round(t * 44)];
      out.high.push(dot(p[0], p[1], 1.25 - t * 0.4));
    });
  }
  const [x, y] = pol(ang, dist);
  put(out, stepStar(x, y, ro, ang + dir * 90 + 180, 0.56, 1.0));
  return out;
}

function moon(cx, cy, r, aim) {
  const [ox, oy] = pol(aim + 180 + 30, r * 0.55);
  const c = diff(P(circle(cx, cy, r)), P(circle(cx + ox, cy + oy, r * 0.84)));
  return { mid: c, high: offset(c, -0.9) };
}
function heart(cx, cy, size) {
  const shape = (s, dy = 0) => {
    const pts = [];
    for (let i = 0; i < 64; i++) {
      const t = (i / 64) * Math.PI * 2;
      const x = 16 * Math.sin(t) ** 3;
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      pts.push([cx + (x / 17) * s, cy + dy + (y / 17) * s]);
    }
    return P(pts);
  };
  return { mid: shape(size), high: shape(size * 0.55, size * 0.08) };
}
// Pino de tres pisos con las puntas de las ramas nevadas.
function pine(cx, by, h, w, snow = false) {
  const parts = [P(rect(cx - w * 0.08, by - 0.8, cx + w * 0.08, by + h * 0.22))];
  const caps = [];
  for (let i = 0; i < 3; i++) {
    const base = by + h * 0.16 + i * h * 0.25;
    const hw = (w / 2) * (1 - i * 0.24);
    const apex = i === 2 ? by + h : base + h * 0.42;
    parts.push(P([[cx - hw, base], [cx - hw * 0.35, base + h * 0.07], [cx, base + h * 0.035], [cx + hw * 0.35, base + h * 0.07], [cx + hw, base], [cx, apex]]));
    if (snow) {
      // nieve sobre cada piso: una franja en la parte alta del triángulo
      const top = apex, sh = (apex - base) * 0.42;
      caps.push(P([[cx - hw * 0.42, top - sh], [cx - hw * 0.14, top - sh * 0.78], [cx, top - sh * 0.92], [cx + hw * 0.16, top - sh * 0.74], [cx + hw * 0.42, top - sh], [cx, top]]));
    }
  }
  return { tree: union(parts), snow: union(caps) };
}
function holly(x, y, len, wid, ang) {
  const up = [[0, 0]], dn = [];
  [0.1, 0.24, 0.38, 0.52, 0.66, 0.8, 0.92].forEach((t, i) => {
    const w = (wid / 2) * Math.sin(Math.PI * Math.min(1, t * 1.05)) * (i % 2 ? 1.12 : 0.68);
    up.push([t * len, w]);
    dn.unshift([t * len, -w]);
  });
  const leaf = P(transform([...up, [len, 0], ...dn], { x, y, rot: ang * D }));
  const vein = stroke([transform([[len * 0.12, 0], [len * 0.84, 0]], { x, y, rot: ang * D })], 0.8);
  return { base: leaf, mid: diff(offset(leaf, -0.25), vein), vein: inter(vein, offset(leaf, -0.6)) };
}
const berry = (x, y, r) => ({ mid: dot(x, y, r), high: dot(x - r * 0.18, y + r * 0.18, r * 0.6) });
// Ramita de pino: tallo con agujas a los lados.
function sprig(pts, len = 3.2) {
  const needles = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i + 1];
    const a = Math.atan2(by - ay, bx - ax);
    const [px, py] = pts[i];
    const l = len * (0.75 + 0.25 * Math.sin((i / pts.length) * Math.PI));
    for (const s of [-1, 1]) {
      const b = a + s * 58 * D;
      needles.push([[px, py], [px + Math.cos(b) * l, py + Math.sin(b) * l]]);
    }
  }
  return union(stroke([pts], 1.3), stroke(needles, 1.0));
}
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
    const nx = ty, ny = -tx; // normal hacia abajo
    const [px, py] = pts[j];
    const tilt = Math.atan2(ny, nx) + (i % 2 ? 0.22 : -0.22);
    const ux = Math.cos(tilt), uy = Math.sin(tilt);
    const at = (d) => [px + ux * d, py + uy * d];
    const [sx, sy] = at(1.3);
    out.high.push(P(transform([[-1.0, -1.15], [1.0, -1.15], [1.0, 1.15], [-1.0, 1.15]], { x: sx, y: sy, rot: tilt + Math.PI / 2 })));
    const [bx2, by2] = at(4.1);
    out.mid.push(P(ellipse(bx2, by2, 2.9, 2.0, tilt, 40)));
    out.high.push(P(ellipse(bx2 - ux * 0.4 + uy * 0.5, by2 - uy * 0.4 - ux * 0.5, 1.2, 0.7, tilt, 24)));
  }
  return out;
}
function snowman(cx, by, s) {
  const rB = 7.4 * s, rH = 4.8 * s;
  const yB = by + rB, yH = yB + rB + rH - 1.6 * s;
  const out = L();
  out.mid.push(P(circle(cx, yB, rB)), P(circle(cx, yH, rH)));
  const arm = (dir) => {
    const x0 = cx + dir * rB * 0.78, y0 = yB + rB * 0.45;
    return [[[x0, y0], [x0 + dir * 6.6 * s, y0 + 4.9 * s]], [[x0 + dir * 4.5 * s, y0 + 3.4 * s], [x0 + dir * 5.2 * s, y0 + 6.0 * s]]];
  };
  out.mid.push(stroke([...arm(-1), ...arm(1)], 1.15 * s));
  const hy = yH + rH * 0.72;
  out.high.push(P(rect(cx - 5.6 * s, hy - 0.4 * s, cx + 5.6 * s, hy + 1.2 * s)), P(rect(cx - 3.5 * s, hy + 1.0 * s, cx + 3.5 * s, hy + 5.6 * s)));
  out.high.push(P([[cx + rH * 0.5, yH + 0.5 * s], [cx + rH + 3.8 * s, yH - 0.3 * s], [cx + rH * 0.5, yH - 1.2 * s]]));
  // bufanda con la punta al viento
  const sy = yB + rB - 1.2 * s;
  out.high.push(P(rect(cx - rH - 0.6 * s, sy - 1.0 * s, cx + rH + 0.6 * s, sy + 1.5 * s)));
  out.high.push(ribbon(bez([cx - rH + 0.6 * s, sy], [cx - rH - 2.5 * s, sy - 1.5 * s], [cx - rH - 3.2 * s, sy - 3.5 * s], [cx - rH - 5.2 * s, sy - 4.6 * s], 16), 2.2 * s, 1.5 * s));
  out.holes = [
    dot(cx - 1.6 * s, yH + 1.2 * s, 0.8 * s),
    dot(cx + 1.5 * s, yH + 1.2 * s, 0.8 * s),
    dot(cx + 0.3 * s, yB + 2.8 * s, 0.9 * s),
    dot(cx + 0.3 * s, yB - 0.6 * s, 0.9 * s),
    dot(cx + 0.3 * s, yB - 4.0 * s, 0.9 * s),
  ];
  // banda del sombrero y sonrisa en bajo relieve
  out.groove = union(
    P(rect(cx - 3.5 * s, hy + 1.9 * s, cx + 3.5 * s, hy + 2.9 * s)),
    stroke([[[cx - 1.8 * s, yH - 1.6 * s], [cx - 0.6 * s, yH - 2.4 * s], [cx + 0.7 * s, yH - 2.4 * s], [cx + 1.9 * s, yH - 1.6 * s]]], 0.7),
  );
  return out;
}
function gift(cx, by, w, h) {
  const out = L();
  out.mid.push(P(rect(cx - w / 2, by, cx + w / 2, by + h)));
  out.high.push(P(rect(cx - w / 2 - 0.9, by + h - 0.2, cx + w / 2 + 0.9, by + h + 1.9)));
  out.high.push(P(rect(cx - 0.95, by, cx + 0.95, by + h + 1.9)));
  for (const sgn of [-1, 1]) {
    const ex = cx + sgn * 2.4, ey = by + h + 3.3;
    out.high.push(diff(P(ellipse(ex, ey, 2.7, 1.6, sgn * -25 * D, 32)), P(ellipse(ex, ey, 1.4, 0.6, sgn * -25 * D, 24))));
  }
  return out;
}
function cabin(cx, by, s) {
  const out = L();
  const w = 9 * s, h = 6.2 * s;
  out.mid.push(P(rect(cx - w / 2, by, cx + w / 2, by + h)));
  // tejado con nieve que desborda
  out.high.push(P([[cx - w / 2 - 1.6 * s, by + h - 0.4 * s], [cx + w / 2 + 1.6 * s, by + h - 0.4 * s], [cx + w / 2 - 0.4 * s, by + h + 4.6 * s], [cx - w / 2 + 0.4 * s, by + h + 4.6 * s]]));
  // chimenea y humo en espiral
  const chx = cx + w * 0.26;
  out.mid.push(P(rect(chx - 0.9 * s, by + h + 2.0 * s, chx + 0.9 * s, by + h + 6.6 * s)));
  const smoke = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    smoke.push([chx + Math.sin(t * Math.PI * 2.2) * 1.8 * s * t + t * 2.5 * s, by + h + 6.6 * s + t * 8 * s]);
  }
  out.base.push(ribbon(smoke, 1.5, 1.0));
  const holes = [P(rect(cx - w * 0.36, by + h * 0.36, cx - w * 0.36 + 2.6 * s, by + h * 0.36 + 2.4 * s))];
  const groove = P(rect(cx + w * 0.08, by, cx + w * 0.08 + 2.6 * s, by + h * 0.62));
  return { layers: out, holes, groove };
}
function bow(ctx) {
  const yb = ctx.R + 1.6;
  const out = L();
  for (const s of [-1, 1]) {
    const cx = s * 8.6, cy = yb + 3.0, rot = s * 18 * D;
    const hole = P(ellipse(cx + s * 0.9, cy + 0.2, 5.4, 2.5, rot));
    out.mid.push(diff(P(ellipse(cx, cy, 8.8, 5.6, rot)), hole));
    out.high.push(diff(offset(hole, 1.1), hole));
    const tail = [[1.0, yb + 0.8], [17.8, ctx.R - 1.0], [15.0, ctx.R - 3.4], [15.6, ctx.R - 6.6], [0.8, yb - 3.2]].map(([x, y]) => [s * x, y]);
    out.mid.push(P(s > 0 ? tail : tail.reverse()));
  }
  out.high.push(P(ellipse(0, yb + 0.8, 4.3, 4.7)));
  return { layers: out, holes: [dot(0, yb + 1.4, 1.6)] };
}

// ---------- los 5 fondos ----------
export const THEMES = [
  {
    id: 'copos',
    nombre: 'Ventisca de copos',
    corto: 'Copos',
    text: { 0: { y: 3, h: 26 }, 25: { y: 3, h: 24 } },
    decor(ctx) {
      const inside = L(), outside = L();
      // el copo protagonista, montado sobre el aro y saliéndose del marco
      put(outside, flake(...onRim(ctx, 48, -2.2), 15.5, 48 + 30, 'royal', 1.05));
      // un segundo copo asoma por la izquierda
      put(outside, flake(...onRim(ctx, 196, -0.6), 8.6, 196, 'crystal'));
      // ráfagas de viento con rizo en la parte baja
      inside.mid.push(gust(ctx, { from: -38, to: 6, y0: -17.5, amp: 1.4, curl: 4.0, dir: 1, w: 1.9, phase: 0.4 }));
      inside.mid.push(gust(ctx, { from: 38, to: -9, y0: -27.5, amp: 1.2, curl: 3.4, dir: 1, w: 1.7, phase: 2.2 }));
      // copos que viajan con el viento
      put(inside, flake(19.5, -19.5, 7.6, 12, 'crystal'));
      put(inside, flake(-21, -27.5, 4.8, 30, 'mini'));
      put(inside, flake(4, -32.5, 3.6, 0, 'mini'));
      put(inside, flake(-21.5, 23.5, 7.0, 100, 'royal'));
      put(inside, flake(-8.5, 30.5, 3.8, 10, 'mini'));
      for (const [x, y, r] of [[-14, -22, 1.0], [11, -26, 0.9], [27, -12, 0.8], [-30, 12, 0.9], [-12, 22.5, 0.8]]) inside.high.push(dot(x, y, r));
      return { inside: turn(inside, ctx.rotDeg, true), outside: turn(outside, ctx.rotDeg, true) };
    },
  },
  {
    id: 'estrellas',
    nombre: 'Constelación y cometa',
    corto: 'Estrellas',
    text: { 0: { y: 2, h: 26 }, 25: { y: 2, h: 24 } },
    decor(ctx) {
      const inside = L(), outside = L();
      // estrella protagonista en tres terrazas, saliéndose por arriba a la izquierda
      const [hx, hy] = onRim(ctx, 128, -1.4);
      put(outside, stepStar(hx, hy, 12.8, 128 + 8, 0.52, 1.3));
      // destellos que la acompañan por fuera
      put(outside, sparkle(...onRim(ctx, 150, 4.2), 3.4, 150));
      // constelación arriba a la derecha: estrellas unidas por líneas finas
      const nodes = [[5, 34.2, 2.6], [14.5, 27.5, 3.6], [24.5, 27.5, 2.8], [29.5, 18.8, 3.4], [37.8, 13.0, 2.0]];
      inside.base.push(stroke([nodes.map(([x, y]) => [x, y])], 1.2));
      nodes.forEach(([x, y, r], i) => {
        if (i % 2) put(inside, stepStar(x, y, r + 1.2, 90 + i * 9, 0.5, 0.7));
        else put(inside, sparkle(x, y, r + 1.4, 90 + i * 20));
      });
      // cometa que barre la parte baja y se funde con el aro
      put(inside, comet(ctx, -40, 24.5, 92, -1, 7.6));
      // planeta con anillo a la izquierda
      const [px, py] = [-26, -13];
      inside.mid.push(dot(px, py, 4.6));
      inside.high.push(diff(P(ellipse(px, py, 9.2, 2.9, -22 * D, 72)), P(ellipse(px, py, 7.0, 1.6, -22 * D, 72))));
      inside.high.push(diff(dot(px, py, 4.6), P(ellipse(px, py - 0.6, 8.0, 3.2, -22 * D, 72))));
      put(inside, sparkle(-31, 3, 3.0, 90));
      return { inside: turn(inside, ctx.rotDeg), outside: turn(outside, ctx.rotDeg) };
    },
  },
  {
    id: 'bosque',
    nombre: 'Cabaña en el bosque',
    corto: 'Bosque',
    text: { 0: { y: 8, h: 22 }, 25: { y: 9, h: 20 } },
    decor(ctx) {
      const inside = L(), outside = L();
      const t = ctx.rotDeg;
      const back = (x) => -16 + 2.4 * Math.sin(x * 0.075 + 2.1) + (t ? x * 0.1 - 1 : 0);
      const front = (x) => -24 + 2.0 * Math.sin(x * 0.09 + 0.6) - 0.6 * Math.cos(x * 0.23) + (t ? x * 0.05 : 0);
      const band = (f, below) => {
        const top = [];
        for (let x = -44; x <= 44; x += 2) top.push([x, f(x)]);
        return P([...top, [44, below], [-44, below]]);
      };
      // colina de atrás (baja) y colina de adelante (con nieve más alta)
      inside.base.push(band(back, -50));
      inside.mid.push(band(front, -50));
      const drift = [];
      for (let x = -44; x <= 44; x += 2) drift.push([x, front(x)]);
      for (let x = 44; x >= -44; x -= 2) drift.push([x, front(x) - 1.6]);
      inside.high.push(P(drift));
      // bosque en dos filas: atrás en bajo relieve, adelante con nieve
      const rowBack = t ? [[-22, 7, 6], [-12, 9, 7], [4, 10, 7.5], [14, 12, 8]] : [[-24, 9, 7], [-14, 11, 8], [12, 10.5, 7.5], [22, 9, 7]];
      for (const [x, h, w] of rowBack) inside.base.push(pine(x, back(x) - 1.0, h, w).tree);
      const rowFront = t ? [[-6, 12.5, 10], [17, 15, 11.5]] : [[-27, 12.5, 10], [-17.5, 15, 11.5], [21, 13.5, 10.5]];
      for (const [x, h, w] of rowFront) {
        const p = pine(x, front(x) - 0.8, h, w, true);
        inside.mid.push(p.tree);
        inside.high.push(p.snow);
      }
      // cabaña con ventana calada y humo
      const cb = cabin(t ? -21 : 2, front(t ? -21 : 2) - 0.8, t ? 0.95 : 1.05);
      put(inside, cb.layers);
      // pino gigante que rompe el marco por la derecha
      const gx = t ? 33.5 : 35;
      const g = pine(gx, front(gx) - 1.0, t ? 21 : 25, t ? 15 : 17, true);
      outside.mid.push(g.tree);
      outside.high.push(g.snow);
      // luna sobre el borde y estrellas
      const ma = t ? 150 : 140;
      put(outside, moon(...onRim(ctx, ma, -1.2), 7.6, ma));
      const sp = t ? [[-14, 30, 3.4], [-4, 33.5, 2.4]] : [[16, 31, 3.6], [26, 24.5, 2.6], [-17, 33, 2.4]];
      for (const [x, y, r] of sp) put(inside, sparkle(x, y, r + 0.8, 90));
      return { inside, outside, holes: cb.holes, grooves: [cb.groove] };
    },
  },
  {
    id: 'muneco',
    nombre: 'Muñeco de nieve',
    corto: 'Muñeco',
    text: { 0: { y: 8, h: 23 }, 25: { y: 7, h: 21 } },
    decor(ctx) {
      const inside = L(), outside = L();
      const t = ctx.rotDeg;
      const ground = (x) => -27 + 1.6 * Math.sin(x * 0.11 + 1.2);
      const top = [];
      for (let x = -44; x <= 44; x += 2) top.push([x, ground(x)]);
      inside.base.push(P([...top, [44, -50], [-44, -50]]));
      const drift = [];
      for (let x = -44; x <= 44; x += 2) drift.push([x, ground(x)]);
      for (let x = 44; x >= -44; x -= 2) drift.push([x, ground(x) - 2.2]);
      inside.mid.push(P(drift));
      // el muñeco se sale del aro por abajo
      const sx = t ? 15 : 12;
      const sm = snowman(sx, -ctx.R - 1.4, 1.12);
      put(outside, sm);
      // regalos apilados
      const gx = t ? -1 : -6.5;
      put(inside, gift(gx, ground(gx) - 0.6, 8.6, 6.8));
      put(inside, gift(gx - 8.4, ground(gx - 8.4) - 0.6, 6.2, 5.0));
      // copo grande sobre el borde, arriba a la izquierda
      const fa = t ? 146 : 136;
      put(outside, flake(...onRim(ctx, fa, -1.6), 10.5, fa + 30, 'royal'));
      // destellos y copos pequeños
      const sp = t ? [[18, 30, 3.6], [-30, -8, 2.6]] : [[22, 28, 3.6], [-28, -12, 2.8]];
      for (const [x, y, r] of sp) put(inside, sparkle(x, y, r + 0.8, 90));
      const fl = t ? [[29, 18, 5.0]] : [[30, 16, 4.8], [-31, 0, 3.6]];
      for (const [x, y, r] of fl) put(inside, flake(x, y, r, 20, 'mini'));
      return { inside, outside, holes: sm.holes, grooves: [sm.groove] };
    },
  },
  {
    id: 'mono',
    nombre: 'Moño y guirnalda',
    corto: 'Moño',
    hanger: 'bow',
    text: { 0: { y: 3, h: 25 }, 25: { y: 2, h: 23 } },
    decor(ctx) {
      const inside = L(), outside = L();
      const b = bow(ctx);
      put(outside, b.layers);
      // acebo sobre el aro: hojas con la vena tallada y racimos de bayas en lo más alto
      const wr = L();
      const veins = [];
      const Rg = ctx.R - 1.6;
      const arc = (a0, a1, r, n) => Array.from({ length: n + 1 }, (_, i) => pol(lerp(a0, a1, i / n), r));
      const clusters = [[228, 0.8, 48], [270, 1.1, 58], [312, 0.8, 48]];
      for (const [a, k, spread] of clusters) {
        const c = pol(a, Rg);
        for (const [da, len, wid] of [[spread, 15.5, 7.6], [-spread, 15.5, 7.6]]) {
          const h = holly(c[0], c[1], len * k, wid * k, a + da);
          wr.base.push(h.base);
          wr.mid.push(h.base);
          veins.push(h.vein);
        }
        const rad = [Math.cos(a * D), Math.sin(a * D)], tan = [-rad[1], rad[0]];
        for (const [u, v, r] of [[1.4, 0, 2.5], [-0.9, -2.2, 2.2], [-0.9, 2.2, 2.2]]) {
          put(wr, berry(c[0] + rad[0] * u + tan[0] * v, c[1] + rad[1] * u + tan[1] * v, r * k));
        }
      }
      put(outside, turn(wr, ctx.rotDeg));
      const grooves = turn({ base: veins }, ctx.rotDeg).base;
      // guirnalda de luces colgando dentro del aro
      put(inside, ctx.rotDeg
        ? lights(pol(232, ctx.Ri + 0.6), pol(350, ctx.Ri + 0.6), 7.5, 6)
        : lights(pol(200, ctx.Ri + 0.6), pol(340, ctx.Ri + 0.6), 10.5, 7));
      // adornos colgando del aro (siempre en vertical)
      const hang = ctx.rotDeg ? [[-13, 22.5, 'heart', 3.6], [-23.5, 18.5, 'star', 3.6], [7, 27.5, 'ball', 2.8]] : [[-13, 22.5, 'heart', 3.6], [13, 22.5, 'star', 4.0], [-23.5, 16.5, 'ball', 2.8], [23.5, 16.5, 'ball', 2.8]];
      for (const [x, y, kind, s] of hang) {
        const top = Math.sqrt(ctx.Ri ** 2 - x * x) + 0.8;
        inside.base.push(stroke([[[x, top], [x, y + s * 0.6]]], 1.0));
        if (kind === 'heart') put(inside, heart(x, y, s));
        else if (kind === 'star') put(inside, stepStar(x, y - 0.4, s, 90, 0.5));
        else {
          inside.mid.push(dot(x, y - 0.6, s));
          inside.high.push(P(rect(x - 1.0, y + s * 0.55 - 0.6, x + 1.0, y + s + 0.2)));
          inside.high.push(diff(dot(x, y - 0.6, s * 0.62), dot(x, y - 0.6, s * 0.3)));
        }
      }
      return { inside, outside, holes: b.holes, grooves };
    },
  },
];

export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
