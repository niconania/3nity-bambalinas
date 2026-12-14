# 3NITY · Diseña tu bambalina

Portal móvil para el bazar: el cliente escribe su nombre, elige fondo, posición y
color, ve la bambalina en 3D mientras la diseña, arma su pedido (todas las que
quiera) y lo envía. Los modelos STL llegan al correo **3nityccs@gmail.com** listos
para Bambu Studio.

Es un sitio estático (HTML, CSS y JavaScript, sin servidor propio): se puede
publicar gratis en GitHub Pages igual que el proyecto de encargos.

---

## Cómo es cada bambalina

- Aro de **80 mm** con colgante; algunos adornos se salen del aro a propósito
  (los copos grandes, las estrellas, la luna, el pino, el muñeco, el moño…).
- **Relieve por alturas**, de abajo hacia arriba:

  | Altura | Qué hay |
  |---|---|
  | 2.0 mm | base: colinas del fondo, agujas de pino, cable de luces, halo de la luna |
  | 3.0 mm | aro, colgante, remolinos, cortinas, luna y adornos de apoyo |
  | 4.2 mm | protagonistas: copos, estrellas, Santa y sus renos, muñeco, moño, rosetas |
  | 5.4 mm | **el nombre**, siempre lo más alto |

  Los protagonistas llevan detalles tallados hasta la base (centro de los copos,
  contorno de las estrellas, cráteres de la luna, pliegues de las cortinas…).
- **El nombre va de un borde interno del aro al otro**: se escala solo según lo
  largo que sea (un nombre corto sale más grande) y muerde el aro 1.4 mm por cada
  lado, así queda sostenido por los dos extremos, sin palitos.
- Siempre sale **en una sola pieza**: las tildes y la virgulilla de la ñ se
  sostienen con dos conectores finos (1 mm, a la altura del aro), uno desde cada
  extremo, hasta lo más cercano: otra letra, un adorno o el borde interno del aro.
  El punto de la i y la j lleva uno solo, para que se siga leyendo como punto.
- El campo del nombre acepta acentos desde cualquier teclado (tecla muerta ´ + vocal,
  pulsación larga en el teléfono o letras ya acentuadas).
- Nombre **recto (0°) o inclinado (25°)**.
- **Un color**, o **nombre resaltado** en otro color.

### Los 5 fondos

| Fondo | Qué tiene |
|---|---|
| Ventisca de copos | dos copos grandes arriba que se salen del aro, ráfagas de viento con rizo, copos en el borde |
| Estrella de Navidad | estrella grande fuera del aro con remolinos y estrellas, ramas de pino y estrella abajo |
| Santa sobre el bosque | luna llena con cráteres, Santa en su trineo con dos renos, bosque nevado con cabaña |
| Muñeco de nieve | muñeco con sombrero y bufanda que se sale del aro, remolinos, guirnalda de copos arriba |
| Moño y guirnalda | moño en lugar del colgante, cortinas con pliegues y rosetas, acebo y luces abajo |

---

## Probarlo en tu computadora

Desde la carpeta del proyecto:

```bash
python3 -m http.server 8791
```

Abre <http://localhost:8791>. Agrega **`?prueba`** al final de la dirección
(`http://localhost:8791/?prueba`) y al enviar el pedido los STL se descargan en
vez de mandarse por correo.

> Hace falta internet: la vista 3D, la tipografía del nombre y la tasa BCV se
> cargan de servicios públicos (jsDelivr y dolarapi).

---

## Configuración (`js/config.js`)

Todo lo que depende del negocio está en ese archivo:

- **`correo`**: a dónde llegan los pedidos.
- **`precio`**: USD por bambalina (hoy 4.00).
- **`colores`**: los filamentos del inventario. Para agregar uno, copia una línea y
  cambia `id`, `nombre` y `hex` (el color de la vista 3D). `metal` (0 a 1) da
  brillo metálico en la vista previa; `muestra` es el degradado del botón.
