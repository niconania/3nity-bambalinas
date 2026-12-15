// Proyecto de Bambu Studio (.3mf) con todo el pedido, listo para imprimir con AMS:
// - cada bambalina es un objeto; si el nombre va resaltado tiene dos partes (base y
//   nombre), cada una con su filamento ya asignado;
// - los filamentos van en un orden fijo (el de CONFIG.colores): se carga la AMS una
//   vez en ese orden y sirve para todos los pedidos;
// - una placa por color de base (si no caben, sigue en otra placa del mismo color).
import { zipSync, strToU8 } from 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js';
import { CONFIG } from './config.js';
import { meshesFor } from './export.js';

const APP = 'BambuStudio-02.09.02.65';
const STRIDE = 1.2; // Bambu Studio separa las placas 1/5 del tamaño de la cama
const CELL = 100; // mm por bambalina (~85 × 88 mm + aire)

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v) => {
  const s = (Math.round(v * 1000) / 1000).toString();
  return s === '-0' ? '0' : s;
};
let uuidN = 0;
const uuid = (tag) => {
  const h = (++uuidN).toString(16).padStart(8, '0');
  return `${h}-${tag}-4000-8000-${Date.now().toString(16).slice(-12).padStart(12, '0')}`;
};

// Triángulos sueltos -> vértices únicos + índices
function indexMesh(tris) {
  const map = new Map(), verts = [], idx = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < tris.length; i += 3) {
    const x = tris[i], y = tris[i + 1], z = tris[i + 2];
    const k = num(x) + ' ' + num(y) + ' ' + num(z);
    let id = map.get(k);
    if (id === undefined) {
      id = verts.length;
      map.set(k, id);
      verts.push(k);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    idx.push(id);
  }
  return { verts, idx, box: { minX, minY, maxX, maxY } };
}

function meshXml(id, m) {
  const out = [` <object id="${id}" p:UUID="${uuid('81cb')}" type="model">\n  <mesh>\n   <vertices>\n`];
  for (const v of m.verts) {
    const [x, y, z] = v.split(' ');
    out.push(`    <vertex x="${x}" y="${y}" z="${z}"/>\n`);
  }
  out.push('   </vertices>\n   <triangles>\n');
  for (let i = 0; i < m.idx.length; i += 3) {
    const a = m.idx[i], b = m.idx[i + 1], c = m.idx[i + 2];
    if (a === b || b === c || a === c) continue;
    out.push(`    <triangle v1="${a}" v2="${b}" v3="${c}"/>\n`);
  }
  out.push('   </triangles>\n  </mesh>\n </object>\n');
  return out.join('');
}

const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">\n';

// Placas en la misma cuadrícula que usa Bambu Studio
function plateCols(n) {
  const v = Math.sqrt(n), r = Math.round(v);
  return v > r ? r + 1 : r;
}

let plantilla = null;
async function settings() {
  if (!plantilla) plantilla = await (await fetch(new URL('../bambu/h2d-0.4.json', import.meta.url), { cache: 'no-cache' })).json();
  return JSON.parse(JSON.stringify(plantilla));
}

