// ============================================================
//  3NITY · Receptor de pedidos de bambalinas
//  Recibe el pedido del portal y lo manda por correo con los STL adjuntos.
//  Instrucciones de instalación: ver LEEME.md en esta misma carpeta.
// ============================================================

const PARA = '3nityccs@gmail.com';

// Si lo pones en true, además del correo guarda una copia de los STL en una
// carpeta de Google Drive llamada "Bambalinas 3NITY" (una subcarpeta por pedido).
const GUARDAR_EN_DRIVE = false;

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    const adjuntos = (d.archivos || []).map((a) =>
      Utilities.newBlob(Utilities.base64Decode(a.base64), 'model/stl', a.nombre)
    );

    const filas = [
      ['Pedido', d.codigo],
      ['Cliente', d.cliente],
      ['WhatsApp', d.telefono || '—'],
      ['Método de pago', d.pago],
      ['Total', d.totalTexto],
      ['Bambalinas', d.cantidad],
      ['Detalle', d.detalle],
      ['Impresión', d.notaImpresion],
      ['Archivos', adjuntos.map((b) => b.getName()).join('\n')],
    ];
    const esc = (s) => String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
    const html =
      '<table style="border-collapse:collapse;font:14px Arial,sans-serif">' +
      filas.map(([k, v]) =>
        '<tr><td style="padding:6px 12px;border:1px solid #ddd;background:#f5f5f5;font-weight:bold;vertical-align:top">' + esc(k) +
        '</td><td style="padding:6px 12px;border:1px solid #ddd">' + esc(v) + '</td></tr>'
      ).join('') +
      '</table>';

    MailApp.sendEmail({
      to: PARA,
      subject: 'Pedido ' + d.codigo + ' · ' + d.cantidad + ' bambalina(s) · ' + d.totalTexto + (d.parte ? ' (' + d.parte + ')' : ''),
      htmlBody: html,
      attachments: adjuntos,
      name: '3NITY Bambalinas',
    });

    if (GUARDAR_EN_DRIVE) {
      const raiz = carpeta_(DriveApp.getRootFolder(), 'Bambalinas 3NITY');
      const sub = carpeta_(raiz, d.codigo + ' · ' + d.cliente);
      adjuntos.forEach((b) => sub.createFile(b));
    }
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

// Para comprobar en el navegador que la URL funciona.
function doGet() {
  return json_({ ok: true, servicio: '3NITY bambalinas' });
}

function carpeta_(padre, nombre) {
  const it = padre.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : padre.createFolder(nombre);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
