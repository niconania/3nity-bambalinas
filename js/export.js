// Archivos STL para imprimir (milímetros, la pieza acostada con el nombre hacia arriba).
// Cada archivo es UNA malla cerrada en terrazas (sin caras internas), lista para
// Bambu Studio sin reparaciones.
// - Un solo color: 1 archivo con todo.
// - Nombre resaltado: 2 archivos (base + nombre) que encajan exactos. En Bambu Studio
//   se importan juntos como "un objeto con varias partes" y se le da un filamento a
//   cada una. También sirve un cambio de filamento en la capa donde empieza el nombre.
import * as THREE from 'three';
import { buildOrnament } from './ornament.js';
import { pieces, flatPieces, diff, inter, offset, miter, area, SCALE } from './poly.js';

// La triangulación descarta los vértices que caen justo en la recta de un borde
// (por ejemplo, dos huecos alineados) y deja una "T": un triángulo usa el borde
// largo mientras la pared usa los dos tramos cortos. Eso deja bordes sueltos en
// el STL. Aquí se parte ese triángulo en el vértice que quedó afuera.
function sinT(faces, P, sizes) {
  const key = (a, b) => (a < b ? a + ',' + b : b + ',' + a);
  const ringEdge = new Set();
  let o = 0;
  for (const n of sizes) {
    for (let i = 0; i < n; i++) ringEdge.add(key(o + i, o + ((i + 1) % n)));
    o += n;
  }
  for (let guard = 0; guard < 100; guard++) {
    const use = new Map();
    for (const f of faces) for (let k = 0; k < 3; k++) {
      const e = key(f[k], f[(k + 1) % 3]);
      use.set(e, (use.get(e) || 0) + 1);
    }
    // vértices de bordes del contorno que ningún triángulo usa
    const loose = new Set();
    for (const e of ringEdge) if (!use.has(e)) for (const v of e.split(',')) loose.add(+v);
    if (!loose.size) break;
    let fixed = false;
    for (let j = 0; j < faces.length && !fixed; j++) {
      const f = faces[j];
      for (let k = 0; k < 3 && !fixed; k++) {
        const u = f[k], v = f[(k + 1) % 3], x = f[(k + 2) % 3];
        const e = key(u, v);
        if (use.get(e) !== 1 || ringEdge.has(e)) continue;
        const dx = P[v].x - P[u].x, dy = P[v].y - P[u].y, L2 = dx * dx + dy * dy;
        if (!L2) continue;
        for (const w of loose) {
          if (w === u || w === v) continue;
          const wx = P[w].x - P[u].x, wy = P[w].y - P[u].y;
          const t = (wx * dx + wy * dy) / L2;
          if (t <= 0 || t >= 1 || Math.abs(wx * dy - wy * dx) / Math.sqrt(L2) > 0.008) continue;
          faces.splice(j, 1, [u, w, x], [w, v, x]);
          fixed = true;
          break;
        }
      }
    }
    if (!fixed) break;
  }
  return faces;
}

