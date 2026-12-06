# Folio — Centro de Lectura, Citas y Reflexión

Micro-herramienta personal, privada y *mobile-first* (PWA *local-first* con IndexedDB) para llevar tu biblioteca, diario de lectura, citas, reflexiones, cierres y estadísticas limpias sin dependencias comerciales.

## Cómo abrirla en local

En Windows, haz doble clic en **`abrir-folio.vbs`** (recomendado, cero parpadeo de consola) o en **`abrir-folio.bat`**:
- Comprueba automáticamente si el puerto `8082` ya está activo para no duplicar servidores.
- Arranca Python en segundo plano sin ventana de terminal (`pythonw`).
- Abre **Microsoft Edge en modo aplicación limpia** (`--app=http://localhost:8082`), sin barra de direcciones ni pestañas.

También puedes iniciarla manualmente desde la terminal:

```bash
# Con Python 3
python -m http.server 8082

# O con Node.js
npx serve -l 8082 .
```

Después abre `http://localhost:8082` en tu navegador.

## Cómo usarla en móvil, tablet y PC (y sincronizarla)

1. **Publicación gratuita (1 minuto):**
   Sube esta carpeta a un repositorio de GitHub y activa **GitHub Pages** (o arrástrala a **Cloudflare Pages** / **Netlify Drop**).
2. **Instalar como app (PWA):**
   - **iPhone / iPad (Safari):** Botón *Compartir* → *Añadir a pantalla de inicio*.
   - **Android (Chrome):** Menú → *Instalar aplicación*.
   - **Escritorio (Chrome / Edge):** Icono de instalación en la barra de direcciones.
3. **Sincronización privada entre dispositivos (GitHub Gist):**
   - Crea un **Personal Access Token (classic)** en GitHub con el único permiso **`gist`**.
   - En Folio ve a **Archivo y Datos → Sincronización vía GitHub Gist privado**, pega tu token y pulsa **Guardar y sincronizar**.
   - Se creará automáticamente un Gist privado y aparecerá su **ID del Gist**.
   - En tu móvil o tablet, introduce el mismo token y ese mismo ID del Gist: a partir de ese momento todos tus dispositivos se sincronizarán automáticamente en segundo plano (fusionando cambios por fecha).

## Atajos de teclado (Escritorio)

- `N` — Abrir **Captura relámpago** (preselecciona tu libro actual y última página).
- `Ctrl + K` / `⌘ + K` — Abrir **Buscador global instantáneo**.
- `Esc` — Cerrar cualquier modal o panel.
