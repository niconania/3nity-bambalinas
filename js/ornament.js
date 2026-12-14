// Motor de la bambalina: convierte {nombre, fondo, rotación} en polígonos listos
// para extruir. Garantiza una sola pieza: el nombre toca el aro y cualquier parte
// suelta (punto de la i/j, tildes, virgulilla de la ñ, adornos) recibe un puente.
import {
  P, union, diff, inter, offset, stroke, opening, clean, pieces, pieceArea, flatPieces,
  circle, nearest, SCALE,
} from './poly.js';
import { themeById, ribbon, bez } from './themes.js';

// Medidas en mm (impresión plana, cara del nombre hacia arriba).
export const DIM = {
  R: 40, // radio exterior del aro (bambalina de 80 mm)
  band: 3.2, // ancho del aro
  base: 2.2, // todo lo que existe tiene al menos este espesor
  mid: 3.0, // aro, colgante y adornos principales
  high: 3.8, // relieves de los adornos (centros, sombreros, bayas...)
  name: 5.2, // el nombre: lo más alto de la pieza
  gap: 1.2, // aire entre el nombre y los adornos
  bridge: 1.35, // ancho de los puentes de unión
};
DIM.Ri = DIM.R - DIM.band;
const D = Math.PI / 180;

let font = null;
export function setFont(f) {
  font = f;
  cache.clear();
}
export const canWrite = (ch) => !!font && (ch === ' ' || font.charToGlyph(ch).index > 0);

// ---------- texto ----------
function flatten(cmds) {
  const polys = [];
  let cur = [];
  let x0 = 0, y0 = 0;
  const seg = (len) => Math.max(2, Math.min(18, Math.ceil(len / 2.2)));
  for (const c of cmds) {
    if (c.type === 'M') {
      if (cur.length > 2) polys.push(cur);
      cur = [[c.x, -c.y]];
      x0 = c.x; y0 = c.y;
    } else if (c.type === 'L') {
      cur.push([c.x, -c.y]);
      x0 = c.x; y0 = c.y;
    } else if (c.type === 'Q') {
      const n = seg(Math.hypot(c.x1 - x0, c.y1 - y0) + Math.hypot(c.x - c.x1, c.y - c.y1));
      for (let i = 1; i <= n; i++) {
        const t = i / n, a = (1 - t) ** 2, b = 2 * (1 - t) * t, d = t * t;
        cur.push([a * x0 + b * c.x1 + d * c.x, -(a * y0 + b * c.y1 + d * c.y)]);
      }
      x0 = c.x; y0 = c.y;
    } else if (c.type === 'C') {
      const n = seg(Math.hypot(c.x1 - x0, c.y1 - y0) + Math.hypot(c.x2 - c.x1, c.y2 - c.y1) + Math.hypot(c.x - c.x2, c.y - c.y2));
      for (let i = 1; i <= n; i++) {
        const t = i / n, m = 1 - t;
        const a = m * m * m, b = 3 * m * m * t, e = 3 * m * t * t, d = t * t * t;
        cur.push([a * x0 + b * c.x1 + e * c.x2 + d * c.x, -(a * y0 + b * c.y1 + e * c.y2 + d * c.y)]);
      }
      x0 = c.x; y0 = c.y;
    } else if (c.type === 'Z') {
      if (cur.length > 2) polys.push(cur);
      cur = [];
    }
  }
  if (cur.length > 2) polys.push(cur);
  return polys;
}

const cache = new Map();
// Contorno unido del nombre, en "unidades de diseño" (1 em = 100).
function outline(name) {
  if (cache.has(name)) return cache.get(name);
  const polys = [];
  font.forEachGlyph(name, 0, 0, 100, { kerning: true, letterSpacing: -0.015 }, (g, x, y, fs) => {
    polys.push(...flatten(g.getPath(x, y, fs).commands));
  });
  const paths = union(polys.map((p) => p.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }))));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of paths) for (const { X, Y } of p) {
    if (X < minX) minX = X; if (X > maxX) maxX = X;
    if (Y < minY) minY = Y; if (Y > maxY) maxY = Y;
  }
  const os2 = font.tables.os2 || {};
  const xh = ((os2.sxHeight || font.unitsPerEm * 0.5) / font.unitsPerEm) * 100;
  const res = { paths, box: { minX: minX / SCALE, maxX: maxX / SCALE, minY: minY / SCALE, maxY: maxY / SCALE }, xh };
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  cache.set(name, res);
  return res;
}

