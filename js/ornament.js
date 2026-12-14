// Motor de la bambalina: convierte {nombre, fondo, rotación} en polígonos listos
// para extruir. Garantiza una sola pieza: el nombre toca el aro y cualquier parte
// suelta (punto de la i/j, tildes, virgulilla de la ñ, adornos) recibe un puente.
import {
  P, union, diff, inter, offset, stroke, opening, clean, pieces, pieceArea, flatPieces,
  circle, nearest, area, SCALE,
} from './poly.js';
import { themeById, ribbon, bez } from './themes.js';

// Medidas en mm (impresión plana, cara del nombre hacia arriba).
export const DIM = {
  R: 40, // radio exterior del aro (bambalina de 80 mm)
  band: 3.2, // ancho del aro
  base: 2.0, // todo lo que existe tiene al menos este espesor (fondos, colinas, cintas)
  mid: 3.0, // aro, colgante y adornos de apoyo
  high: 4.2, // protagonistas en relieve: copos, estrellas, Santa, muñeco, moño
  name: 5.4, // el nombre: lo más alto de la pieza
  gap: 1.2, // aire entre el nombre y los adornos
  bridge: 1.35, // ancho de los puentes de unión
  link: 1.0, // ancho de los conectores finos de tildes y puntos
  bite: 1.4, // cuánto entra el nombre en el aro por cada lado
};
DIM.Ri = DIM.R - DIM.band;
const D = Math.PI / 180;

// Tipografías del nombre: id → { f (opentype), peso (mm extra por lado para
// engrosar trazos finos) }. La primera registrada es la de por defecto.
const fonts = new Map();
let defFont = null;
export function setFont(f, id = 'default', peso = 0, track = -0.015) {
  fonts.set(id, { f, peso, track });
  if (!defFont) defFont = id;
  cache.clear();
}
const fontOf = (id) => fonts.get(id) || fonts.get(defFont);
export const canWrite = (ch, id) => { const F = fontOf(id); return !!F && (ch === ' ' || F.f.charToGlyph(ch).index > 0); };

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

// Ligaduras (liga) y alternativas contextuales (calt): muchas letras script cambian
// de forma según la vecina ("ss", "ll" o "tt" en un solo trazo, final de palabra
// con rabito). opentype.js no las aplica al dibujar, así que se leen de la tabla
// GSUB, en el orden de la tabla, como lo hace el navegador en la vista previa.
function covIndex(cov, gid) {
  if (!cov) return -1;
  if (cov.format === 1) return cov.glyphs.indexOf(gid);
  for (const r of cov.ranges || []) if (gid >= r.start && gid <= r.end) return r.index + gid - r.start;
  return -1;
}
function singleSub(lookup, gid) {
  for (const st of lookup.subtables) {
    const k = covIndex(st.coverage, gid);
    if (k < 0) continue;
    return st.substFormat === 1 ? (gid + st.deltaGlyphId) & 0xffff : st.substitute[k];
  }
  return gid;
}
function chain(g, lk, ids) {
  for (let i = 0; i < ids.length; i++) {
    for (const st of lk.subtables) {
      if (st.substFormat !== 3) continue;
      const inp = st.inputCoverage, back = st.backtrackCoverage, ahead = st.lookaheadCoverage;
      if (i - back.length < 0 || i + inp.length + ahead.length > ids.length) continue;
      if (!inp.every((c, k) => covIndex(c, ids[i + k]) >= 0)) continue;
      if (!back.every((c, k) => covIndex(c, ids[i - 1 - k]) >= 0)) continue;
      if (!ahead.every((c, k) => covIndex(c, ids[i + inp.length + k]) >= 0)) continue;
      for (const r of st.lookupRecords || []) {
        const sub = g.lookups[r.lookupListIndex];
        if (sub && sub.lookupType === 1) ids[i + r.sequenceIndex] = singleSub(sub, ids[i + r.sequenceIndex]);
      }
      break;
    }
  }
  return ids;
}
function ligate(lk, ids) {
  const out = [];
  for (let i = 0; i < ids.length; ) {
    let done = false;
    for (const st of lk.subtables) {
      const k = covIndex(st.coverage, ids[i]);
      if (k < 0 || !st.ligatureSets) continue;
      for (const lig of st.ligatureSets[k] || []) {
        const comp = lig.components;
        if (comp.every((c, j) => ids[i + 1 + j] === c)) {
          out.push(lig.ligGlyph);
          i += 1 + comp.length;
          done = true;
          break;
        }
      }
      if (done) break;
    }
    if (!done) out.push(ids[i++]);
  }
  return out;
}
function shape(font, ids) {
  const g = font.tables.gsub;
  if (!g || !g.features) return ids;
  const list = new Set();
  for (const fe of g.features) if (fe.tag === 'calt' || fe.tag === 'liga') fe.feature.lookupListIndexes.forEach((i) => list.add(i));
  for (const li of [...list].sort((a, b) => a - b)) {
    const lk = g.lookups[li];
    if (!lk) continue;
    if (lk.lookupType === 6) ids = chain(g, lk, ids);
    else if (lk.lookupType === 4) ids = ligate(lk, ids);
  }
  return ids;
}

