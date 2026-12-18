# Revisión del PR #162 · Mapa de la rueda

- Versión de la extensión `0.0.46`, base `eb4ec05`, código del mapa `4565a48`, validadores `5b8ce6f`.
- ZIP Free verificado. SHA-256 `E845EA27717DC07A57E90F1FFACFFD08BCA4AE82C43F09BA9FD9F98F4FA5D6BF`.
- Pruebas del 6 de diciembre de 2026, hora de Buenos Aires. Playwright MCP del perfil Free compartido sobre datos de prueba en loopback.

## Correcciones

- Volver a una selección anterior espera una lectura nueva. El lector conserva la secuencia máxima por serie al alternar plazas y acepta vínculos nativos inversos entre pesos y dólares.
- Durante los primeros reintentos se muestra la carga. Si después quedan aportes pendientes, se indica que los datos son parciales y el sondeo normal puede completar la rueda.
- MERV avisa si falta un monto confirmado en ETF. Cuando lo tiene, el detalle identifica el último dato de la rueda recibido por Matriz.

## Validación

| Caso | Entorno | Tema | Estado | Evidencia |
| --- | --- | --- | --- | --- |
| Unitarias | Vitest | Ambos cuando aplica | PASS | 741/741 |
| Lectores y ejecutor de QA | Node | No aplica | PASS | 142/142, incluidas 9 del lector del mapa |
| Seguridad, manifiesto y paquete | Local y GitHub | No aplica | PASS | La auditoría superó el umbral moderado. El archivo de dependencias coincide con la base. |
| Mapa antes de esta revisión | Playwright MCP, `ab5ad0d` | Claro | PASS | 38/38 |
| Mapa antes de esta revisión | Playwright MCP, `ab5ad0d` | Oscuro | PASS | 38/38 |
| Mapa con las correcciones | Playwright MCP, `5b8ce6f` | Claro | BLOCKED | El servidor agotó el tiempo de respuesta. Repetir el grupo `heatmap` al restablecer el MCP. |
| Mapa con las correcciones | Playwright MCP, `5b8ce6f` | Oscuro | BLOCKED | El servidor agotó el tiempo de respuesta. |
| Controles de tema | Playwright MCP, `5b8ce6f` | Claro | FAIL | El grupo se detuvo en TH-32, ajuste de Ratios a 420 px. Comparación en la base pendiente por el timeout del MCP. |
| Controles de tema | Playwright MCP, `5b8ce6f` | Oscuro | FAIL | El grupo se detuvo en TH-32, ajuste de Ratios a 420 px. |
| Matriz de la revisión actual | Mercado real | Claro y oscuro | NOT RUN | Repetir durante la rueda si se necesita comprobar la actualización directa de MERV. La versión local del 4 de diciembre se probó con AL30 y AO28. |

## Rendimiento