- **`pagos`**: los métodos de pago del checkout. `moneda` puede ser `USD`, `VES`
  (calcula bolívares a tasa BCV) o `USDT`. Zelle y Binance son de ejemplo:
  cámbialos o bórralos.
- **`notaPago`**: el texto bajo el total.
- **`letras`**: las tipografías script que el cliente puede elegir (hoy *Redonda* = Pacifico y
  *Caligráfica* = Risthi, en `fonts/`). `peso` engrosa cada trazo en mm para que los
  trazos finos se puedan imprimir; `espacio` ajusta la separación entre letras.
- **`maxNombre`**: cuántas letras admite el nombre.

---

## Cómo llegan los pedidos

Cada pedido trae un código (por ejemplo `BMB-1214-7QK`) que el cliente ve en su
pantalla final. El correo incluye cliente, WhatsApp, método de pago, total, el
detalle de cada bambalina y los STL adjuntos.

Nombres de los archivos:

```
BMB-1214-7QK_01_Sofia_x2_dorado.stl          ← un color, imprimir 2
BMB-1214-7QK_02_Begona_x1_base-rojo.stl      ← nombre resaltado: base…
BMB-1214-7QK_02_Begona_x1_nombre-dorado.stl  ← …y nombre
```

### Google Apps Script (recomendado)

**Es lo que está activo.** Los pedidos salen desde la propia cuenta de Gmail de
3NITY, hasta unos 18 MB por correo (si un pedido pesa más, llega en varios correos
marcados "parte 1 de 2", etc.). El script está instalado en la cuenta
3nityccs@gmail.com y su URL `/exec` está en `js/config.js`. Para cambiar el script,
ver `apps-script/LEEME.md`.

### FormSubmit (respaldo)

Para volver a usarlo, pon `modo: 'formsubmit'` en `js/config.js`. Límite: 10 MB por correo. En la prueba del 14 de diciembre de 2026 FormSubmit no
respondió a tiempo, así que no conviene depender de él en el bazar.

---

## Imprimir en Bambu Studio

Se imprimen **acostadas, con el nombre hacia arriba** y sin soportes.

**Un color:** abre el `.stl` y listo.

**Nombre resaltado (2 archivos):**

1. Arrastra **los dos** STL de esa bambalina juntos a Bambu Studio.
2. Cuando pregunte si cargarlos como un solo objeto con varias partes, di **Sí**.
3. En la lista de objetos, asigna un filamento a la parte `base` y otro a la parte
   `nombre`.

Sin AMS: carga los dos archivos igual (pasos 1 y 2) y, en vez de asignar
filamentos, agrega un **cambio de filamento en la capa de 4.2 mm**: de ahí para
arriba solo hay nombre.

Ajustes sugeridos: capa de 0.2 mm, 3 perímetros, relleno 25 a 30 %.

---

## Dónde está publicado

- Portal: <https://niconania.github.io/3nity-bambalinas/>
- Repositorio: <https://github.com/niconania/3nity-bambalinas>

Cada vez que se sube un cambio a la rama `main`, GitHub Pages actualiza el portal
en un minuto. Genera un **código QR** con la dirección del portal para el stand.

---

## Archivos

```
index.html          página del portal
gracias.html        página a la que vuelve FormSubmit al confirmar un envío
css/tokens.css      design system 3NITY (colores, tipografías, espacios)
css/app.css         estilos del portal
js/config.js        ← lo que se edita: correo, precio, colores, pagos
js/app.js           flujo: pasos, carrito, checkout, envío
js/themes.js        los 5 fondos (cada adorno y su altura)
js/ornament.js      motor: nombre + fondo → pieza única por alturas
js/viewer.js        vista 3D (three.js)
js/export.js        genera los STL (malla cerrada, sin errores)
js/send.js          envío por FormSubmit o Apps Script
js/poly.js          operaciones con polígonos (Clipper)
fonts/, brand/      tipografías y logo de 3NITY
apps-script/        receptor de pedidos en Google Apps Script
```