const cache = new Map();
// Contorno unido del nombre, en "unidades de diseño" (1 em = 100).
function outline(name, fid) {
  const ck = (fonts.has(fid) ? fid : defFont) + '|' + name;
  if (cache.has(ck)) return cache.get(ck);
  const { f: font, track } = fontOf(fid);
  const polys = [];
  const ids = shape(font, font.stringToGlyphs(name).map((g) => g.index));
  const k = 100 / font.unitsPerEm;
  let x = 0;
  ids.forEach((id, i) => {
    const g = font.glyphs.get(id);
    polys.push(...flatten(g.getPath(x, 0, 100).commands));
    let adv = g.advanceWidth || 0;
    if (i < ids.length - 1) adv += font.getKerningValue(g, font.glyphs.get(ids[i + 1])) || 0;
    x += adv * k + track * 100;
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
  cache.set(ck, res);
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

// El nombre se escala para ir de un borde interno del aro al otro: se busca el
// mayor tamaño que cabe en el círculo (con el mordisco "bite" dentro del aro) y
// se desliza a lo largo de su renglón hasta que toca los dos lados.
function placeName(name, theme, rotDeg, fid) {
  const T = outline(name, fid);
  const spec = theme.text[rotDeg] || theme.text[0];
  const th = rotDeg * D;
  const u = [Math.cos(th), Math.sin(th)], n = [-Math.sin(th), Math.cos(th)];
  const { minX, maxX, minY, maxY } = T.box;
  const w = maxX - minX, h = maxY - minY;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const local0 = T.paths.map((p) => p.map(({ X, Y }) => [X / SCALE - cx, Y / SCALE - cy]));
  const q = [];
  for (const p of local0) for (const [x, y] of p) q.push([u[0] * x + n[0] * y, u[1] * x + n[1] * y]);
  const Rf = DIM.Ri + DIM.bite;
  // mayor escala con la que todos los puntos quedan dentro de Rf, con el centro en c
  const fit = (c) => {
    const k = c[0] * c[0] + c[1] * c[1] - Rf * Rf;
    let s = Infinity;
    for (const [x, y] of q) {
      const a = x * x + y * y;
      if (a < 1e-6) continue;
      const b = c[0] * x + c[1] * y;
      const r = (-b + Math.sqrt(b * b - a * k)) / a;
      if (r < s) s = r;
    }
    return s;
  };
  const at = (t) => [u[0] * t, spec.y + u[1] * t];
  let bt = 0, bs = fit(at(0));
  for (let t = -14; t <= 14; t += 2) {
    const v = fit(at(t));
    if (v > bs) { bs = v; bt = t; }
  }
  for (let st = 1; st > 0.01; st /= 2) {
    for (const dt of [-st, st]) {
      const v = fit(at(bt + dt));
      if (v > bs) { bs = v; bt += dt; }
    }
  }
  const s = Math.min(bs, spec.hmax / h);
  const anchor = at(bt);

  // coordenadas locales (mm, sin rotar) y mundo
  const local = local0.map((p) => p.map(([x, y]) => [x * s, y * s]));
  const toWorld = ([x, y]) => [anchor[0] + u[0] * x + n[0] * y, anchor[1] + u[1] * x + n[1] * y];
  const world = local.map((p) => P(p.map(toWorld)));

  // ¿cada extremo ya muerde el aro?
  const touches = { '-1': false, 1: false };
  for (const p of local) for (const pt of p) {
    const [wx, wy] = toWorld(pt);
    if (Math.hypot(wx, wy) >= DIM.Ri + 0.45) touches[pt[0] < 0 ? -1 : 1] = true;
  }

  // Solo si el nombre llegó a su altura máxima y no alcanza el aro, un trazo
  // caligráfico corto continúa la letra hasta el borde.
  const xh = T.xh * s, base = (0 - cy) * s;
  const bw = Math.min(2.1, Math.max(1.5, xh * 0.18));
  const bars = [];
  for (const side of [-1, 1]) {
    if (touches[side]) continue;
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
    if (gapLen < 0.25) continue;
    const drop = side * Math.min(2.4, xh * 0.25, gapLen * 0.28);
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
  return { world, bars, xh: T.xh * s, scale: s, height: h * s, width: w * s, conectores: bars.length ? (touches[-1] ? 0 : 1) + (touches[1] ? 0 : 1) : 0 };
}

// Tildes y la virgulilla de la ñ: cada marca suelta se sostiene con dos
// conectores finos, uno desde cada extremo de la marca, hasta lo que tenga
// más cerca: otra letra, un adorno o el borde interno del aro. Los conectores
// llegan a la altura del aro (3 mm), así la marca sigue viéndose "flotando".
// El punto de la i/j lleva uno solo: con dos pegados dejaría de verse como punto.
function linkMarks(nameBody, xh, others) {
  const parts = pieces(nameBody);
  if (parts.length < 2) return { paths: [], n: 0 };
  const big = Math.max(...parts.map(pieceArea));
  const isMark = (ex) => { const a = pieceArea(ex); return a < big * 0.2 && a < 0.45 * xh * xh; };
  const marks = parts.filter(isMark);
  if (!marks.length) return { paths: [], n: 0 };
  const targets = [...flatPieces(parts.filter((ex) => !isMark(ex))), ...others];
  const segs = [];
  for (const m of marks) {
    const pts = m.outer.map((p) => [p.X / SCALE, p.Y / SCALE]);
    const cx = pts.reduce((t, p) => t + p[0], 0) / pts.length, cy = pts.reduce((t, p) => t + p[1], 0) / pts.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const [x, y] of pts) { sxx += (x - cx) ** 2; syy += (y - cy) ** 2; sxy += (x - cx) * (y - cy); }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), e = [Math.cos(ang), Math.sin(ang)];
    const pr = pts.map(([x, y]) => (x - cx) * e[0] + (y - cy) * e[1]);
    const lo = Math.min(...pr), hi = Math.max(...pr), span = hi - lo;
    // el punto de la i/j (casi redondo) lleva uno solo, para que se lea como punto
    const major = (sxx + syy) / 2 + Math.hypot((sxx - syy) / 2, sxy), minor = (sxx + syy) / 2 - Math.hypot((sxx - syy) / 2, sxy);
    const round = Math.sqrt(major / Math.max(minor, 1e-9)) < 1.7;
    for (const [a, b] of round ? [[lo, hi]] : [[lo, lo + span * 0.3], [hi - span * 0.3, hi]]) {
      const sub = m.outer.filter((_, i) => pr[i] >= a && pr[i] <= b);
      if (!sub.length) continue;
      const nr = nearest([sub], targets);
      if (!nr.a || nr.d > 10) continue;
      const dx = nr.b[0] - nr.a[0], dy = nr.b[1] - nr.a[1];
      const L = Math.hypot(dx, dy) || 1, ext = 0.45;
      segs.push([[nr.a[0] - (dx / L) * ext, nr.a[1] - (dy / L) * ext], [nr.b[0] + (dx / L) * ext, nr.b[1] + (dy / L) * ext]]);
    }
  }
  return { paths: segs.length ? stroke(segs, DIM.link) : [], n: segs.length };
}

// Quita "agujas": un vértice que sale y vuelve casi por el mismo camino
// (sus dos vecinos quedan a menos de 15 micras).
function despike(paths) {
  return paths.map((ring) => {
    const r = ring.slice();
    for (let changed = true; changed && r.length > 3;) {
      changed = false;
      for (let i = 0; i < r.length && r.length > 3; i++) {
        const a = r[(i - 1 + r.length) % r.length], c = r[(i + 1) % r.length];
        if (Math.abs(a.X - c.X) <= 15 && Math.abs(a.Y - c.Y) <= 15) {
          r.splice(i, 1);
          r.splice(i % r.length, 1);
          changed = true;
        }
      }
    }
    return r;
  }).filter((r) => r.length > 2);
}

function depinch(paths, below, pass = 0) {
  const rings = [];
  pieces(paths).forEach((ex) => [ex.outer, ...ex.holes].forEach((r, k) => rings.push({ r, hole: k > 0 })));
  const cell = 8, grid = new Map(), pairs = new Map();
  rings.forEach((g, gi) => g.r.forEach((q, qi) => {
    const key = Math.round(q.X / cell) + ',' + Math.round(q.Y / cell);
    const list = grid.get(key) || [];
    for (const [gj, qj] of list) {
      if (gj === gi) {
        const d = Math.abs(qi - qj);
        if (d <= 2 || d >= g.r.length - 2) continue; // vecinos del mismo contorno
      }
      const pk = gj + '|' + gi;
      if (!pairs.has(pk)) pairs.set(pk, { a: rings[gj], b: g, pts: [] });
      pairs.get(pk).pts.push([q.X / SCALE, q.Y / SCALE]);
    }
    list.push([gi, qi]);
    grid.set(key, list);
  }));
  if (!pairs.size) return paths;
  const fill = [], dots = [], cuts = [];
  for (const { a, b, pts } of pairs.values()) {
    if (a.hole && b.hole) {
      const small = Math.abs(area(a.r)) < Math.abs(area(b.r)) ? a : b;
      if (a !== b && Math.abs(area(small.r)) < 6) fill.push(small.r.slice().reverse());
      else if (pts.length > 1) cuts.push(...stroke([pts], 0.16));
      else cuts.push(P(circle(pts[0][0], pts[0][1], 0.1, 12)));
    } else for (const [x, y] of pts) dots.push(P(circle(x, y, 0.12, 12)));
  }
  let out = paths;
  if (fill.length || dots.length) {
    out = union(out, fill, dots);
    if (below) out = inter(out, below);
  }
  if (cuts.length) out = despike(diff(out, cuts));
  return pass < 2 ? depinch(out, below, pass + 1) : out;
}

// ---------- construcción completa ----------
const LEVELS = ['base', 'mid', 'high'];
const cleanLevel = (paths, minArea) => flatPieces(pieces(opening(paths, 0.36)).filter((ex) => pieceArea(ex) > minArea));

export function buildOrnament({ name, theme: themeId, rot = 0, font: fid }) {
  const t0 = performance.now();
  const theme = themeById(themeId);
  const { R, Ri } = DIM;
  const rotDeg = rot ? 25 : 0;
  const disk = (r) => [P(circle(0, 0, r, 240))];

  const ring = diff(disk(R), disk(Ri));
  const ringMid = diff(disk(R), disk(Ri + 1.1));
  const peso = fonts.size ? fontOf(fid).peso : 0;
  const text = name ? placeName(name, theme, rotDeg, fid) : { world: [], bars: [], scale: 0, height: 0 };
  const nameBody = offset(text.world, 0.12 + peso);

  // adornos por nivel: los de adentro se recortan al aro, los de afuera rompen el borde
  const deco = theme.decor({ R, Ri, rotDeg });
  const keep = text.world.length ? offset(union(text.world, text.bars), DIM.gap + peso) : [];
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

  const links = text.world.length ? linkMarks(nameBody, text.xh, [...decoAll, ...ring, ...hangerOuter]) : { paths: [], n: 0 };
  let body = diff(union(ring, hangerOuter, nameBody, text.bars, decoAll, links.paths), holes);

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
  const F = depinch(clean(flatPieces(comps)), null);
  const grooves = deco.grooves && deco.grooves.length ? diff(union(deco.grooves), keep) : [];
  const M = depinch(clean(diff(inter(union(ringMid, hangerOuter, nameBody, text.bars, links.paths, cleanLevel(lv.mid, 1.2)), F), grooves)), F);
  const H = depinch(clean(diff(inter(union(nameBody, cleanLevel(lv.high, 0.8)), M), grooves)), M);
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
      bridges: bridges + links.n,
      ms: Math.round(performance.now() - t0),
      letra: text.height ? +text.height.toFixed(1) : 0,
      conectores: text.conectores || 0,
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