// Raíces de |base + t·u| = r  (t a lo largo de la dirección u).
function roots(base, u, r) {
  const b = base[0] * u[0] + base[1] * u[1];
  const disc = b * b - (base[0] ** 2 + base[1] ** 2 - r * r);
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  return [-b - s, -b + s];
}

// Cruces de una línea horizontal (local) con los contornos.
function crossings(paths, y) {
  let lo = Infinity, hi = -Infinity;
  for (const p of paths) {
    for (let i = 0; i < p.length; i++) {
      const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
      if ((y1 - y) * (y2 - y) < 0) {
        const x = x1 + ((y - y1) * (x2 - x1)) / (y2 - y1);
        if (x < lo) lo = x;
        if (x > hi) hi = x;
      }
    }
  }
  return lo === Infinity ? null : [lo, hi];
}

function placeName(name, theme, rotDeg) {
  const T = outline(name);
  const spec = theme.text[rotDeg] || theme.text[0];
  const th = rotDeg * D;
  const u = [Math.cos(th), Math.sin(th)], n = [-Math.sin(th), Math.cos(th)];
  const c = [0, spec.y];
  const Rfit = DIM.R + 1.5; // los nombres largos cruzan el aro y asoman por fuera
  const [t0, t1] = roots(c, u, Rfit);
  const mid = (t0 + t1) / 2;
  const anchor = [c[0] + u[0] * mid, c[1] + u[1] * mid];
  const { minX, maxX, minY, maxY } = T.box;
  const w = maxX - minX, h = maxY - minY;
  const s = Math.min((t1 - t0) / w, spec.h / h);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;

  // coordenadas locales (mm, sin rotar) y mundo
  const local = T.paths.map((p) => p.map(({ X, Y }) => [(X / SCALE - cx) * s, (Y / SCALE - cy) * s]));
  const toWorld = ([x, y]) => [anchor[0] + u[0] * x + n[0] * y, anchor[1] + u[1] * x + n[1] * y];
  const world = local.map((p) => P(p.map(toWorld)));

  // Conectores: si el nombre no llega al aro, un trazo caligráfico lo continúa
  // hasta el aro (a la izquierda baja como una entrada, a la derecha sube como
  // una salida de pluma).
  const xh = T.xh * s, base = (0 - cy) * s;
  const bw = Math.min(2.1, Math.max(1.5, xh * 0.18));
  const bars = [];
  for (const side of [-1, 1]) {
    let best = null;
    for (let k = 0; k <= 9; k++) {
      const yl = base + xh * (0.1 + k * 0.06);
      const cr = crossings(local, yl);
      if (!cr) continue;
      const x = side < 0 ? cr[0] : cr[1];
      if (!best || side * x > side * best.x) best = { x, yl };
    }
    if (!best) continue;
    const b0 = [anchor[0] + n[0] * best.yl, anchor[1] + n[1] * best.yl];
    const rin = roots(b0, u, DIM.Ri);
    if (!rin) continue;
    const tin = side < 0 ? rin[0] : rin[1];
    const gapLen = side * (tin - best.x);
    if (gapLen < 0.25) continue; // ya toca el aro
    const drop = side * Math.min(3.2, xh * 0.34, gapLen * 0.28);
    const yE = best.yl + drop;
    const bE = [anchor[0] + n[0] * yE, anchor[1] + n[1] * yE];
    const rE = roots(bE, u, DIM.R - DIM.band * 0.5);
    if (!rE) continue;
    const S = [best.x - side * 1.4, best.yl];
    const E = [side < 0 ? rE[0] : rE[1], yE];
    const dx = E[0] - S[0];
    const pts = bez(S, [S[0] + dx * 0.5, S[1]], [E[0] - dx * 0.45, E[1]], E, 32).map(toWorld);
    bars.push(...ribbon(pts, (t) => Math.max(1.35, bw * (1.1 - 0.32 * Math.sin(Math.PI * t)))));
  }
  return { world, bars, scale: s, height: h * s, width: w * s };
}

// ---------- construcción completa ----------
const LEVELS = ['base', 'mid', 'high'];
const cleanLevel = (paths, minArea) => flatPieces(pieces(opening(paths, 0.36)).filter((ex) => pieceArea(ex) > minArea));

