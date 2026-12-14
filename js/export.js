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
      const faces = THREE.ShapeUtils.triangulateShape(outer, holes);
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
  return weld(tris);
}

// Suelda vértices que quedaron a menos de 3 micras (redondeos de Clipper) y quita
// los triángulos que se vuelven degenerados. La soldadura es en planta (x, y) y
// vale para todas las alturas, así una pared nunca queda a medias.
function weld(tris, tol = 0.003) {
  const cell = 0.01;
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
