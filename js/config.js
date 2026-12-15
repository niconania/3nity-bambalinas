// ============================================================
//  CONFIGURACIÓN DEL PORTAL DE BAMBALINAS · 3NITY
//  Todo lo que cambia con el inventario o el negocio está aquí.
// ============================================================
export const CONFIG = {
  // Correo que recibe los pedidos con el proyecto .3mf de Bambu Studio.
  correo: '3nityccs@gmail.com',

  // Cómo se envían los pedidos:
  //  'appsscript' -> Google Apps Script de 3nityccs@gmail.com (ver apps-script/LEEME.md). ~18 MB por correo.
  //  'formsubmit' -> FormSubmit (respaldo). Límite: 10 MB por correo.
  envio: {
    modo: 'appsscript',
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbyU9H1zu3AyxUxrTSYCzOPEolO7vZN-CJKLTh4agLH4qGo4k6zxOM8sOSKjnenCkXHO/exec',
  },

  precio: 4.5, // USD por bambalina
  maxNombre: 14,
  nombreEjemplo: 'Tu nombre',

  // Tipografías script para el nombre (archivo .woff, .ttf u .otf). La primera es la
  // de por defecto. "peso": mm que se engrosa cada trazo para que los finos se
  // puedan imprimir (0 = tal cual). "espacio": separación extra entre letras, en em
  // (si falta, -0.015: un poco más juntas para que la letra corrida se toque).
  // "tamano": solo para mostrarla en pantalla (muestras, carrito), si la letra se ve
  // chica al lado de las otras. No cambia la bambalina.
  letras: [
    { id: 'redonda', nombre: 'Redonda', url: 'https://cdn.jsdelivr.net/npm/@fontsource/pacifico@5.1.0/files/pacifico-latin-400-normal.woff', peso: 0 },
    { id: 'caligrafica', nombre: 'Caligráfica', url: 'fonts/risthi.otf', peso: 0.25, espacio: 0, tamano: 1.45 },
  ],

  // Colores de filamento disponibles (cámbialos según el inventario).
  // metal/rugosidad solo afectan la vista previa 3D.
  colores: [
    { id: 'dorado', nombre: 'Dorado', hex: '#D4A537', metal: 0.85, rugosidad: 0.3, muestra: 'linear-gradient(135deg,#7a5a14 0%,#f6d77a 38%,#c99a2e 62%,#fff1b8 80%,#8a6516 100%)' },
    { id: 'plateado', nombre: 'Plateado', hex: '#CDD2D8', metal: 0.9, rugosidad: 0.26, muestra: 'linear-gradient(135deg,#6b7078 0%,#f4f6f8 38%,#aab0b8 62%,#ffffff 80%,#70757d 100%)' },
    { id: 'rojo', nombre: 'Rojo', hex: '#C0121F', metal: 0.05, rugosidad: 0.4, muestra: 'linear-gradient(135deg,#6e0710 0%,#e8303c 45%,#b10f1b 70%,#7d0912 100%)' },
    { id: 'verde', nombre: 'Verde', hex: '#13803C', metal: 0.05, rugosidad: 0.4, muestra: 'linear-gradient(135deg,#063d1b 0%,#2fb15d 45%,#127a39 70%,#074a20 100%)' },
  ],

  // Métodos de pago que se muestran en el checkout.
  pagos: [
    { id: 'efectivo', nombre: 'Efectivo', detalle: 'Dólares en el stand', moneda: 'USD' },
    { id: 'pagomovil', nombre: 'Pago móvil', detalle: 'Bolívares a tasa BCV', moneda: 'VES' },
    { id: 'zelle', nombre: 'Zelle', detalle: 'Te damos los datos en el stand', moneda: 'USD' },
    { id: 'binance', nombre: 'Binance', detalle: 'USDT', moneda: 'USDT' },
  ],
  notaPago: 'El pago se hace en el stand de 3NITY mostrando tu código de pedido.',

  // Tasa BCV para mostrar el monto en bolívares (la misma fuente que usa la app de 3NITY).
  tasaUrl: 'https://ve.dolarapi.com/v1/dolares/oficial',
};