export function buildOrnament({ name, theme: themeId, rot = 0 }) {
  const t0 = performance.now();
  const theme = themeById(themeId);
  const { R, Ri } = DIM;
  const rotDeg = rot ? 25 : 0;
  const disk = (r) => [P(circle(0, 0, r, 240))];

  const ring = diff(disk(R), disk(Ri));
  const ringMid = diff(disk(R), disk(Ri + 1.1));
  const text = name ? placeName(name, theme, rotDeg) : { world: [], bars: [], scale: 0, height: 0 };
  const nameBody = inter(offset(text.world, 0.12), disk(R + 3));

  // adornos por nivel: los de adentro se recortan al aro, los de afuera rompen el borde
  const deco = theme.decor({ R, Ri, rotDeg });
  const keep = text.world.length ? offset(union(text.world, text.bars), DIM.gap) : [];
  const lv = {};
  for (const k of LEVELS) {
    const ins = deco.inside && deco.inside[k] && deco.inside[k].length ? inter(union(deco.inside[k]), disk(Ri + 1.6)) : [];
    const out = deco.outside && deco.outside[k] ? deco.outside[k] : [];
    lv[k] = diff(union(ins, out), keep);
  }
  // cada nivel incluye a los de arriba (la pieza se apila como terrazas)
  lv.mid = union(lv.mid, lv.high);
  const decoAll = cleanLevel(union(lv.base, lv.mid), 2.5);

  // colgante
  let hangerOuter = [];
  let holes = deco.holes || [];
  if (theme.hanger !== 'bow') {
    const cy = R + 2.6;
    hangerOuter = [P(circle(0, cy, 5.0, 64))];
    holes = [...holes, P(circle(0, cy, 2.3, 40))];
  }

  let body = diff(union(ring, hangerOuter, nameBody, text.bars, decoAll), holes);

  // Una sola pieza: puentes para todo lo que quede suelto.
  let comps = pieces(body).filter((ex) => pieceArea(ex) > 0.6);
  let bridges = 0;
  for (let pass = 0; comps.length > 1 && pass < 5; pass++) {
    comps.sort((a, b) => pieceArea(b) - pieceArea(a));
    const main = comps[0];
    const mainPaths = [main.outer, ...main.holes];
    const segs = [];
    for (const c of comps.slice(1)) {
      const nr = nearest([c.outer], mainPaths);
      const dx = nr.b[0] - nr.a[0], dy = nr.b[1] - nr.a[1];
      const L = Math.hypot(dx, dy) || 1;
      const ux = dx / L, uy = dy / L, ext = 0.55;
      segs.push([[nr.a[0] - ux * ext, nr.a[1] - uy * ext], [nr.b[0] + ux * ext, nr.b[1] + uy * ext]]);
    }
    bridges += segs.length;
    body = union(flatPieces(comps), stroke(segs, DIM.bridge));
    comps = pieces(body).filter((ex) => pieceArea(ex) > 0.6);
  }
  const F = clean(flatPieces(comps));
  const grooves = deco.grooves && deco.grooves.length ? diff(union(deco.grooves), keep) : [];
  const M = clean(diff(inter(union(ringMid, hangerOuter, nameBody, text.bars, cleanLevel(lv.mid, 1.2)), F), grooves));
  const H = clean(diff(inter(union(nameBody, cleanLevel(lv.high, 0.8)), M), grooves));
  const N = clean(inter(nameBody, H));

  const footprint = pieces(F);
  const slabs = [
    { pieces: footprint, z0: 0, z1: DIM.base, part: 'base' },
    { pieces: pieces(M), z0: DIM.base, z1: DIM.mid, part: 'base' },
    { pieces: pieces(H), z0: DIM.mid, z1: DIM.high, part: 'base' },
    { pieces: pieces(N), z0: DIM.high, z1: DIM.name, part: 'name' },
  ];
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
  for (const p of F) for (const { X, Y } of p) {
    if (Y < minY) minY = Y; if (Y > maxY) maxY = Y;
    if (X < minX) minX = X; if (X > maxX) maxX = X;
  }
  return {
    slabs,
    body: footprint,
    top: slabs[3].pieces,
    stats: {
      pieces: footprint.length,
      bridges,
      ms: Math.round(performance.now() - t0),
      letra: text.height ? +text.height.toFixed(1) : 0,
      ancho: (maxX - minX) / SCALE,
      alto: (maxY - minY) / SCALE,
      box: { minX: minX / SCALE, maxX: maxX / SCALE, minY: minY / SCALE, maxY: maxY / SCALE },
      hole: R + 2.6, // centro del agujero del cordón
    },
  };
}

// Dibujo 2D (SVG) para miniaturas: cuerpo y nombre.
export function toSVGPath(list, k = 1) {
  let d = '';
  const ring = (p) => {
    d += 'M' + p.map(({ X, Y }) => `${((X / SCALE) * k).toFixed(2)} ${((-Y / SCALE) * k).toFixed(2)}`).join('L') + 'Z';
  };
  for (const ex of list) {
    ring(ex.outer);
    ex.holes.forEach(ring);
  }
  return d;
}
