# Mantenimiento y distribución

ChuchoTriz Free integra herramientas de mercado, seguimiento de operaciones
y asistencia para el ticket dentro de Matriz. Al preparar una release,
contrastá su descripción con las [herramientas del README](../README.md#herramientas).

## Incorporar cambios

1. Partir de una rama de este repositorio.
2. Revisar los puntos de entrada y sus imports.
3. Revisar el diff completo antes del push, incluidos tests, imágenes y scripts.
4. Actualizar `free-files.json` solamente después de revisar cada nuevo archivo.
5. Ejecutar `npm ci --ignore-scripts --no-audit`, `npm run security:check`,
   `npm test` y `npm run package:free`. Revisar el ZIP y el PR.

`check:free` exige una lista explícita de archivos del repositorio y examina
también archivos ignorados dentro de `src` y `public`. El build valida permisos,
dominios, recursos expuestos y el contenido de `dist`. El empaquetado agrega
solamente los archivos de ese directorio validado. CI ejecuta estos controles
también en PRs draft.

Estos controles previenen incorporaciones accidentales conocidas; no sustituyen
la revisión humana. Código renombrado, secretos fuera de los patrones detectados
o cambios a las propias guardas necesitan revisión del diff.

## Preparación de Chrome Web Store

El comando `npm run package:free` genera
`releases/chuchotriz-free-<versión>.zip`, con `manifest.json` en la raíz.
Este comando prepara un paquete local; no publica ni actualiza una extensión.

Antes de enviar una versión al Store, validar los flujos afectados en las
versiones vigentes de Matriz y preparar las capturas y la descripción de
la extensión. Publicar la [declaración de privacidad](../PRIVACY.md) en una
URL accesible y completar las declaraciones de datos y permisos del panel de
desarrollador.
Confirmar también las condiciones de distribución y los avisos de dependencias.

ChuchoTriz usa Manifest V3 y requiere `storage`. El worker consulta A 3500,
CER e IPC mensual mediante CORS en `https://api.bcra.gob.ar`. La vista de
inflación implícita en Matriz de Cocos solicita, por acción del usuario,
permisos opcionales para `https://www.bcra.gob.ar/*` y
`https://www.indec.gob.ar/*`. Se usan para descargar el REM y consultar
calendarios públicos desde el worker. Las consultas omiten credenciales.
Su código de ejecución se incluye en el paquete; no descarga funciones adicionales.
Google exige declarar el manejo de datos incluso si ocurre solamente de forma
local: [FAQ de datos de usuario](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq).
La publicación queda sujeta a la revisión de Google:
[guía de publicación](https://developer.chrome.com/docs/webstore/publish).

Los controles adicionales de dependencias, workflows, inyección y secretos están
documentados en [SECURITY.md](../SECURITY.md). Mantener un único propietario
humano, `@chuchocoder`, y los checks obligatorios de GitHub.

## Pruebas de la versión instalada

Antes de un PR o release, seguir la [guía manual](manual-regression.md),
registrar el commit probado y vincular el reporte en el PR. Distinguir pruebas
con fixture de integración con Matriz y declarar los casos pendientes.

Para validar la copia entre equipos, usá dos perfiles de Chrome separados
con la misma cuenta de Google de prueba. Antes de guardar, comprobá que
el espacio de Sync de ese ID esté vacío en ambos perfiles. Comprobá que comparten el ID de la extensión
y que Chrome sincroniza **Extension settings** en ambos. Usá datos
identificables de prueba y comprobá primero que aparecen en el destino
sin escribir allí. Después recuperá la copia y verificá las preferencias,
el orden de los pares, los grupos y el registro local de operaciones.
[Prueba de referencia](qa/0.0.48-2026-12-18-sync-nativo.md)