// levels: [{ paths, z0, z1 }], cada nivel contenido en el anterior.
// Devuelve un Float32Array de triángulos (x,y,z × 3 por triángulo).
function terrace(levels) {
  const tris = [];
  // Cada nivel queda estrictamente dentro del de abajo (0.05 mm), así ningún borde
  // coincide con otro y la malla cierra exacta.
  const lv = [];
  let below = null;
  // sin astillas: piezas o huecos de menos de 0.03 mm² no se pueden imprimir y
  // complican la malla
  const solid = (paths) => pieces(paths)
    .filter((e) => Math.abs(area(e.outer)) > 0.03)
    .map((e) => ({ outer: e.outer, holes: e.holes.filter((h) => Math.abs(area(h)) > 0.03) }));
  for (const l of levels) {
    let paths = l.paths;
    if (below) paths = inter(paths, offset(below, -0.05, miter));
    const ex = solid(paths);
    if (!ex.length) break;
    const flat = flatPieces(ex);
    lv.push({ ex, flat, z0: l.z0, z1: l.z1 });
    below = flat;
  }
  const mm = (p) => [p.X / SCALE, p.Y / SCALE];

  // paredes
  for (const l of lv) {
    for (const e of l.ex) {
      for (const ring of [e.outer, ...e.holes]) {
        for (let i = 0; i < ring.length; i++) {
          const [ax, ay] = mm(ring[i]), [bx, by] = mm(ring[(i + 1) % ring.length]);
          tris.push(ax, ay, l.z0, bx, by, l.z0, bx, by, l.z1);
          tris.push(ax, ay, l.z0, bx, by, l.z1, ax, ay, l.z1);
        }
      }
    }
  }
  // tapas: fondo del primer nivel y la parte expuesta de cada nivel
  const cap = (exList, z, up) => {
    for (const e of exList) {
      const outer = e.outer.map((p) => new THREE.Vector2(...mm(p)));
      const holes = e.holes.map((h) => h.map((p) => new THREE.Vector2(...mm(p))));
      const all = [outer, ...holes].flat();
      const sizes = [outer.length, ...holes.map((h) => h.length)];
      const faces = sinT(THREE.ShapeUtils.triangulateShape(outer, holes), all, sizes);
      for (const [a, b, c] of faces) {
        const A = all[a], B = all[b], Cc = all[c];
        const ccw = (B.x - A.x) * (Cc.y - A.y) - (B.y - A.y) * (Cc.x - A.x) > 0;
        const [p, q] = ccw === up ? [B, Cc] : [Cc, B];
        tris.push(A.x, A.y, z, p.x, p.y, z, q.x, q.y, z);
      }
    }
  };
  cap(lv[0].ex, lv[0].z0, false);
  lv.forEach((l, i) => {
    const next = lv[i + 1];
    cap(next ? solid(diff(l.flat, next.flat)) : l.ex, l.z1, true);
  });
  return cerrarT(weld(tris));
}

// Suelda vértices que quedaron a menos de 8 micras (redondeos de Clipper) y quita
// los triángulos que se vuelven degenerados. La soldadura es en planta (x, y) y
// vale para todas las alturas, así una pared nunca queda a medias.
function weld(tris, tol = 0.008) {
  const cell = 0.02;
  const grid = new Map();
  const memo = new Map();
  const rep = (x, y) => {
    const mk = x + ',' + y;
    const hit = memo.get(mk);
    if (hit) return hit;
    const ix = Math.floor(x / cell), iy = Math.floor(y / cell);
    let found = null;
    for (let dx = -1; dx <= 1 && !found; dx++) {
      for (let dy = -1; dy <= 1 && !found; dy++) {
        const list = grid.get((ix + dx) + ',' + (iy + dy));
        if (list) for (const p of list) if (Math.abs(p[0] - x) <= tol && Math.abs(p[1] - y) <= tol) { found = p; break; }
      }
    }
    if (!found) {
      found = [x, y];
      const k = ix + ',' + iy;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(found);
    }
    memo.set(mk, found);
    return found;
  };
  const out = [];
  for (let i = 0; i < tris.length; i += 9) {
    const a = rep(tris[i], tris[i + 1]), b = rep(tris[i + 3], tris[i + 4]), c = rep(tris[i + 6], tris[i + 7]);
    const za = tris[i + 2], zb = tris[i + 5], zc = tris[i + 8];
    if ((a === b && za === zb) || (b === c && zb === zc) || (a === c && za === zc)) continue;
    out.push(a[0], a[1], za, b[0], b[1], zb, c[0], c[1], zc);
  }
  return new Float32Array(out);
}