Comparación aislada del lector en Node, con el mismo fixture de 2.500 ON, catálogo indexado, secuencia fija y 20 lecturas intercaladas por variante tras 4 de calentamiento. Base `42e32d0` 28,65–44,66 ms (percentil 50 superior de 32,08 ms), candidato `5b8ce6f` 27,47–37,03 ms (30,91 ms). Los intervalos se superponen. La medición de arranque y puntero quedó pendiente por el timeout del MCP. La evidencia de navegador de la etapa de desarrollo figura en la [guía del mapa](../manual-regression.md#mapa-de-la-rueda).

## Actualización del 8 de diciembre

Se integró `main` en `f35a3bf`, incluidos los íconos del PR #173. El mapa usa dos trazos con los tonos verde y rojo de `ToolbarIcon` y el mismo cambio de paleta según el tema. El ícono sólo añade dos trazos al componente existente. La carga del mapa sigue diferida y el ícono no genera consultas ni trabajo periódico.

Playwright MCP del perfil Free con datos simulados. Compilación `ca9a068`, ZIP SHA-256 `0bed4b0da977ad368e287e8babcd9e3b3098cec470a2961e456744f8f29ffa78`.

| Caso | Tema | Estado | Evidencia |
| --- | --- | --- | --- |
| Mapa de la rueda | Claro | PASS | 41/41 |
| Mapa de la rueda | Oscuro | PASS | 41/41 |
| Controles de tema y accesos | Claro | PASS | 85/85, incluido Ratios a 420 px |
| Controles de tema y accesos | Oscuro | PASS | 85/85, incluido Ratios a 420 px |
| Ícono del mapa en menú y barra izquierda | Claro | PASS | Contraste de 4,78:1 a 5,47:1 |
| Ícono del mapa en menú y barra izquierda | Oscuro | PASS | Contraste de 4,98:1 a 6,80:1 |

## Correcciones de frescura y rendimiento

Versión `0.0.46`, código probado `ce65ee3`, comparación con `8f43cbe`. ZIP SHA-256 `0819F0A87D137598ED325C5319CAFB992076B410919C6DDAA499A98B7EE0D17E`.

- La secuencia máxima por serie se conserva al volver de otra categoría o plaza durante la misma rueda y conexión. Sólo avanza con ticks fechados para esa rueda. Un tick válido que llega entre tandas puede entrar en esa misma lectura. El reloj del encabezado marca el final de la lectura.
- Las monedas conocidas del panel siguen disponibles durante una consulta y después de un error. Actualizar conserva el foco y fuerza el índice una vez por activación. Las cotizaciones visibles siempre corresponden a la selección actual.
- El lector reutiliza cotizaciones y filas sin cambios. El contorno de selección se dibuja aparte del mosaico.

| Caso | Entorno | Tema | Estado | Evidencia |
| --- | --- | --- | --- | --- |
| Mapa, categoría, moneda, foco y recuperación | Playwright MCP, fixture | Claro | PASS | 45 de 45 |
| Mapa, categoría, moneda, foco y recuperación | Playwright MCP, fixture | Oscuro | PASS | 45 de 45 |
| Fechas, reloj, secuencias, cambio de rueda y alias | Node | No aplica | PASS | 13 de 13 |
| Verificación en mercado real | Matriz | No aplica | NOT RUN | El paquete se probó con datos simulados en el perfil Free. |

### Antes y después

Medianas en ms con intervalo mínimo–máximo entre paréntesis. Lector en Node con 18 pares intercalados por escenario después de cuatro de calentamiento. Cada par usa los mismos datos y compara las respuestas. El banco usa una marca de tiempo de último negocio fija, un catálogo ya indexado y cesiones con `setImmediate`. Chrome mide el tiempo desde la primera solicitud de ON hasta el primer dibujo, con el mismo fixture de 2.500 series, 5 navegaciones por build, caché desactivada y CPU 4×.

| Métrica | Antes | Después |
| --- | ---: | ---: |
| Lector, 2.500 series sin cambios | 6,51 (5,88–8,22) | 3,19 (2,67–4,43) |
| Lector, 2.500 series con cambios en 5 % | 7,36 (5,94–10,02) | 3,58 (3,01–5,46) |
| Lector, 2.500 series con reemplazo del objeto de cotización en 5 % | 6,68 (5,62–13,02) | 5,87 (5,07–8,25) |
| Lector, 10.000 series sin cambios | 29,65 (23,82–45,01) | 12,92 (11,75–18,80) |
| Primera lectura a dibujo de 2.500 series en Chrome | 302 (185–322) | 277 (228–315) |
| Latencia de selección hasta dos cuadros, mediana de 35 cambios por build | 27 | 27 |
| Reinicios de lienzo por 7 selecciones con el detalle abierto | 7 | 0 |

Los intervalos de la primera pintura se superponen. Cada secuencia de 7 selecciones pasó de 17.500 rellenos de celdas a cero, con el contenido del detalle verificado en cada cambio. La prueba de reposo registró cero lecturas tras cerrar el mapa.

## Integración con main y revisión del 17 de diciembre

La rama incorpora `main` en `314b275` (Free 0.0.46). El menú y la barra independiente incluyen el Mapa de la rueda y P/L de hoy. Cantidades rápidas y General siguen agrupadas en Configuración.

- El lector reindexa si Matriz reemplaza una entrada del catálogo o modifica su moneda o vínculo de plaza. Las secuencias máximas por serie se conservan durante la misma conexión y rueda.
- Cerrar el mapa o cambiar de herramienta limpia el destino pendiente del mapa. El fixture simula una confirmación de Matriz posterior a ambas acciones.

| Regresión con datos simulados | Código del paquete | Claro | Oscuro |
| --- | --- | ---: | ---: |
| Mapa, acceso independiente y navegación tardía | `d860cd3` | 48/48 | 48/48 |
| P/L de hoy | `d860cd3` | 12/12 | 12/12 |
| Controles de tema y paleta de los seis accesos | `24352cf` | 105/105 | 105/105 |
| Carga diferida, errores y foco por teclado | `24352cf` | 28/28 | 28/28 |

Playwright MCP del perfil Free compartido. La primera preparación de pestaña del mapa agotó el tiempo. La reanudación con el mismo ZIP completó los dos temas. El mapa pasó la comprobación de cero solicitudes del módulo y el lector al arrancar y cero lecturas tras el cierre. En el código corregido pasaron 838 pruebas de Vitest, 175 pruebas Node de lectores y del runner, seguridad y empaquetado Free. La prueba del lector incluye 15 casos.

### Coste del sondeo con el catálogo validado

Comparación en Node de `24352cf` y `d860cd3` con el mismo catálogo sintético ya indexado. Medianas en ms con mínimo y máximo entre paréntesis. Se intercalaron 24 pares por escenario tras seis de calentamiento y se compararon las respuestas.

| Escenario | Integración | Corrección |
| --- | ---: | ---: |
| 2.500 ON sin cambios | 4,72 (3,29–11,14) | 4,45 (3,16–8,50) |
| 2.500 ON con cambios de cotización en 5 % | 4,07 (3,15–10,12) | 4,70 (3,59–9,56) |
| 10.000 ON sin cambios | 24,75 (15,81–33,83) | 22,51 (16,06–36,43) |

Los rangos se superponen en los tres escenarios.
