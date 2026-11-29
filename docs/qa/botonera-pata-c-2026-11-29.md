# Botonera de la pata C

Validación del 29/11/2026 en Buenos Aires con ChuchoTriz Free 0.0.37.
Se probó el código de `d82f392` sobre `main` en `2e6af82`.
El ZIP probado tiene SHA-256
`ba2f9aadbcc3f5a019c6f3d846e52698e0a92c869071df6bbcb1f36b99b12341`.

| Caso | Entorno | Tema | Resultado |
| --- | --- | --- | --- |
| Monitor y operaciones de Ratios | Fixture local | Oscuro | PASS · 59 de 59 |
| Monitor y operaciones de Ratios | Fixture local | Claro | PASS · 59 de 59 |
| Instalación del ZIP | Matriz | Tema del perfil | NOT RUN |

Se usó Playwright en el perfil compartido, con puntero y teclado y datos
simulados en loopback. Se verificó la posición de los botones y la cantidad
debajo del precio a 1440, 1024 y 420 px. La prueba también confirma que
**Sin pata C** guarda únicamente las patas A/B y conserva el precio de referencia,
que Long y Short quedan seleccionados al cambiar A/B y que una operación
con cierres conserva su selección durante la edición.

`npm test`, `npm run security:check` y `npm run package:free` aprobaron.
La revisión del código cubre rendimiento porque el cambio se limita al
formulario de apertura y conserva las consultas, suscripciones y temporizadores
existentes. La validación del ZIP instalado en Matriz queda para distribución.
