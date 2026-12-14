# Envío de pedidos con Google Apps Script (opcional)

Con este script los pedidos salen desde la propia cuenta de Gmail de 3NITY, sin
intermediarios. Gmail admite 25 MB por correo; el portal manda como máximo unos
18 MB por correo y, si el pedido pesa más, lo reparte en varios ("parte 1 de 2"…).

## Instalación (5 minutos, una sola vez)

1. Entra a <https://script.google.com> **con la cuenta 3nityccs@gmail.com**.
2. **Nuevo proyecto**. Ponle de nombre `3NITY Bambalinas`.
3. Borra lo que trae el editor y pega todo el contenido de `Codigo.gs`. Guarda.
4. Arriba a la derecha: **Implementar → Nueva implementación**.
   - Tipo: **Aplicación web**.
   - Ejecutar como: **Yo (3nityccs@gmail.com)**.
   - Quién tiene acceso: **Cualquier usuario**.
5. Pulsa **Implementar** y acepta los permisos (Google avisará que la app no está
   verificada: es tu propio script; entra en *Configuración avanzada → Ir a…*).
6. Copia la **URL de la aplicación web** (termina en `/exec`).
7. En el portal, abre `js/config.js` (en GitHub: el archivo → lápiz ✎ para editar →
   *Commit changes*) y deja así el bloque `envio`:

   ```js
   envio: {
     modo: 'appsscript',
     appsScriptUrl: 'https://script.google.com/macros/s/XXXXXXXX/exec',
   },
   ```

8. Prueba abriendo la URL `/exec` en el navegador: debe responder
   `{"ok":true,"servicio":"3NITY bambalinas"}`.

## Notas

- Gmail permite unos 100 correos al día desde scripts en cuentas gratuitas: de sobra
  para un bazar.
- Si cambias el código del script, vuelve a **Implementar → Gestionar
  implementaciones → Editar → Nueva versión**; la URL se mantiene.
- Para guardar además una copia de los STL en Google Drive, cambia
  `GUARDAR_EN_DRIVE` a `true` en el script y vuelve a implementar.
