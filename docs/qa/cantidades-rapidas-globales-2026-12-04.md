# Ajuste general de Cantidades rápidas

Validación local del 4 de diciembre de 2026, Buenos Aires. Windows, Node 24.18.0, Vitest 5.1.1 y perfil compartido ChuchoTriz Free.
Se probó el bundle Free 0.0.45 compilado con los cambios del PR sobre `6c6fff4a11089e9800e135fa6fde7930b09ce993`.
El ZIP utilizado en las cuatro pasadas de navegador tuvo SHA-256 `c33d15250791cfc1c60028c12ac5f001eadecf14dc0014832b1156bccf7b753a`.

## Timeout local del Simulador

La prueba `reorders and replaces mirrored chain columns while keeping the book, IV and strike fixed` de `src/optionsSimulator/OptionsSimulator.test.tsx` agotó el límite de 5.000 ms tanto con el cambio como en el checkout limpio de `main` en `6c6fff4`. Vitest informó 5.180 ms en la corrida del candidato y 5.408 ms en la base. El archivo del Simulador quedó fuera del diff del PR.

El aviso registrado fue `Test timed out in 5000ms.`. En el candidato apareció durante `npm test`. Este comando reprodujo el timeout en la base con el límite habitual de Vitest.

```powershell
npx --no-install vitest run src/optionsSimulator/OptionsSimulator.test.tsx src/capitalizables/BondCurve.test.tsx --reporter=verbose
```

La repetición focalizada del caso en el candidato pasó en 6.769 ms con un límite local de 20.000 ms. El comando conserva las aserciones y la configuración del repositorio.

```powershell
npx --no-install vitest run src/optionsSimulator/OptionsSimulator.test.tsx -t 'reorders and replaces mirrored chain' --testTimeout=20000
```

La corrida local completa de Vitest quedó inconclusa. La repetición confirma el resultado del caso aislado con el límite mayor. La validación general con el límite habitual se comprueba en CI.

## Validación del ajuste

| Grupo en fixture local | Claro | Oscuro | Cobertura |
| --- | ---: | ---: | --- |
| `theme-controls` | 30 PASS | 30 PASS | TH-34 ejercita contraste, teclado, error de guardado y reintento, apagado, recarga y reactivación. |
| `presets` | 6 PASS | 6 PASS | Botones de cantidad y edición por instrumento. |
| `autocomplete` | 8 PASS | 8 PASS | Preferencias y funcionamiento por instrumento. |
| `tool-loading` | 14 PASS | 14 PASS | Apertura de herramientas y disponibilidad del ticket. |

Los cuatro grupos suman 116 comprobaciones aprobadas con datos simulados. Instalación e integración con Matriz real quedan `NOT RUN`.

- Vitest aprobó 644 pruebas entre la pasada de 35 archivos que excluyó el Simulador y `BondCurve.test.tsx`, y la repetición aislada de este último archivo. El caso focalizado del Simulador se registró aparte.
- Los 129 tests de Node pasaron. También pasaron `npm run security:check`, el empaquetado Free y `npm audit --audit-level=moderate`, con cero vulnerabilidades.

## Rendimiento

Comparación con el bundle de `6c6fff4` en el mismo fixture, con caché desactivada y CPU limitada 4×. Se informa mediana y rango.

| Métrica | Base | Candidato activado | Candidato apagado |
| --- | ---: | ---: | ---: |
| Primer preset disponible en ms, seis corridas | 1.004 (637–3.291) | 1.172 (678–3.600) | — |
| Acceso a Configuración en ms, seis corridas | 1.043 (667–3.513) | 1.232 (729–3.787) | — |
| Primera apertura del editor en ms, tres corridas | 342 (303–549) | 310 (257–461) | — |
| Búsquedas del ticket en 400 ms de reposo, tres corridas | 1 (0–1) | 1 (0–1) | 0 (0–1) |
| Búsquedas del ticket en 12 alternancias de foco, tres corridas | 220 (219–220) | 220 (219–220) | 13 (12–13) |

El JavaScript decodificado de arranque pasó de 384.080 a 385.672 bytes. Las latencias de arranque variaron entre corridas y la comparación es inconclusa. El ajuste reutiliza la lectura de almacenamiento existente y, al apagarlo, desmonta el panel y libera las suscripciones de presets del ticket.

## Papelera junto al ticker, 6 de diciembre de 2026

`TH-35` quedó incorporado al grupo `theme-controls`. En la pasada del paquete local `b6eac6c`, tanto claro como oscuro quedaron `BLOCKED` por `MCP tools/call timed out` antes de ejecutar las comprobaciones visuales. El paquete compiló y la prueba del editor cubre el nombre accesible, la posición junto al ticker y el descarte de la eliminación del borrador.

El cambio reutiliza el icono `clear`, el mismo manejador de eliminación y los colores del editor. La revisión de rendimiento constató que el trabajo se limita al renderizado del encabezado cuando se muestra el editor.

## General y proyección de tenencia, 6 de diciembre de 2026

**General** agrupa los accesos de la barra izquierda, el ajuste global de cantidades rápidas y la proyección. El ajuste de proyección se guarda por separado. Al apagarlo, el ticket conserva la cantidad ingresada, la tenencia actual en ambos plazos y el botón **Usar**.

Pasaron 96 pruebas enfocadas de navegación, ajustes y ticket, incluidas la persistencia de la proyección y las verificaciones de contraste de etiquetas y alertas a partir de los estilos en ambos temas. Pasaron el empaquetado Free, lint y las 14 pruebas de seguridad.

En `ticket-position` se ejecutó TP-14 en claro y oscuro antes de que fallara una verificación posterior del fixture. Se corrigió TP-14 para devolver Cantidad al valor vacío que requiere ese caso posterior. La repetición del grupo completo en ambos temas quedó `BLOCKED` por `MCP tools/call timed out`. La pasada de `theme-controls` también quedó `BLOCKED` en ambos temas por ese timeout.

Se alternó `public/ticket-position.js` de `b378d35` y del candidato en el fixture de Matriz bajo jsdom. Se usaron seis corridas por estado, repartidas entre claro y oscuro, con 100 cambios de cantidad por corrida y la misma posición. Se comprobó que al reactivar aparecen los saldos proyectados correspondientes a la cantidad vigente.

| Estado | Formateos por 100 cambios | Consultas adicionales | Mediana y rango en ms |
| --- | ---: | ---: | ---: |
| Base | 800 | 0 | 82,63 (70,01–174,31) |
| Candidato, proyección activada | 800 | 0 | 93,75 (81,55–154,96) |
| Candidato, proyección apagada | 400 | 0 | 60,52 (52,72–88,62) |

El reposo de 200 ms registró cero formateos en los tres estados. La lectura inicial de la franja ahora incluye ambas preferencias en la misma consulta. **General** lee sus ajustes al abrir la pestaña. Con la proyección apagada se omite el cálculo de las columnas de compra y venta. La variación de los tiempos en jsdom impide atribuir una diferencia de latencia al cambio. La medición no incluye pintura ni CPU limitada en Chrome.
