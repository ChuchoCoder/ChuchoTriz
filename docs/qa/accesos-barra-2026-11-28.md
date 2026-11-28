# Accesos de ChuchoTriz en Matriz

- ChuchoTriz Free 0.0.37, PR #130. Código probado en `26ac14faedd07749edecef44f46654e45f6f4faf` con el árbol limpio.
- 28 de noviembre de 2026, de 16:03 a 16:18 en Buenos Aires. Codex ejecutó la regresión en Windows con Node 24.18.0 y Chrome 156.0.8078.80 en el perfil compartido Free.
- El ZIP de prueba contiene 33 archivos y tiene SHA-256 `d542ffc03bf186ec58f25af6d3929700e69e4eb32c83b42d6059f8af185aefc8`.
- Al incorporar este registro se reconstruyó el paquete y se verificaron los 33 archivos byte por byte contra una reconstrucción del commit probado.

## Regresión

| Entorno | Tema | Aprobadas | Fallidas | Suites |
| --- | --- | ---: | ---: | ---: |
| Matriz simulada | Oscuro | 440 | 0 | 33 |
| Matriz simulada | Claro | 440 | 0 | 33 |

Pasaron las 14 pruebas de seguridad, 663 de Vitest, 113 de Node y siete de
infraestructura. Compilación, empaquetado y auditoría aprobados. La auditoría
informó cero vulnerabilidades. Se ejecutó la regresión de navegador por
separado sobre el mismo commit y paquete después de que se liberó el perfil.

| Casos | Claro | Oscuro | Alcance |
| --- | --- | --- | --- |
| SM-01 a SM-01f | PASS | PASS | Enlaces en ambos menús, apertura en otra pestaña, historial, foco y reescrituras nativas. |
| TH-25 a TH-31 | PASS | PASS | Accesos separados, Cantidades rápidas como pestaña y formulario debajo de la grilla. |
| Ratios y gráficos | PASS | PASS | Operaciones, widgets, historial, gráficos, futuros e intradiario. Al abrir un gráfico se conserva la URL de la pestaña de origen. |

El reporte del ejecutor quedó en `test-results/qa-2026-11-28T19-03-07-809Z/`.

## Rendimiento y Matriz

En el fixture con CPU limitada a 4× y caché desactivada, la mediana de la
primera apertura del menú agrupado pasó de 435 a 429 ms al agregar los
accesos (seis corridas por compilación) y de 523 a 533 ms al agregar las
rutas (tres corridas por compilación). En esta segunda comparación, la
mediana de disponibilidad del icono pasó de 761 a 804 ms (seis corridas y
rangos de 688–1457 y 722–953 ms). El seguimiento de URL responde a eventos
del navegador y el observador de tamaño se activa al habilitar los accesos.

En Matriz Cocos se probaron los cuatro enlaces, Atrás y Adelante y una
apertura directa en la pantalla de un gráfico con la compilación anterior a la revisión
del PR. Se conservó el almacenamiento del perfil. Las correcciones de la
revisión se validaron con el paquete final en el fixture. Las pruebas usaron
puntero, teclado y eventos DOM. No se enviaron, modificaron ni cancelaron
órdenes.

## Histórico diario en el Monitor

Sobre el código de `eb67e4c71b6f3ba568dc7bc7ae87bab79352bd94` pasaron 26
controles de histórico por tema y siete de navegación por tema. El fixture
verifica el acceso desde Ratios, el foco, la ausencia del histórico en el widget,
los rangos, las bandas y el cálculo B/A con el divisor de referencia C.
El ZIP Free de esta compilación tiene SHA-256
`db225ebc3a9bba6edd5986b0820bbed18b5a8b028c91edca4309544d4e02f5d0`.

En el fixture, el gráfico MEP AL30 consultó dos series al abrirse. Se registraron
cero consultas antes de seleccionarlo y cero adicionales durante 1,4 s de reposo
o tras actualizar una cotización en vivo. La comparación de latencia entre
`86a3e3b` y el cambio `3f537ab` sobre esa base, con CPU 4×, caché desactivada
y cinco muestras por variante, fue inconclusa. Los rangos se superpusieron y
otra corrida de QA empezó durante la medición en el perfil compartido.

### Selección por fila y gráfico por rueda

En `d02f281` pasaron 29 controles de histórico en cada tema y siete pruebas
unitarias. El fixture verifica que un clic en la fila abra o cambie el gráfico,
que el control de reordenar conserve su acción y que la línea espacie de forma
uniforme los cierres coincidentes, con las fechas originales.

Se compararon `a29bd31` y `d02f281` con CPU 4×, caché desactivada, cuatro
corridas alternadas y 48 movimientos del cursor sobre MEP AL30 por corrida.
El tiempo mediano de JavaScript pasó de 265 a 251 ms, con rangos de 231–303
y 236–261 ms. El tiempo mediano de tareas pasó de 845 a 848 ms, con rangos de
746–960 y 784–864 ms. En todas las corridas hubo dos consultas al abrir y cero
antes de seleccionar la fila o al mover el cursor.

### Botones de rango y bandas

En `885134d` pasaron 33 controles de histórico en cada tema. Se comprobaron
el estado activo, la selección por teclado, la apertura y cancelación de
Fechas, y la disposición de los botones con un ancho de ventana de 420 px.
El cambio se limita a los controles del panel abierto. El fixture confirmó
que abrir o cancelar Fechas y cambiar de bandas con los cierres disponibles
conserva el número de consultas diarias.