// Último repaso de la malla ya soldada: si queda un borde suelto con un vértice
// sobre él (una "T" entre una tapa y una pared), parte ese triángulo en el vértice.
function cerrarT(m) {
  const id = new Map(), V = [], T = [];
  for (let i = 0; i < m.length; i += 3) {
    const k = m[i] + ',' + m[i + 1] + ',' + m[i + 2];
    if (!id.has(k)) { id.set(k, V.length); V.push([m[i], m[i + 1], m[i + 2]]); }
    if (i % 9 === 0) T.push([]);
    T[T.length - 1].push(id.get(k));
  }
  const key = (a, b) => (a < b ? a + ',' + b : b + ',' + a);
  let changed = false;
  for (let guard = 0; guard < 100; guard++) {
    const use = new Map();
    for (const t of T) for (let k = 0; k < 3; k++) {
      const e = key(t[k], t[(k + 1) % 3]);
      use.set(e, (use.get(e) || 0) + 1);
    }
    const loose = new Set();
    for (const [e, c] of use) if (c === 1) for (const v of e.split(',')) loose.add(+v);
    if (!loose.size) break;
    let fixed = false;
    for (let j = 0; j < T.length && !fixed; j++) {
      const t = T[j];
      for (let k = 0; k < 3 && !fixed; k++) {
        const u = t[k], v = t[(k + 1) % 3], x = t[(k + 2) % 3];
        if (use.get(key(u, v)) !== 1) continue;
        const A = V[u], B = V[v];
        const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
        const L2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        if (!L2) continue;
        for (const w of loose) {
          if (w === u || w === v) continue;
          const W = V[w], q = [W[0] - A[0], W[1] - A[1], W[2] - A[2]];
          const s = (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / L2;
          if (s <= 0 || s >= 1) continue;
          const h = Math.hypot(q[0] - s * d[0], q[1] - s * d[1], q[2] - s * d[2]);
          if (h > 0.008) continue;
          T.splice(j, 1, [u, w, x], [w, v, x]);
          fixed = changed = true;
          break;
        }
      }
    }
    if (!fixed) break;
  }
  if (!changed) return m;
  const out = new Float32Array(T.length * 9);
  T.forEach((t, i) => t.forEach((v, k) => out.set(V[v], i * 9 + k * 3)));
  return out;
}

function writeSTL(parts, label) {
  let n = 0;
  for (const p of parts) n += p.length / 9;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  const head = ('3NITY bambalina ' + label).slice(0, 79);
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i) & 127);
  dv.setUint32(80, n, true);
  let o = 84;
  for (const p of parts) {
    for (let i = 0; i < p.length; i += 9) {
      const ax = p[i], ay = p[i + 1], az = p[i + 2];
      const bx = p[i + 3], by = p[i + 4], bz = p[i + 5];
      const cx = p[i + 6], cy = p[i + 7], cz = p[i + 8];
      const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const l = Math.hypot(nx, ny, nz) || 1;
      for (const v of [nx / l, ny / l, nz / l, ax, ay, az, bx, by, bz, cx, cy, cz]) {
        dv.setFloat32(o, v, true);
        o += 4;
      }
      dv.setUint16(o, 0, true);
      o += 2;
    }
  }
  return buf;
}

const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bambalina';

// Mallas de una bambalina para el proyecto de Bambu Studio: una sola parte si es de
// un color; dos (base y nombre) si el nombre va resaltado.
export function meshesFor(cfg) {
  const r = buildOrnament(cfg);
  const lv = r.slabs.map((sl) => ({ paths: flatPieces(sl.pieces), z0: sl.z0, z1: sl.z1 }));
  const parts = cfg.highlight
    ? [{ rol: 'base', color: cfg.color, tris: terrace(lv.slice(0, 3)) }, { rol: 'nombre', color: cfg.hiColor, tris: terrace(lv.slice(3)) }]
    : [{ rol: 'bambalina', color: cfg.color, tris: terrace(lv) }];
  return { parts, stats: r.stats };
}

// Devuelve [{ nombre, bytes(ArrayBuffer) }] para un ítem del pedido.
export function filesFor(item, index, code, colorName) {
  const cfg = item.cfg;
  const r = buildOrnament(cfg);
  const lv = r.slabs.map((sl) => ({ paths: flatPieces(sl.pieces), z0: sl.z0, z1: sl.z1 }));
  const n = String(index + 1).padStart(2, '0');
  const stem = `${code}_${n}_${plain(cfg.name)}_x${item.qty}`;
  let files;
  if (cfg.highlight) {
    const base = terrace(lv.slice(0, 3));
    const name = terrace(lv.slice(3));
    files = [
      { nombre: `${stem}_base-${plain(colorName(cfg.color))}.stl`, bytes: writeSTL([base], `${cfg.name} base`) },
      { nombre: `${stem}_nombre-${plain(colorName(cfg.hiColor))}.stl`, bytes: writeSTL([name], `${cfg.name} nombre`) },
    ];
  } else {
    files = [{ nombre: `${stem}_${plain(colorName(cfg.color))}.stl`, bytes: writeSTL([terrace(lv)], cfg.name) }];
  }
  return { files, stats: r.stats };
}
