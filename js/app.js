import opentype from 'https://cdn.jsdelivr.net/npm/opentype.js@1.3.4/dist/opentype.module.js';
import { CONFIG } from './config.js';
import { setFont, canWrite, buildOrnament, toSVGPath, DIM } from './ornament.js';
import { THEMES, themeById } from './themes.js';
import { Viewer } from './viewer.js';
import { proyecto3mf } from './bambu.js';
import { sendOrder, downloadFiles } from './send.js';

{
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const money = (n) => '$' + n.toFixed(2);
  const bs = (n) => 'Bs ' + n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const color = (id) => CONFIG.colores.find((c) => c.id === id) || CONFIG.colores[0];
  const arrow = (id = 'arr') => `<svg class="arr" aria-hidden="true"><use href="#${id}"/></svg>`;
  const TEST = new URLSearchParams(location.search).has('prueba');
  const KEY = 'tn-bambalinas-v1';

  // ---------- estado ----------
  const freshDraft = (keep = {}) => ({
    name: '', theme: keep.theme || 'copos', rot: keep.rot || 0, font: keep.font || CONFIG.letras[0].id,
    color: keep.color || CONFIG.colores[0].id, highlight: keep.highlight || false,
    hiColor: keep.hiColor || (CONFIG.colores[2] || CONFIG.colores[1]).id,
  });
  let state = { draft: freshDraft(), cart: [], cliente: '', telefono: '', pago: CONFIG.pagos[0].id };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && Array.isArray(saved.cart)) state = { ...state, ...saved, draft: { ...freshDraft(), ...saved.draft } };
  } catch { /* sin almacenamiento */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* lleno o bloqueado */ } };

  let step = 0;
  let viewer = null;
  let current = null; // último resultado de buildOrnament
  let lastKey = '';
  let tasa = null;
  let demoTimer = null;
  const d = () => state.draft;
  const previewCfg = (src = d()) => ({ name: src.name.trim() || CONFIG.nombreEjemplo, theme: src.theme, rot: src.rot, font: src.font });
  const letra = (id) => CONFIG.letras.find((l) => l.id === id) || CONFIG.letras[0];
  const family = (id) => `'Letra ${letra(id).id}', cursive`; // comillas simples: va dentro de style="…"
  document.head.insertAdjacentHTML('beforeend', `<style>${CONFIG.letras.map((l) => `@font-face{font-family:"Letra ${l.id}";src:url("${l.url}");font-display:swap;size-adjust:${Math.round((l.tamano || 1) * 100)}%}`).join('')}</style>`);
  const look = (src = d()) => ({ body: color(src.color), top: src.highlight ? color(src.hiColor) : color(src.color) });
  const count = () => state.cart.reduce((s, i) => s + i.qty, 0);

  $('#unitPrice').textContent = money(CONFIG.precio);
  $('#introPrice').textContent = money(CONFIG.precio);
  $('#name').maxLength = CONFIG.maxNombre;
  if (TEST) $('.stage').insertAdjacentHTML('beforeend', '<div class="testbar">MODO PRUEBA · EL PROYECTO SE DESCARGA, NO SE ENVÍA</div>');

  // ---------- vista 3D ----------
  let buildTimer = null;
  function showCfg(cfgSrc, animate = true) {
    const cfg = previewCfg(cfgSrc);
    const key = JSON.stringify(cfg);
    if (key === lastKey && current) {
      viewer.setLook(look(cfgSrc));
      return;
    }
    lastKey = key;
    current = buildOrnament(cfg);
    current.key = key;
    viewer.show(current, look(cfgSrc), { animate });
    hud(cfgSrc);
  }
  function schedule(delay = 0) {
    clearTimeout(buildTimer);
    $('#busy').classList.add('on');
    buildTimer = setTimeout(() => requestAnimationFrame(() => {
      showCfg(d());
      $('#busy').classList.remove('on');
      if (step === 1) previews();
    }), delay);
  }
  function hud(src = d()) {
    if (!current) return;
    const s = current.stats;
    $('#hudPieces').textContent = s.pieces === 1 ? '1 PIEZA · LISTA PARA IMPRIMIR' : `${s.pieces} PIEZAS`;
    $('#hudBridges').textContent = s.bridges ? `${s.bridges} ${s.bridges === 1 ? 'UNIÓN AUTOMÁTICA' : 'UNIONES AUTOMÁTICAS'}` : 'UNIÓN TOTAL AL ARO';
    $('#hudDims').textContent = `${Math.round(s.ancho)} × ${Math.round(s.alto)} × ${DIM.name.toFixed(1)} MM`;
    $('#hudLetter').textContent = `LETRA ${Math.round(s.letra)} MM`;
    $('#hudRot').textContent = `ROT ${src.rot ? 25 : 0}°`;
    const c = look(src);
    $('#hudColor').textContent = src.highlight ? `${c.body.nombre} + ${c.top.nombre}`.toUpperCase() : c.body.nombre.toUpperCase();
    $('#hudIdx').textContent = String(state.cart.length + 1).padStart(2, '0');
  }

  // ---------- pasos ----------
  const NEXT = ['Elegir fondo', 'Elegir color', 'Agregar al pedido'];
  function go(i) {
    step = Math.max(0, Math.min(2, i));
    $$('.steps button').forEach((b, k) => {
      b.setAttribute('aria-selected', String(k === step));
      b.classList.toggle('done', k < step);
    });
    $$('.step').forEach((s, k) => s.classList.toggle('on', k === step));
    $('#prev').classList.toggle('hidden', step === 0);
    $('#next').innerHTML = step === 2 ? `${NEXT[2]}` : `${NEXT[step]} ${arrow()}`;
    $('#panelBody').scrollTop = 0;
    if (step === 1) previews();
  }
  $$('.steps button').forEach((b) => b.addEventListener('click', () => go(+b.dataset.go)));
  $('#prev').addEventListener('click', () => go(step - 1));
  $('#next').addEventListener('click', () => {
    if (step === 0 && !d().name.trim()) return needName();
    if (step < 2) go(step + 1);
    else addToCart();
  });
  function needName() {
    go(0);
    const w = $('#warn');
    w.textContent = 'Escribe el nombre que llevará tu bambalina.';
    w.classList.remove('hidden');
    $('#name').focus();
  }

  // ---------- nombre ----------
  const nameIn = $('#name');
  // Acentos: en teclados con tecla muerta (´ y luego la vocal) el navegador primero
  // escribe un "´" provisional. No se filtra mientras se compone; un acento suelto
  // al final espera la vocal, y si el teclado los manda por separado ("´e") se
  // juntan en "é".
  const MARCA = { '´': '\u0301', '`': '\u0300', '¨': '\u0308', '~': '\u0303', '^': '\u0302', '\u02DC': '\u0303' };
  const ACENTO = /[´`¨~^\u02DC]/;
  const juntar = (v) => v.normalize('NFC')
    .replace(/([´`¨~^\u02DC])(\p{L})/gu, (m, a, l) => (l + MARCA[a]).normalize('NFC'))
    .replace(/(\p{L})([´`¨~^\u02DC])(?!$)/gu, (m, l, a) => { const c = (l + MARCA[a]).normalize('NFC'); return c.length === 1 ? c : l; })
    .replace(/\p{M}/gu, '');
  let componiendo = false;
  function leerNombre() {
    const removed = new Set();
    const src = juntar(nameIn.value);
    const chars = [...src];
    let out = '', shown = '';
    chars.forEach((ch, i) => {
      if (/[\p{L}' -]/u.test(ch) && canWrite(ch, d().font)) { out += ch; shown += ch; }
      else if (ACENTO.test(ch) && i === chars.length - 1) shown += ch; // espera la vocal
      else removed.add(ch);
    });
    const tidy = (v) => v.replace(/\s{2,}/g, ' ').replace(/^\s+/, '');
    out = tidy(out).slice(0, CONFIG.maxNombre);
    shown = tidy(shown).slice(0, CONFIG.maxNombre + (shown.length > out.length ? 1 : 0));
    if (shown !== nameIn.value) nameIn.value = shown;
    const w = $('#warn');
    if (removed.size) {
      w.textContent = `Solo letras: quitamos ${[...removed].map((c) => (c === ' ' ? 'espacio' : c)).join(' ')}`;
      w.classList.remove('hidden');
    } else w.classList.add('hidden');
    if (d().name === out) return;
    d().name = out;
    $$('#fonts .fs').forEach((el) => { el.textContent = out.trim() || 'Nombre'; });
    $('#count').textContent = `${out.length}/${CONFIG.maxNombre}`;
    save();
    schedule(260);
  }
  nameIn.addEventListener('compositionstart', () => { componiendo = true; });
  nameIn.addEventListener('compositionend', () => { componiendo = false; leerNombre(); });
  nameIn.addEventListener('input', (e) => {
    if (e.isComposing || componiendo) return;
    leerNombre();
  });
  nameIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      nameIn.blur();
      if (d().name.trim()) go(1);
    }
  });
  $$('[data-rot]').forEach((b) => b.addEventListener('click', () => {
    d().rot = +b.dataset.rot;
    renderRot();
    save();
    schedule();
  }));
  function renderRot() {
    $$('[data-rot]').forEach((b) => b.setAttribute('aria-checked', String(+b.dataset.rot === d().rot)));
  }

  // ---------- letra ----------
  const fontsOk = new Set();
  function renderFonts() {
    const list = CONFIG.letras.filter((l) => fontsOk.has(l.id));
    $('#fontBlock').classList.toggle('hidden', list.length < 2);
    if (!fontsOk.has(d().font) && list.length) d().font = list[0].id;
    $('#fonts').innerHTML = list.map((l) => `
      <button type="button" class="opt font" role="radio" data-font="${l.id}" aria-checked="${l.id === d().font}">
        <span class="fs" style="font-family:${family(l.id)}" aria-hidden="true">${esc(d().name.trim() || 'Nombre')}</span>
        <small>${esc(l.nombre)}</small>
      </button>`).join('');
    nameIn.style.fontFamily = family(d().font);
    $$('[data-font]').forEach((b) => b.addEventListener('click', () => {
      if (d().font === b.dataset.font) return;
      d().font = b.dataset.font;
      renderFonts();
      save();
      schedule();
    }));
  }

  // ---------- fondos ----------
  const pvCache = new Map();
  let pvJob = 0;
  function svgFor(r) {
    const cls = ['l0', 'l1', 'l2', 'nm'];
    return `<svg viewBox="-57 -59 114 116" aria-hidden="true">${r.slabs.map((sl, i) => `<path class="${cls[i]}" fill-rule="evenodd" d="${toSVGPath(sl.pieces)}"/>`).join('')}</svg>`;
  }
  function renderThemes() {
    $('#themes').innerHTML = THEMES.map((t) => `
      <button type="button" class="opt" role="radio" data-theme="${t.id}" aria-checked="${t.id === d().theme}" aria-label="${esc(t.nombre)}">
        <span class="check" aria-hidden="true"></span>
        <span class="pv loading"></span>
        <span><strong>${esc(t.corto)}</strong><small>${esc(t.nombre)}</small></span>
      </button>`).join('');
    $$('[data-theme]').forEach((b) => b.addEventListener('click', () => {
      d().theme = b.dataset.theme;
      $$('[data-theme]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      $('#themeName').textContent = themeById(d().theme).nombre;
      save();
      schedule();
    }));
    $('#themeName').textContent = themeById(d().theme).nombre;
  }
  function previews() {
    const job = ++pvJob;
    const base = previewCfg();
    const todo = [];
    for (const t of THEMES) {
      const key = JSON.stringify({ ...base, theme: t.id });
      const el = $(`[data-theme="${t.id}"] .pv`);
      if (!el) continue;
      if (current && current.key === key && !pvCache.has(key)) pvCache.set(key, svgFor(current));
      if (pvCache.has(key)) {
        el.innerHTML = pvCache.get(key);
        el.classList.remove('loading');
      } else {
        el.classList.add('loading');
        todo.push([key, el, t.id]);
      }
    }
    const next = () => {
      if (job !== pvJob || !todo.length) return;
      const [key, el, id] = todo.shift();
      const svg = svgFor(buildOrnament({ ...base, theme: id }));
      if (pvCache.size > 80) pvCache.delete(pvCache.keys().next().value);
      pvCache.set(key, svg);
      el.innerHTML = svg;
      el.classList.remove('loading');
      setTimeout(next, 30);
    };
    setTimeout(next, 80);
  }

  // ---------- colores ----------
  function swatch(c, attr, checked, disabled = false) {
    return `<button type="button" class="sw" role="radio" ${attr}="${c.id}" aria-checked="${checked}" ${disabled ? 'disabled' : ''}><i style="background:${c.muestra}"></i>${esc(c.nombre)}</button>`;
  }
  function renderColors() {
    const s = d();
    if (s.hiColor === s.color) s.hiColor = (CONFIG.colores.find((c) => c.id !== s.color) || CONFIG.colores[0]).id;
    $('#colors').innerHTML = CONFIG.colores.map((c) => swatch(c, 'data-color', c.id === s.color)).join('');
    $('#hiColors').innerHTML = CONFIG.colores.map((c) => swatch(c, 'data-hi', c.id === s.hiColor, c.id === s.color)).join('');
    $('#hiToggle').setAttribute('aria-checked', String(s.highlight));
    $('#hiBlock').classList.toggle('hidden', !s.highlight);
    $('#hiSub').textContent = s.highlight ? `Nombre en ${color(s.hiColor).nombre.toLowerCase()}` : 'Ahora: todo de un solo color';
    const c = look(s);
    $('#summary').innerHTML = s.highlight
      ? `<span class="chip"><i style="background:${c.body.muestra}"></i>Base ${esc(c.body.nombre)}</span><span class="chip"><i style="background:${c.top.muestra}"></i>Nombre ${esc(c.top.nombre)}</span>`
      : `<span class="chip"><i style="background:${c.body.muestra}"></i>Todo ${esc(c.body.nombre)}</span>`;
    $$('[data-color]').forEach((b) => b.addEventListener('click', () => { s.color = b.dataset.color; afterColor(); }));
    $$('[data-hi]').forEach((b) => b.addEventListener('click', () => { s.hiColor = b.dataset.hi; afterColor(); }));
  }
  function afterColor() {
    renderColors();
    save();
    if (viewer) viewer.setLook(look());
    hud();
  }
  $('#hiToggle').addEventListener('click', () => {
    d().highlight = !d().highlight;
    afterColor();
  });

  // ---------- carrito ----------
  function renderCart() {
    const n = count();
    $('#cartCount').textContent = n;
    $('#cartBtn').classList.toggle('has', n > 0);
    hud();
  }
  function describe(cfg) {
    const t = themeById(cfg.theme);
    const parts = [t.corto, `Letra ${letra(cfg.font).nombre.toLowerCase()}`, cfg.rot ? 'Inclinado 25°' : 'Recto'];
    parts.push(cfg.highlight ? `${color(cfg.color).nombre} + nombre ${color(cfg.hiColor).nombre.toLowerCase()}` : color(cfg.color).nombre);
    return parts.join(' · ');
  }
  function addToCart() {
    if (!d().name.trim()) return needName();
    clearTimeout(buildTimer);
    showCfg(d(), false);
    const thumb = viewer.snapshot(240);
    const item = { id: Date.now().toString(36), cfg: { ...d(), name: d().name.trim() }, qty: 1, thumb };
    state.cart.push(item);
    save();
    renderCart();
    const btn = $('#cartBtn');
    btn.classList.remove('bump');
    void btn.offsetWidth;
    btn.classList.add('bump');
    openSaved(item);
  }
  function closeLayer() { $('#layer').innerHTML = ''; }
  function openSaved(item) {
    const n = state.cart.length;
    $('#layer').innerHTML = `
      <div class="scrim" data-close>
        <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="savedT">
          <div class="meta">Bambalina ${String(n).padStart(2, '0')} guardada</div>
          <h2 id="savedT" style="margin-top:8px">Lista para tu pedido</h2>
          <div class="saved">
            <img src="${item.thumb}" alt="">
            <div><div class="n" style="font-family:${family(item.cfg.font)}">${esc(item.cfg.name)}</div><div class="meta" style="margin-top:6px">${esc(describe(item.cfg))}</div>
            <div class="meta" style="margin-top:10px;color:var(--fg-2)">Llevas ${count()} · ${money(count() * CONFIG.precio)}</div></div>
          </div>
          <div class="stack">
            <button type="button" class="btn primary wide" data-act="checkout">Finalizar pedido ${arrow()}</button>
            <button type="button" class="btn ghost wide" data-act="another">+ Crear otra bambalina</button>
          </div>
        </div>
      </div>`;
    $('[data-act=checkout]').addEventListener('click', () => openCheckout());
    $('[data-act=another]').addEventListener('click', () => newDesign());
    $('[data-close]').addEventListener('click', (e) => { if (e.target.hasAttribute('data-close')) closeLayer(); });
    $('[data-act=checkout]').focus();
  }
  function newDesign() {
    closeLayer();
    state.draft = freshDraft(d());
    save();
    nameIn.value = '';
    $('#count').textContent = `0/${CONFIG.maxNombre}`;
    go(0);
    schedule();
    setTimeout(() => nameIn.focus(), 300);
  }

  // ---------- checkout ----------
  async function loadRate() {
    if (tasa) return tasa;
    try {
      const cached = JSON.parse(sessionStorage.getItem('tn-tasa') || 'null');
      if (cached && Date.now() - cached.t < 3 * 3600e3) return (tasa = cached);
    } catch { /* nada */ }
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 8000);
      const j = await (await fetch(CONFIG.tasaUrl, { signal: ctl.signal })).json();
      clearTimeout(timer);
      const v = +j.promedio || +j.venta || +j.compra;
      if (v > 0) {
        tasa = { v, fecha: j.fechaActualizacion || '', t: Date.now() };
        try { sessionStorage.setItem('tn-tasa', JSON.stringify(tasa)); } catch { /* nada */ }
      }
    } catch { /* sin tasa: se mostrará "a tasa BCV" */ }
    return tasa;
  }
  function amountFor(p, total) {
    if (p.moneda === 'VES') return tasa ? bs(total * tasa.v) : 'Tasa BCV';
    if (p.moneda === 'USDT') return `${total.toFixed(2)} USDT`;
    return money(total);
  }

  function openCheckout() {
    clearInterval(demoTimer);
    $('#layer').innerHTML = `
      <div class="page" role="dialog" aria-modal="true" aria-labelledby="coT">
        <div class="wrap">
          <header><button type="button" class="back" data-act="close">${arrow('arl')} Seguir diseñando</button><span class="meta" style="margin-left:auto">Paso final</span></header>
          <div class="meta">Revisa y envía</div>
          <h2 id="coT" style="margin-top:8px">Tu pedido</h2>
          <section class="sec">
            <div class="label">Bambalinas <em id="coCount"></em></div>
            <div class="items" id="coItems"></div>
            <button type="button" class="btn ghost wide add" data-act="another">+ Crear otra bambalina</button>
          </section>
          <section class="sec">
            <div class="label">Tus datos</div>
            <label class="field"><span>Nombre y apellido</span><input id="coName" autocomplete="name" autocapitalize="words" value="${esc(state.cliente)}" placeholder="Ej. María Pérez"></label>
            <label class="field"><span>WhatsApp (opcional)</span><input id="coTel" type="tel" autocomplete="tel" inputmode="tel" value="${esc(state.telefono)}" placeholder="0414 000 0000"></label>
          </section>
          <section class="sec">
            <div class="label">Método de pago</div>
            <div class="pays" id="coPays" role="radiogroup" aria-label="Método de pago"></div>
            <div class="unit"><span>Precio por bambalina</span><b>${money(CONFIG.precio)}</b></div>
          </section>
          <div class="total" id="coTotal"></div>
          <p class="help">${esc(CONFIG.notaPago)}</p>
          <div id="coErr"></div>
          <button type="button" class="btn primary wide" id="coSend" style="margin-top:16px"></button>
        </div>
      </div>`;
    $('[data-act=close]').addEventListener('click', closeLayer);
    $('[data-act=another]').addEventListener('click', newDesign);
    $('#coName').addEventListener('input', (e) => { state.cliente = e.target.value; e.target.removeAttribute('aria-invalid'); save(); });
    $('#coTel').addEventListener('input', (e) => { state.telefono = e.target.value; save(); });
    $('#coSend').addEventListener('click', submit);
    renderCheckout();
    loadRate().then(() => { if ($('#coPays')) renderCheckout(); });
  }
  function renderCheckout() {
    const n = count();
    const total = n * CONFIG.precio;
    $('#coCount').textContent = `${n} ${n === 1 ? 'unidad' : 'unidades'}`;
    $('#coItems').innerHTML = state.cart.length
      ? state.cart.map((it, i) => `
        <div class="item">
          <img src="${it.thumb}" alt="">
          <div>
            <div class="n" style="font-family:${family(it.cfg.font)}">${esc(it.cfg.name)}</div>
            <div class="meta">${String(i + 1).padStart(2, '0')} · ${esc(describe(it.cfg))}</div>
            <div class="ctl">
              <div class="qty"><button type="button" data-q="-1" data-i="${i}" aria-label="Quitar una">-</button><output>${it.qty}</output><button type="button" data-q="1" data-i="${i}" aria-label="Agregar una">+</button></div>
              <button type="button" class="rm" data-rm="${i}">Quitar</button>
              <span class="sub">${money(it.qty * CONFIG.precio)}</span>
            </div>
          </div>
        </div>`).join('')
      : '<p class="help">Tu pedido está vacío. Crea tu primera bambalina.</p>';
    $$('[data-q]').forEach((b) => b.addEventListener('click', () => {
      const it = state.cart[+b.dataset.i];
      it.qty = Math.max(1, Math.min(50, it.qty + +b.dataset.q));
      save(); renderCart(); renderCheckout();
    }));
    $$('[data-rm]').forEach((b) => b.addEventListener('click', () => {
      state.cart.splice(+b.dataset.rm, 1);
      save(); renderCart(); renderCheckout();
    }));
    $('#coPays').innerHTML = CONFIG.pagos.map((p) => `
      <button type="button" class="opt" role="radio" data-pay="${p.id}" aria-checked="${p.id === state.pago}">
        <span class="check" aria-hidden="true"></span>
        <strong>${esc(p.nombre)}</strong>
        <span class="amt">${esc(amountFor(p, total))}</span>
        <small>${esc(p.detalle)}</small>
      </button>`).join('');
    $$('[data-pay]').forEach((b) => b.addEventListener('click', () => { state.pago = b.dataset.pay; save(); renderCheckout(); }));
    const p = CONFIG.pagos.find((x) => x.id === state.pago) || CONFIG.pagos[0];
    const rateLine = p.moneda === 'VES'
      ? (tasa ? `<p>${esc(bs(total * tasa.v))} a tasa BCV ${esc(tasa.v.toLocaleString('es-VE', { maximumFractionDigits: 2 }))} Bs/$</p>` : '<p>En bolívares a la tasa BCV del día.</p>')
      : '';
    $('#coTotal').innerHTML = `
      <div class="meta">${n} × ${money(CONFIG.precio)} · ${esc(p.nombre)}</div>
      <div class="big"><span class="meta" style="color:var(--fg)">Total</span><b>${esc(p.moneda === 'VES' && tasa ? money(total) : amountFor(p, total))}</b></div>${rateLine}`;
    const btn = $('#coSend');
    btn.disabled = !n;
    btn.innerHTML = `Enviar pedido · ${money(total)}`;
  }

  // ---------- envío ----------
  const ALPHA = 'ACDEFHJKMNPRTUVWXY3479';
  function makeCode() {
    const now = new Date();
    const mmdd = String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0');
    let r = '';
    const rnd = crypto.getRandomValues(new Uint32Array(3));
    for (const v of rnd) r += ALPHA[v % ALPHA.length];
    return `BMB-${mmdd}-${r}`;
  }
  const tick = () => new Promise((r) => setTimeout(r, 40));

  async function submit() {
    const err = $('#coErr');
    err.innerHTML = '';
    const nm = state.cliente.trim().replace(/\s+/g, ' ');
    if (nm.split(' ').filter((w) => w.length >= 2).length < 2) {
      $('#coName').setAttribute('aria-invalid', 'true');
      $('#coName').focus();
      err.innerHTML = '<div class="err">Escribe tu nombre y apellido para identificar el pedido.</div>';
      return;
    }
    if (!state.cart.length) return;
    const pago = CONFIG.pagos.find((x) => x.id === state.pago) || CONFIG.pagos[0];
    const n = count();
    const total = n * CONFIG.precio;
    const code = makeCode();

    const layer = document.createElement('div');
    layer.className = 'console';
    layer.innerHTML = `<div class="box"><div class="meta">Pedido ${code}</div><h2 style="margin:8px 0 0;font:700 28px/1 var(--font-display);text-transform:uppercase">Preparando tus modelos</h2>
      <div class="bar">${'<i></i>'.repeat(20)}</div><ul class="log"></ul></div>`;
    document.body.appendChild(layer);
    const log = (t) => { $('.log', layer).insertAdjacentHTML('beforeend', `<li>${esc(t)}</li>`); };
    const progress = (f) => $$('.bar i', layer).forEach((el, k) => el.classList.toggle('on', k < Math.round(f * 20)));

    try {
      const lines = state.cart.map((it, i) => `${String(i + 1).padStart(2, '0')}. ${it.cfg.name} — x${it.qty} — ${describe(it.cfg)}`);
      log('Armando el proyecto de Bambu Studio');
      await tick();
      const proj = await proyecto3mf(state.cart, code, (t) => { log(t); progress(0.6); });
      const bad = proj.stats.filter((s) => s.pieces !== 1).length;
      log(`Verificado: ${proj.placas.length} placa(s)${bad ? ` · ${bad} con más de una pieza` : ' · todo en una pieza'}`);
      progress(0.7);
      const files = [{ nombre: `${code}_bambalinas.3mf`, bytes: proj.bytes }];
      const placas = proj.placas.map((p, i) => `Placa ${i + 1}: base ${color(p.color).nombre} · ${p.n} bambalina(s)`).join('\n');
      const ranuras = CONFIG.colores.map((c, i) => `${i + 1} ${c.nombre}`).join(' · ');
      const order = {
        codigo: code,
        cliente: nm,
        telefono: state.telefono.trim(),
        pago: pago.nombre,
        cantidad: n,
        total,
        totalTexto: `${money(total)} (${n} × ${money(CONFIG.precio)})` + (pago.moneda === 'VES' && tasa ? ` = ${bs(total * tasa.v)} a tasa BCV ${tasa.v}` : ''),
        detalle: lines.join('\n') + '\n\n' + placas,
        notaImpresion: `Un solo archivo .3mf para Bambu Studio (H2D, boquilla 0.4, capa 0.20 mm): una placa por color de base y las de nombre resaltado ya traen la base y el nombre con su filamento asignado. Carga la AMS en este orden: ${ranuras}. Relieve: base ${DIM.base} mm, aro y adornos ${DIM.mid}–${DIM.high} mm, nombre ${DIM.name} mm.`,
      };
      if (TEST) {
        log('Modo prueba: descargando el proyecto en este equipo');
        downloadFiles(files);
      } else {
        await sendOrder(order, files, (t) => log(t));
      }
      progress(1);
      log('Pedido recibido');
      await new Promise((r) => setTimeout(r, 500));
      const lastCart = state.cart;
      state.cart = [];
      state.lastOrder = { code, total, pago: pago.nombre, t: Date.now() };
      save();
      renderCart();
      closeLayer();
      showDone(layer, code, total, pago, lastCart);
    } catch (e) {
      log('Error al enviar');
      $('.box', layer).insertAdjacentHTML('beforeend', `
        <div class="err">No pudimos enviar el pedido: ${esc(e.message || e)}. Revisa tu conexión e inténtalo de nuevo.</div>
        <div class="stack" style="margin-top:16px"><button type="button" class="btn primary wide" data-act="retry">Reintentar</button><button type="button" class="btn ghost wide" data-act="back">Volver al pedido</button></div>`);
      $('[data-act=retry]', layer).addEventListener('click', () => { layer.remove(); submit(); });
      $('[data-act=back]', layer).addEventListener('click', () => layer.remove());
    }
  }

  function showDone(layer, code, total, pago, items) {
    const bsLine = pago.moneda === 'VES' && tasa ? ` · ${bs(total * tasa.v)}` : '';
    layer.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="doneT">
      <div class="meta">Pedido enviado a 3NITY</div>
      <h2 id="doneT" style="margin:8px 0 0;font:700 32px/1 var(--font-display);text-transform:uppercase">Tu bambalina va a la impresora.</h2>
      <div class="code"><span class="meta">Tu código</span><b>${esc(code)}</b></div>
      <p class="help" style="color:var(--fg-2)">Muestra este código en el stand de 3NITY. Total: <b style="color:var(--fg)">${money(total)}${esc(bsLine)}</b> por ${esc(pago.nombre.toLowerCase())}.</p>
      <ul class="done-list">${items.map((it) => `<li><span style="font-family:${family(it.cfg.font)}">${esc(it.cfg.name)}</span><span class="meta">x${it.qty} · ${esc(themeById(it.cfg.theme).corto)}</span></li>`).join('')}</ul>
      <button type="button" class="btn primary wide" data-act="new">Diseñar otra bambalina</button>
    </div>`;
    $('[data-act=new]', layer).addEventListener('click', () => {
      layer.remove();
      newDesign();
    });
  }

  $('#cartBtn').addEventListener('click', () => {
    if (!$('#intro').classList.contains('out')) startApp();
    openCheckout();
  });

  // ---------- intro con demo ----------
  // En pantallas anchas la portada va abajo: el escenario termina donde ella empieza.
  new ResizeObserver(([e]) => document.documentElement.style.setProperty('--intro-h', `${Math.ceil(e.borderBoxSize?.[0]?.blockSize ?? e.target.offsetHeight)}px`)).observe($('#intro'));
  const DEMOS = [
    { name: 'Sofía', theme: 'copos', rot: 0, color: 'dorado', highlight: false },
    { name: 'Jessica', theme: 'mono', rot: 0, color: 'rojo', highlight: false, font: 'caligrafica' },
    { name: 'Mateo', theme: 'estrellas', rot: 1, color: 'plateado', highlight: true, hiColor: 'rojo' },
    { name: 'Jennifer', theme: 'muneco', rot: 1, color: 'verde', highlight: true, hiColor: 'dorado' },
    { name: 'Tony', theme: 'bosque', rot: 1, color: 'plateado', highlight: false, font: 'caligrafica' },
    { name: 'Gabriela', theme: 'mono', rot: 1, color: 'plateado', highlight: true, hiColor: 'rojo', font: 'caligrafica' },
    { name: 'Samuel', theme: 'estrellas', rot: 0, color: 'verde', highlight: true, hiColor: 'dorado' },
    { name: 'Valentina', theme: 'bosque', rot: 0, color: 'dorado', highlight: true, hiColor: 'verde' },
  ].map((x) => ({ ...freshDraft(), ...x, hiColor: x.hiColor || 'rojo' }))
    .filter((x) => CONFIG.colores.some((c) => c.id === x.color) && CONFIG.colores.some((c) => c.id === x.hiColor));
  let demoI = 0;
  function demo() {
    if (!DEMOS.length) return;
    showCfg(DEMOS[demoI++ % DEMOS.length]);
  }
  function startApp() {
    clearInterval(demoTimer);
    document.body.classList.remove('intro-on');
    $('#intro').classList.add('out');
    setTimeout(() => $('#intro').classList.add('hidden'), 600);
    lastKey = '';
    schedule();
  }
  $('#start').addEventListener('click', () => {
    startApp();
    if (!d().name) setTimeout(() => nameIn.focus({ preventScroll: true }), 650);
  });

  // ---------- arranque ----------
  async function boot() {
    nameIn.value = d().name;
    $('#count').textContent = `${d().name.length}/${CONFIG.maxNombre}`;
    renderRot();
    renderThemes();
    renderColors();
    renderCart();
    go(0);
    if (state.cart.length) $('#start').innerHTML = `Seguir diseñando ${arrow()}`;
    const loaded = await Promise.all(CONFIG.letras.map(async (l) => {
      try {
        const buf = await (await fetch(l.url)).arrayBuffer();
        return [l, opentype.parse(buf)];
      } catch { return null; }
    }));
    for (const x of loaded) if (x) { setFont(x[1], x[0].id, x[0].peso || 0, x[0].espacio ?? -0.015); fontsOk.add(x[0].id); }
    if (!fontsOk.size) {
      $('#hint').textContent = 'No se pudo cargar la letra. Revisa tu conexión.';
      return;
    }
    renderFonts();
    viewer = new Viewer($('#gl'), CONFIG.colores);
    demo();
    demoTimer = setInterval(demo, 3600);
    setTimeout(() => { $('#hint').style.opacity = '0'; }, 7000);
  }
  boot();
}
