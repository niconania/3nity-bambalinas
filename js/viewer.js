// Vista previa 3D: la bambalina cuelga de su cordón, gira con el dedo y cada
// cambio se "imprime" con un barrido de escáner verde 3NITY.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SCALE } from './poly.js';
import { DIM } from './ornament.js';

const LIME = 0x44ff02;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function shapesFrom(list) {
  return list.map((ex) => {
    const v = (p) => new THREE.Vector2(p.X / SCALE, p.Y / SCALE);
    const s = new THREE.Shape(ex.outer.map(v));
    s.holes = ex.holes.map((h) => new THREE.Path(h.map(v)));
    return s;
  });
}
export function extrude(list, depth, z = 0) {
  const g = new THREE.ExtrudeGeometry(shapesFrom(list), { depth, bevelEnabled: false, curveSegments: 1, steps: 1 });
  g.translate(0, 0, z);
  return g;
}

function material(c, clip) {
  const m = new THREE.MeshPhysicalMaterial({
    color: c.hex,
    metalness: c.metal,
    roughness: c.rugosidad,
    clearcoat: c.metal > 0.5 ? 0.35 : 0.6,
    clearcoatRoughness: 0.25,
    clippingPlanes: [clip],
  });
  return m;
}

function glowTexture() {
  const cv = document.createElement('canvas');
  cv.width = 8;
  cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, 'rgba(68,255,2,0)');
  gr.addColorStop(0.47, 'rgba(68,255,2,0.55)');
  gr.addColorStop(0.5, 'rgba(230,255,220,1)');
  gr.addColorStop(0.53, 'rgba(68,255,2,0.55)');
  gr.addColorStop(1, 'rgba(68,255,2,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 8, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Textura de "copo pixel": el isotipo de 3NITY.
function isoTexture() {
  const cells = ['..#..#..', '.##..##.', '.######.', '###.###.', '##.####.', '.######.', '..###...', '..#.....', '...#....'];
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#44ff02';
  cells.forEach((row, y) => [...row].forEach((ch, x) => ch === '#' && g.fillRect(4 + x * 7, 2 + y * 7, 7, 7)));
  const t = new THREE.CanvasTexture(cv);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Viewer {
  constructor(canvas, colors) {
    this.canvas = canvas;
    this.colors = colors;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true }));
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.localClippingEnabled = true;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = (this.scene = new THREE.Scene());
    const pm = new THREE.PMREMGenerator(r);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.6;

    this.camera = new THREE.PerspectiveCamera(28, 1, 10, 4000);

    const key = new THREE.DirectionalLight(0xfff3e0, 2.6);
    key.position.set(-60, 85, 150);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 20, far: 450 });
    key.shadow.bias = -0.0004;
    key.shadow.radius = 4;
    const rim = new THREE.DirectionalLight(LIME, 2.2);
    rim.position.set(95, -25, -70);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.6);
    fill.position.set(90, 10, 80);
    scene.add(key, rim, fill, new THREE.AmbientLight(0xffffff, 0.12));

    // pared invisible que solo recibe la sombra calada
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.ShadowMaterial({ opacity: 0.5 }));
    wall.position.z = -34;
    wall.receiveShadow = true;
    scene.add(wall);

    this.spin = new THREE.Group();
    scene.add(this.spin);

    // cordón
    this.thread = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.45, 400, 8),
      new THREE.MeshStandardMaterial({ color: 0xfff8f0, roughness: 0.9 }),
    );
    this.thread.castShadow = true;
    this.spin.add(this.thread);

    // haz del escáner
    this.beam = new THREE.Mesh(
      new THREE.PlaneGeometry(130, 9),
      new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    this.beam.visible = false;
    scene.add(this.beam);

    // nieve pixel de fondo
    this.snow = this.makeSnow();
    scene.add(this.snow);

    this.clipNew = new THREE.Plane(new THREE.Vector3(0, -1, 0), 999);
    this.clipOld = new THREE.Plane(new THREE.Vector3(0, 1, 0), 999);
    this.capMat = new THREE.MeshBasicMaterial({ color: LIME, side: THREE.BackSide, clippingPlanes: [this.clipNew], toneMapped: false });

    this.current = null;
    this.old = null;
    this.scan = null;
    this.yaw = reduced ? 0 : -Math.PI * 1.25;
    this.yawV = 0;
    this.tilt = 0;
    this.lastTouch = -1e9;
    this.t = 0;
    this.bindDrag();

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement);
    this.resize();
    this.clock = new THREE.Clock();
    r.setAnimationLoop(() => this.frame());
  }

  makeSnow() {
    const N = reduced ? 0 : 70;
    const pos = new Float32Array(N * 3);
    this.snowV = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 260;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 260;
      pos[i * 3 + 2] = -30 - Math.random() * 90;
      this.snowV[i] = 3 + Math.random() * 7;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ size: 7, map: isoTexture(), transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
  }

  bindDrag() {
    const c = this.canvas;
    let down = null;
    c.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
      c.setPointerCapture(e.pointerId);
      this.lastTouch = performance.now();
    });
    c.addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      const dt = Math.max(8, performance.now() - down.t);
      this.yaw += dx * 0.011;
      this.yawV = ((dx * 0.011) / dt) * 16;
      this.tilt = Math.max(-0.45, Math.min(0.45, this.tilt + dy * 0.006));
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
      this.lastTouch = performance.now();
    });
    const up = () => { down = null; this.lastTouch = performance.now(); };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
  }

  resize() {
    const p = this.canvas.parentElement;
    const w = p.clientWidth, h = p.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.aimCamera(true);
  }

  // Encuadre según la silueta real del modelo (los adornos pueden salirse del aro).
  aimCamera(now = false) {
    const cam = this.camera;
    const b = this.box || { minX: -DIM.R - 6, maxX: DIM.R + 6, minY: -DIM.R - 4, maxY: DIM.R + 8 };
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    const hw = Math.max(-b.minX, b.maxX, DIM.R + 4);
    const W = 2 * hw + 12, H = b.maxY - b.minY + 18;
    this.camGoal = { d: Math.max(H / 2 / tan, W / 2 / (tan * cam.aspect)), y: (b.maxY + b.minY) / 2 + 2 };
    if (now || !this.camNow) this.camNow = { ...this.camGoal };
    this.placeCamera();
  }
  placeCamera() {
    const { d, y } = this.camNow;
    this.camera.position.set(0, y, d);
    this.camera.lookAt(0, y, 0);
  }

  // Muestra un nuevo modelo. result = buildOrnament(...)
  show(result, look, { animate = true } = {}) {
    const g = new THREE.Group();
    const bodyMat = material(look.body, this.clipNew);
    const topMat = material(look.top, this.clipNew);
    const zc = -DIM.name / 2;
    for (const slab of result.slabs) {
      if (!slab.pieces.length) continue;
      const geo = extrude(slab.pieces, slab.z1 - slab.z0, zc + slab.z0);
      const m = new THREE.Mesh(geo, slab.part === 'name' ? topMat : bodyMat);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      g.add(new THREE.Mesh(geo, this.capMat));
    }
    g.userData = { bodyMat, topMat };
    this.thread.position.set(0, result.stats.hole + 200, 0);
    this.box = result.stats.box;
    this.aimCamera(!this.current);

    if (this.old) this.dispose(this.old);
    this.old = this.current;
    if (this.old) this.old.traverse((o) => {
      if (!o.material) return;
      if (o.material === this.capMat) o.visible = false;
      else o.material.clippingPlanes = [this.clipOld];
    });
    this.current = g;
    this.spin.add(g);

    if (animate && !reduced) {
      this.scan = { t: 0, dur: this.old ? 0.75 : 1.4, from: -DIM.R - 6, to: DIM.R + 16 };
      this.beam.visible = true;
    } else {
      this.finishScan();
    }
  }

  setLook(look) {
    if (!this.current) return;
    const { bodyMat, topMat } = this.current.userData;
    for (const [m, c] of [[bodyMat, look.body], [topMat, look.top]]) {
      m.color.set(c.hex);
      m.metalness = c.metal;
      m.roughness = c.rugosidad;
      m.clearcoat = c.metal > 0.5 ? 0.35 : 0.6;
    }
  }

  finishScan() {
    this.scan = null;
    this.beam.visible = false;
    this.clipNew.constant = 999;
    if (this.old) {
      this.dispose(this.old);
      this.old = null;
    }
  }

  dispose(g) {
    this.spin.remove(g);
    g.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material !== this.capMat) o.material.dispose();
    });
  }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    this.t += dt;
    // giro: inercia del dedo y luego vaivén suave
    const idle = performance.now() - this.lastTouch > 2600;
    if (idle && !reduced) {
      const target = Math.sin(this.t * 0.5) * 0.5;
      this.yawV *= 0.9;
      const wrapped = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
      this.yaw = wrapped + (target - wrapped) * Math.min(1, dt * 1.6) + this.yawV;
      this.tilt += (0 - this.tilt) * Math.min(1, dt * 2);
    } else {
      this.yaw += this.yawV;
      this.yawV *= 0.92;
    }
    this.spin.rotation.set(this.tilt, this.yaw, reduced ? 0 : Math.sin(this.t * 0.9) * 0.025);
    if (this.camGoal && this.camNow) {
      const k = reduced ? 1 : Math.min(1, dt * 4);
      this.camNow.d += (this.camGoal.d - this.camNow.d) * k;
      this.camNow.y += (this.camGoal.y - this.camNow.y) * k;
      this.placeCamera();
    }

    if (this.scan) {
      const s = this.scan;
      s.t += dt / s.dur;
      const e = s.t < 0.5 ? 2 * s.t * s.t : 1 - (-2 * s.t + 2) ** 2 / 2;
      const y = s.from + (s.to - s.from) * Math.min(1, e);
      this.clipNew.constant = y;
      this.clipOld.constant = -y;
      this.beam.position.set(0, y, 12);
      this.beam.material.opacity = Math.sin(Math.min(1, s.t) * Math.PI) * 0.9 + 0.1;
      if (s.t >= 1) this.finishScan();
    }

    if (this.snow.geometry.attributes.position.count) {
      const p = this.snow.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) - this.snowV[i] * dt;
        if (y < -130) y = 130;
        p.setY(i, y);
        p.setX(i, p.getX(i) + Math.sin(this.t * 0.6 + i) * dt * 2);
      }
      p.needsUpdate = true;
    }
    this.renderer.render(this.scene, this.camera);
  }

  // Foto de frente para la miniatura del pedido.
  snapshot(size = 320) {
    const keep = [this.spin.rotation.x, this.spin.rotation.y, this.spin.rotation.z, this.snow.visible];
    if (this.scan) this.finishScan();
    this.spin.rotation.set(0, 0.32, 0);
    this.snow.visible = false;
    // render cuadrado propio, encuadrado a la silueta del modelo
    const r = this.renderer, cam = this.camera;
    const prev = r.getSize(new THREE.Vector2()), pr = r.getPixelRatio(), aspect = cam.aspect;
    r.setPixelRatio(1);
    r.setSize(size, size, false);
    cam.aspect = 1;
    cam.updateProjectionMatrix();
    const b = this.box || { minX: -DIM.R, maxX: DIM.R, minY: -DIM.R, maxY: DIM.R + 8 };
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    const hw = Math.max(-b.minX, b.maxX);
    const d = (Math.max(2 * hw, b.maxY - b.minY) / 2 / tan) * 1.2;
    const cy = (b.maxY + b.minY) / 2;
    cam.position.set(0, cy, d);
    cam.lookAt(0, cy, 0);
    r.render(this.scene, cam);
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const g = cv.getContext('2d');
    g.fillStyle = '#1E1F1E';
    g.fillRect(0, 0, size, size);
    g.drawImage(r.domElement, 0, 0, size, size);
    r.setPixelRatio(pr);
    r.setSize(prev.x, prev.y, false);
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
    if (this.camNow) this.placeCamera();
    this.spin.rotation.set(keep[0], keep[1], keep[2]);
    this.snow.visible = keep[3];
    return cv.toDataURL('image/jpeg', 0.82);
  }

}
