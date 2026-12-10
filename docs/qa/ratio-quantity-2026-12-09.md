# Calculadora de ratios

Validación del 9 de diciembre de 2026, Buenos Aires. Base integrada `bed209c`. Código funcional probado en `63f4178` con el paquete Free 0.0.46 de SHA-256 `62681f745fb17f71c7aaacd6a44bdbb966011272baea1cf22f55911c69675c6e`. Windows, Node 24.18.0 y Playwright con el perfil compartido ChuchoTriz Free.

## Validación

| Caso | Entorno | Claro | Oscuro | Evidencia |
| --- | --- | --- | --- | --- |
| `ratio-quantity` | Fixture local del bundle Free | 28 PASS | 28 PASS | BMA/BBAR en ambos sentidos, tres fuentes de precio, lotes, contratos, reconexión, teclado, persistencia y visibilidad. |
| TH-33 | Fixture local | PASS | PASS | Texto exacto y capitalización de los tres accesos de Ratios en Nuevo widget. |
| `ratio-loan` | Fixture local del bundle integrado | 5 PASS | 5 PASS | Estimación, registro y cierres de préstamo de valores que ingresaron desde main. |
| Versión instalada del widget | Matriz | NOT RUN | NOT RUN | Candidata de PR. Se comprobó por separado que BMA y BBAR a 24 h informan lote, factor y puntas en el catálogo. |

El contraste del resultado fue 13,52:1 en claro y 14,63:1 en oscuro. El grupo se ejecutó directamente en el MCP compartido y el fixture de loopback después de un timeout del runner. Esta corrida cubrió los grupos del widget y préstamo de valores, más el caso de menú.

Pasaron `npm test`, `npm run security:check` y `npm run package:free`. Las 36 pruebas de `scripts/ratios-reader.test.mjs` cubren ambos órdenes de llegada de la primera punta al reconectar.

La auditoría de la base inicial había informado cuatro vulnerabilidades moderadas. La base integrada trae los cambios de dependencias y `npm audit --audit-level=moderate` informó cero vulnerabilidades. La regresión completa de navegador de `npm run test:pr` queda fuera de esta pasada focalizada.

## Rendimiento

En el primer candidato `f17d4da` se alternaron tres pasadas de reposo por build a 4×, con 12 widgets nativos y 100 mutaciones. Ambas versiones registraron cero consultas de Ratios y 112 búsquedas del ticket. La mediana del hilo principal pasó de 922,67 a 1.010,99 ms, con rangos superpuestos. Las pasadas de reposo no permiten atribuir esa diferencia al cambio.

El cálculo comparte la lectura de Ratios cada 1,5 s. El caso de visibilidad confirmó que cesan las consultas cuando se oculta la única calculadora y que vuelven con datos vigentes al mostrarla.
En los builds de la comparación con `6375a3b`, el JavaScript y CSS comprimidos del arranque sumaron 120.006 bytes en la base y 121.869 en el candidato. El lector del dashboard pasó de 11.568 a 12.928 bytes comprimidos.

### Dashboard activo

Se alternaron tres corridas por build a 4× en el mismo fixture con BMA/BBAR. La base mostró el cociente de Último en el panel de Ratios. El candidato calculó cantidad con Bid y Ask. Cada corrida observó el widget visible durante una ventana de 4,6 s y publicó una cotización simulada cada 75 ms programados.

| Métrica | Base | Candidato |
| --- | ---: | ---: |
| Consultas de mercado por corrida | 2 | 3 (2–3) |
| Actualizaciones del resultado por corrida | 2 | 3 (2–3) |
| Tiempo de respuesta de la consulta en ms | 0,85 (0,4–1,5) | 0,65 (0,5–1) |
| JavaScript durante la ventana en ms | 26,16 (25,7–34,33) | 11,94 (9,99–14,7) |
| Tareas del hilo principal durante la ventana en ms | 69,69 (68,57–76,17) | 60,14 (46,63–95,16) |

La tabla muestra mediana y rango. Cada página se suscribió una sola vez a las dos especies y cada respuesta actualizó el resultado. El fixture entregó entre 22 y 33 ticks por ventana. La fase del sondeo y el número de ticks variaron. La actualización desde el evento de ingreso hasta el resultado en el DOM tardó 3,2 ms de mediana (1,9–4,1 ms, nueve muestras del candidato).
