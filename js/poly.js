// Operaciones 2D sobre polígonos (en milímetros) usando Clipper.
// Clipper trabaja con enteros: 1 mm = 1000 unidades.
const C = window.ClipperLib;
export const SCALE = 1000;
const NZ = C.PolyFillType.pftNonZero;

// [[x,y], ...] en mm  ->  camino de Clipper
export const P = (pts) => pts.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
// camino de Clipper -> [[x,y], ...] en mm
export const F = (path) => path.map((p) => [p.X / SCALE, p.Y / SCALE]);

// Acepta caminos sueltos, listas de caminos o listas anidadas, y devuelve una lista plana de caminos.
function norm(x, out = []) {
  if (!x || !x.length) return out;
  if (x[0] && x[0].X !== undefined) {
    if (x.length > 2) out.push(x);
    return out;
  }
  for (const y of x) norm(y, out);
  return out;
}
function run(type, subj, clip) {
  const c = new C.Clipper();
  c.StrictlySimple = true;
  c.PreserveCollinear = true;
  c.AddPaths(norm(subj), C.PolyType.ptSubject, true);
  const cl = norm(clip);
  if (cl.length) c.AddPaths(cl, C.PolyType.ptClip, true);
  const out = new C.Paths();
  c.Execute(type, out, NZ, NZ);
  return out;
}
export const union = (...sets) => run(C.ClipType.ctUnion, sets, null);
export const diff = (a, b) => run(C.ClipType.ctDifference, a, b);
export const inter = (a, b) => run(C.ClipType.ctIntersection, a, b);

// Desplaza un contorno cerrado (positivo engorda, negativo adelgaza).
export function offset(paths, mm, join = C.JoinType.jtRound) {
  const co = new C.ClipperOffset(3, 0.02 * SCALE);
  co.AddPaths(norm(paths), join, C.EndType.etClosedPolygon);
  const out = new C.Paths();
  co.Execute(out, mm * SCALE);
  return out;
}
export const miter = C.JoinType.jtMiter;

// Convierte líneas abiertas en trazos con puntas redondeadas.
export function stroke(lines, width, round = true) {
  const co = new C.ClipperOffset(3, 0.02 * SCALE);
  co.AddPaths(lines.map(P), C.JoinType.jtRound, round ? C.EndType.etOpenRound : C.EndType.etOpenSquare);
  const out = new C.Paths();
  co.Execute(out, (width / 2) * SCALE);
  return out;
}

// Elimina "astillas" más finas que 2*mm (apertura morfológica).
export const opening = (paths, mm) => offset(offset(paths, -mm), mm);

export const area = (path) => C.Clipper.Area(path) / (SCALE * SCALE);
export const clean = (paths, mm = 0.01) => C.Clipper.CleanPolygons(paths, mm * SCALE);

// Une todo y devuelve componentes conexas: [{outer, holes}] en caminos de Clipper.
export function pieces(paths) {
  const c = new C.Clipper();
  c.StrictlySimple = true;
  c.PreserveCollinear = true;
  c.AddPaths(norm(paths), C.PolyType.ptSubject, true);
  const tree = new C.PolyTree();
  c.Execute(C.ClipType.ctUnion, tree, NZ, NZ);
  const res = [];
  const walk = (node) => {
    for (const outer of node.Childs()) {
      const ex = { outer: outer.Contour(), holes: [] };
      for (const h of outer.Childs()) {
        ex.holes.push(h.Contour());
        walk(h);
      }
      res.push(ex);
    }
  };
  walk(tree);
  return res;
}
export const pieceArea = (ex) => area(ex.outer) + ex.holes.reduce((s, h) => s + area(h), 0);
export const flatPieces = (list) => list.flatMap((ex) => [ex.outer, ...ex.holes]);

// ---------- primitivas (devuelven [[x,y]] en mm) ----------
export function circle(cx, cy, r, n = 0) {
  n = n || Math.max(24, Math.min(160, Math.round(r * 5)));
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}
export function ellipse(cx, cy, rx, ry, rot = 0, n = 64) {
  const pts = [];
  const c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    pts.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return pts;
}
export function star(cx, cy, ro, ri, n = 5, rot = Math.PI / 2) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? ri : ro;
    const a = rot + (i * Math.PI) / n;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}
export const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
export function transform(pts, { x = 0, y = 0, rot = 0, sx = 1, sy = sx } = {}) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return pts.map(([px, py]) => {
    const X = px * sx, Y = py * sy;
    return [x + X * c - Y * s, y + X * s + Y * c];
  });
}
// Rota caminos de Clipper alrededor del origen.
export function rotatePaths(paths, rot) {
  if (!rot) return paths;
  const c = Math.cos(rot), s = Math.sin(rot);
  return paths.map((p) => p.map(({ X, Y }) => ({ X: Math.round(X * c - Y * s), Y: Math.round(X * s + Y * c) })));
}

// Distancia mínima entre dos conjuntos de contornos (caminos de Clipper).
// Devuelve { d, a:[x,y], b:[x,y] } en mm, con a en A y b en B.
export function nearest(A, B) {
  let best = { d: Infinity, a: null, b: null };
  const segs = [];
  for (const path of B) {
    for (let i = 0; i < path.length; i++) {
      const p = path[i], q = path[(i + 1) % path.length];
      segs.push([p.X / SCALE, p.Y / SCALE, q.X / SCALE, q.Y / SCALE]);
    }
  }
  for (const path of A) {
    for (const v of path) {
      const x = v.X / SCALE, y = v.Y / SCALE;
      for (const [x1, y1, x2, y2] of segs) {
        const dx = x2 - x1, dy = y2 - y1;
        const L = dx * dx + dy * dy;
        let t = L ? ((x - x1) * dx + (y - y1) * dy) / L : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = x1 + t * dx, py = y1 + t * dy;
        const d = (x - px) ** 2 + (y - py) ** 2;
        if (d < best.d) best = { d, a: [x, y], b: [px, py] };
      }
    }
  }
  best.d = Math.sqrt(best.d);
  return best;
}
