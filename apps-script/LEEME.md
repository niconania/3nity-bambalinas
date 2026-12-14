# Envío de pedidos con Google Apps Script (opcional)

Por defecto el portal manda los pedidos con **FormSubmit**, que admite hasta
10 MB por correo (el portal reparte los archivos en varios correos si hace falta).
Si prefieres que los pedidos salgan desde la propia cuenta de Gmail de 3NITY,
sin intermediarios y con hasta 25 MB por correo, usa este script.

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
7. En el portal, abre `js/config.js` y deja así el bloque `envio`:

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