// items: [{ cfg, qty }] · devuelve { bytes, placas: [{ color, n }], ranuras: [nombres] }
export async function proyecto3mf(items, code, onStep) {
  const colores = CONFIG.colores;
  const slot = (id) => Math.max(0, colores.findIndex((c) => c.id === id)) + 1;
  const cfgJson = await settings();
  const [bx0, by0, bx1, by1] = (() => {
    const pts = cfgJson.printable_area.map((p) => p.split('x').map(Number));
    return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
  })();
  // zona que alcanzan las dos boquillas (H2D) y sin la zona reservada del fondo
  let ax0 = bx0, ax1 = bx1;
  for (const a of cfgJson.extruder_printable_area || []) {
    const xs = a.split(',').map((p) => +p.split('x')[0]);
    ax0 = Math.max(ax0, Math.min(...xs));
    ax1 = Math.min(ax1, Math.max(...xs));
  }
  let ay1 = by1;
  const wrap = (cfgJson.wrapping_exclude_area || []).map((p) => +p.split('x')[1]);
  if (wrap.length) ay1 = Math.min(ay1, Math.min(...wrap));
  const cols = Math.max(1, Math.floor((ax1 - ax0) / CELL)), rows = Math.max(1, Math.floor((ay1 - by0) / CELL));
  const gx0 = ax0 + (ax1 - ax0 - cols * CELL) / 2, gy0 = by0 + (ay1 - by0 - rows * CELL) / 2;

  // 1) mallas, una vez por diseño
  const files = {};
  const objects = []; // { id, name, parts: [{ id, rol, slot }], box, item }
  let nextId = 1;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    onStep?.(`Modelo ${i + 1}/${items.length} · ${it.cfg.name}`);
    await new Promise((r) => setTimeout(r, 0));
    const { parts, stats } = meshesFor(it.cfg);
    let xml = HEAD + ` <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n`;
    const ps = [];
    let box = null;
    for (const p of parts) {
      const m = indexMesh(p.tris);
      const id = nextId++;
      xml += meshXml(id, m);
      ps.push({ id, rol: p.rol, slot: slot(p.color), faces: m.idx.length / 3 });
      box = box ? { minX: Math.min(box.minX, m.box.minX), minY: Math.min(box.minY, m.box.minY), maxX: Math.max(box.maxX, m.box.maxX), maxY: Math.max(box.maxY, m.box.maxY) } : m.box;
    }
    xml += ' </resources>\n <build/>\n</model>\n';
    const file = `3D/Objects/object_${i + 1}.model`;
    files[file] = strToU8(xml);
    objects.push({ id: nextId++, file, name: it.cfg.name, parts: ps, box, item: it, stats });
  }

  // 2) placas: por color de base, en el orden de los colores
  const units = [];
  objects.forEach((o) => {
    for (let k = 0; k < o.item.qty; k++) units.push({ o, inst: k });
  });
  units.sort((a, b) => slot(a.o.item.cfg.color) - slot(b.o.item.cfg.color));
  const plates = [];
  const multi = (u) => u.o.parts.length > 1;
  for (const u of units) {
    const c = u.o.item.cfg.color;
    let pl = plates[plates.length - 1];
    // con dos colores, una celda queda para la torre de purga
    const cap = pl ? cols * rows - (pl.units.some(multi) || multi(u) ? 1 : 0) : 0;
    if (!pl || pl.color !== c || pl.units.length >= cap) {
      pl = { color: c, units: [] };
      plates.push(pl);
    }
    pl.units.push(u);
  }
  const pc = plateCols(plates.length);
  const items3mf = [];
  const instances = new Map(); // object id -> [{ plate, tx, ty }]
  const towers = { x: [], y: [] };
  plates.forEach((pl, pi) => {
    const ox = (pi % pc) * (bx1 - bx0) * STRIDE, oy = -Math.floor(pi / pc) * (by1 - by0) * STRIDE;
    const multiPl = pl.units.some(multi);
    // celdas de arriba hacia abajo, de izquierda a derecha; la primera (arriba a la
    // izquierda) queda para la torre de purga si la placa lleva dos colores
    const cells = [];
    for (let r = rows - 1; r >= 0; r--) for (let c = 0; c < cols; c++) cells.push([c, r]);
    if (multiPl) {
      const [c0, r0] = cells.shift();
      towers.x.push(String(Math.round(gx0 + c0 * CELL + 20)));
      towers.y.push(String(Math.round(gy0 + r0 * CELL + 20)));
    } else {
      towers.x.push(String(cfgJson.wipe_tower_x?.[0] ?? 15));
      towers.y.push(String(cfgJson.wipe_tower_y?.[0] ?? 220));
    }
    pl.units.forEach((u, k) => {
      const [c, r] = cells[k];
      const cx = gx0 + (c + 0.5) * CELL, cy = gy0 + (r + 0.5) * CELL;
      const b = u.o.box;
      const tx = ox + cx - (b.minX + b.maxX) / 2, ty = oy + cy - (b.minY + b.maxY) / 2;
      if (!instances.has(u.o.id)) instances.set(u.o.id, []);
      instances.get(u.o.id).push({ plate: pi, tx, ty });
    });
  });

  // 3) modelo principal
  let main = HEAD + ` <metadata name="Application">${APP}</metadata>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <metadata name="Title">${esc('Pedido ' + code)}</metadata>\n <resources>\n`;
  for (const o of objects) {
    main += `  <object id="${o.id}" p:UUID="${uuid('61cb')}" type="model">\n   <components>\n`;
    for (const p of o.parts) main += `    <component p:path="/${o.file}" objectid="${p.id}" p:UUID="${uuid('b206')}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n`;
    main += '   </components>\n  </object>\n';
  }
  main += ` </resources>\n <build p:UUID="${uuid('22b5')}">\n`;
  for (const o of objects) {
    for (const ins of instances.get(o.id) || []) {
      main += `  <item objectid="${o.id}" p:UUID="${uuid('b1ec')}" transform="1 0 0 0 1 0 0 0 1 ${num(ins.tx)} ${num(ins.ty)} 0" printable="1"/>\n`;
      items3mf.push({ o, ins });
    }
  }
  main += ' </build>\n</model>\n';
  files['3D/3dmodel.model'] = strToU8(main);

  // 4) ajustes de cada objeto y de cada placa
  let ms = '<?xml version="1.0" encoding="UTF-8"?>\n<config>\n';
  for (const o of objects) {
    ms += `  <object id="${o.id}">\n    <metadata key="name" value="${esc(o.name)}"/>\n    <metadata key="extruder" value="${o.parts[0].slot}"/>\n`;
    for (const p of o.parts) {
      const nombre = p.rol === 'bambalina' ? o.name : `${o.name} · ${p.rol}`;
      ms += `    <part id="${p.id}" subtype="normal_part">\n      <metadata key="name" value="${esc(nombre)}"/>\n      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n      <metadata key="extruder" value="${p.slot}"/>\n      <mesh_stat face_count="${p.faces}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>\n    </part>\n`;
    }
    ms += '  </object>\n';
  }
  let ident = 100;
  plates.forEach((pl, pi) => {
    const nombre = colores.find((c) => c.id === pl.color)?.nombre || pl.color;
    const iguales = plates.filter((p) => p.color === pl.color);
    const parte = iguales.length > 1 ? ` ${iguales.indexOf(pl) + 1}/${iguales.length}` : '';
    ms += `  <plate>\n    <metadata key="plater_id" value="${pi + 1}"/>\n    <metadata key="plater_name" value="${esc('Base ' + nombre + parte)}"/>\n    <metadata key="locked" value="false"/>\n    <metadata key="filament_map_mode" value="Auto For Flush"/>\n`;
    for (const o of objects) {
      (instances.get(o.id) || []).forEach((ins, k) => {
        if (ins.plate !== pi) return;
        ms += `    <model_instance>\n      <metadata key="object_id" value="${o.id}"/>\n      <metadata key="instance_id" value="${k}"/>\n      <metadata key="identify_id" value="${ident++}"/>\n    </model_instance>\n`;
      });
    }
    ms += '  </plate>\n';
  });
  ms += '  <assemble>\n  </assemble>\n</config>\n';
  files['Metadata/model_settings.config'] = strToU8(ms);

  // 5) impresora y filamentos: un filamento por color, en el orden de CONFIG.colores
  if (colores.length !== cfgJson.filament_settings_id.length) throw new Error('La plantilla de Bambu Studio tiene ' + cfgJson.filament_settings_id.length + ' filamentos y hay ' + colores.length + ' colores');
  cfgJson.filament_colour = colores.map((c) => c.hex.toUpperCase());
  cfgJson.filament_multi_colour = cfgJson.filament_colour.slice();
  cfgJson.filament_colour_type = colores.map(() => '0');
  cfgJson.enable_prime_tower = '1';
  cfgJson.wipe_tower_x = towers.x;
  cfgJson.wipe_tower_y = towers.y;
  files['Metadata/project_settings.config'] = strToU8(JSON.stringify(cfgJson, null, 4));
  files['Metadata/slice_info.config'] = strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<config>\n  <header>\n    <header_item key="X-BBL-Client-Type" value="slicer"/>\n    <header_item key="X-BBL-Client-Version" value="02.09.02.65"/>\n  </header>\n</config>\n');

  // 6) paquete
  files['[Content_Types].xml'] = strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n <Default Extension="png" ContentType="image/png"/>\n <Default Extension="gcode" ContentType="text/x.gcode"/>\n</Types>\n');
  files['_rels/.rels'] = strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>\n');
  files['3D/_rels/3dmodel.model.rels'] = strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n' +
    objects.map((o, k) => ` <Relationship Target="/${o.file}" Id="rel-${k + 1}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n`).join('') + '</Relationships>\n');

  onStep?.('Empaquetando el proyecto de Bambu Studio');
  await new Promise((r) => setTimeout(r, 0));
  const bytes = zipSync(files, { level: 6 });
  return {
    bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    placas: plates.map((p) => ({ color: p.color, n: p.units.length })),
    stats: objects.map((o) => o.stats),
  };
}
