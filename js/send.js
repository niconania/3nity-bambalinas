// Envío del pedido al correo de 3NITY con el proyecto de Bambu Studio adjunto.
import { CONFIG } from './config.js';

// Límites por correo, con margen: FormSubmit admite 10 MB; Gmail (Apps Script), 25 MB.
const LIMITE_FORMSUBMIT = 9 * 1024 * 1024;
const LIMITE_GMAIL = 18 * 1024 * 1024;

// Reparte los archivos en tandas que quepan en un correo.
function tandas(files, limite) {
  const out = [[]];
  let size = 0;
  for (const f of files) {
    if (size + f.bytes.byteLength > limite && out[out.length - 1].length) {
      out.push([]);
      size = 0;
    }
    out[out.length - 1].push(f);
    size += f.bytes.byteLength;
  }
  return out;
}

function campos(order, parte) {
  const c = {
    _subject: `Pedido ${order.codigo} · ${order.cantidad} bambalina(s) · $${order.total.toFixed(2)}${parte}`,
    _template: 'table',
    _captcha: 'false',
    Pedido: order.codigo,
    Cliente: order.cliente,
    'Método de pago': order.pago,
    Total: order.totalTexto,
    Bambalinas: String(order.cantidad),
    Detalle: order.detalle,
    'Impresión': order.notaImpresion,
  };
  if (order.telefono) c.WhatsApp = order.telefono;
  return c;
}
const tipo = (nombre) => (/\.3mf$/i.test(nombre) ? 'model/3mf' : 'model/stl');
const stl = (f) => new File([f.bytes], f.nombre, { type: tipo(f.nombre) });

// Vía 1: FormSubmit por AJAX (rápido y con respuesta clara).
async function ajax(fields, grupo) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  grupo.forEach((f, k) => fd.append(`attachment${k + 1}`, stl(f)));
  const res = await fetch(`https://formsubmit.co/ajax/${CONFIG.correo}`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: fd,
    signal: AbortSignal.timeout(40000),
  });
  let data = {};
  try { data = await res.json(); } catch { /* respuesta vacía */ }
  if (res.ok && String(data.success) === 'true') return;
  const err = new Error(data.message || `El servidor de correo respondió ${res.status}`);
  // FormSubmit pide activar el formulario la primera vez: reintentar no sirve.
  if (/activat/i.test(data.message || '')) {
    err.message = 'el correo de pedidos de 3NITY todavía no está activado (revisa la bandeja de 3nityccs@gmail.com y pulsa "Activate Form")';
    err.definitivo = true;
  }
  throw err;
}

// Vía 2: el formulario clásico de FormSubmit (adjuntos documentados), dentro de un
// iframe oculto. Al terminar, FormSubmit redirige a gracias.html de este sitio y así
// sabemos que llegó.
function formulario(fields, grupo) {
  return new Promise((resolve, reject) => {
    const id = 'tn' + Date.now();
    const frame = Object.assign(document.createElement('iframe'), { name: id, hidden: true });
    const form = Object.assign(document.createElement('form'), {
      action: `https://formsubmit.co/${CONFIG.correo}`, method: 'POST', enctype: 'multipart/form-data', target: id, hidden: true,
    });
    const add = (name, value) => form.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
    for (const [k, v] of Object.entries(fields)) add(k, v);
    add('_next', new URL('gracias.html', location.href).href);
    grupo.forEach((f, k) => {
      const input = Object.assign(document.createElement('input'), { type: 'file', name: `attachment${k + 1}` });
      const dt = new DataTransfer();
      dt.items.add(stl(f));
      input.files = dt.files;
      form.append(input);
    });
    const done = (ok, msg) => {
      clearTimeout(timer);
      setTimeout(() => { frame.remove(); form.remove(); }, 500);
      ok ? resolve() : reject(new Error(msg));
    };
    const timer = setTimeout(() => done(false, 'El correo tardó demasiado en responder'), 90000);
    frame.addEventListener('load', () => {
      try {
        if (frame.contentWindow.location.pathname.endsWith('gracias.html')) done(true);
      } catch { /* todavía en formsubmit.co */ }
    });
    document.body.append(frame, form);
    form.submit();
  });
}

async function porFormSubmit(order, files, onStep) {
  const grupos = tandas(files, LIMITE_FORMSUBMIT);
  for (let i = 0; i < grupos.length; i++) {
    const parte = grupos.length > 1 ? ` (parte ${i + 1} de ${grupos.length})` : '';
    onStep?.(`ENVIANDO A 3NITY${parte.toUpperCase()}`);
    const fields = campos(order, parte);
    try {
      await ajax(fields, grupos[i]);
    } catch (e) {
      if (e.definitivo) throw e;
      onStep?.('REINTENTANDO POR OTRA VÍA');
      await formulario(fields, grupos[i]);
    }
  }
}

const b64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

async function porAppsScript(order, files, onStep) {
  const grupos = tandas(files, LIMITE_GMAIL);
  for (let i = 0; i < grupos.length; i++) {
    const parte = grupos.length > 1 ? `parte ${i + 1} de ${grupos.length}` : '';
    onStep?.(`ENVIANDO A 3NITY${parte ? ` (${parte.toUpperCase()})` : ''}`);
    const body = JSON.stringify({
      ...order,
      parte,
      archivos: grupos[i].map((f) => ({ nombre: f.nombre, base64: b64(f.bytes) })),
    });
    // text/plain evita la verificación previa de CORS de Google
    let res;
    try {
      res = await fetch(CONFIG.envio.appsScriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body,
        signal: AbortSignal.timeout(120000),
      });
    } catch (e) {
      throw new Error(e.name === 'TimeoutError' ? 'el correo tardó demasiado en responder' : 'no hay conexión con el servidor de correo');
    }
    const data = await res.json().catch(() => ({}));
    if (!data.ok) throw new Error(data.error || 'no se pudo enviar el correo');
  }
}

export async function sendOrder(order, files, onStep) {
  if (CONFIG.envio.modo === 'appsscript' && CONFIG.envio.appsScriptUrl) return porAppsScript(order, files, onStep);
  return porFormSubmit(order, files, onStep);
}

// Modo prueba: descarga los archivos en este dispositivo en lugar de enviarlos.
export function downloadFiles(files) {
  files.forEach((f, i) => {
    setTimeout(() => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([f.bytes], { type: tipo(f.nombre) }));
      a.download = f.nombre;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    }, i * 350);
  });
}
