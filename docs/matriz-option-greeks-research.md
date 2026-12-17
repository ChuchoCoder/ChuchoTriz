# Griegas nativas de Matriz en ChuchoTriz

La cadena de ChuchoTriz ofrece Gamma, Theta y Vega de Matriz como fuente opcional. Teórico BSM sigue siendo la fuente predeterminada y el modelo de Análisis. La validación durante la rueda muestra que los valores internos pueden actualizarse con el panel nativo cerrado y diferir de las celdas visibles en Matriz.

## Evidencia de Primary

- El anuncio adjunto muestra columnas configurables para Delta, Gamma, Theta, Vega y Rho en el panel de opciones. Los Deltas de ejemplo aparecen con tres decimales. Quedan por confirmar la precisión de los valores subyacentes, los insumos del modelo y la disponibilidad por bróker, versión y serie.
- El portal oficial enlaza la documentación Trading REST/WS para Matriz OMS. El catálogo público de *MarketData Entries* enumera campos de mercado y usa `IV` para *Index Value*. Las cinco griegas y la volatilidad implícita carecen de un campo en esa tabla. Esto no resuelve qué disponibiliza la terminal web internamente o qué ofrece Primary por otros canales. [Centro de APIs de Primary](https://apihub.primary.com.ar/) · [Campos REST/WS documentados](https://apihub.primary.com.ar/assets/docs/Primary-API.pdf#page=41).
- El manual de Primary describe la herramienta separada *Options Matrix*, con simulaciones sensibles al spot, plazo, volatilidad y tasa. Una captura muestra un escenario B&S. Es evidencia sobre ese simulador y sus entradas configurables. La convención de las nuevas columnas de la cadena sigue por verificar. [Manual de uso de Matriz OMS, págs. 32–33](https://help.bullmarketbrokers.com/wp-content/uploads/2025/04/Manual-de-Uso-MatrizOMS.pdf#page=17).

## Verificación en Matriz Cocos 4.24.9

- En el panel BYMA → Opciones, el pie indicó una tasa libre de riesgo del 21,9 % para VI y griegas. La implementación web servida por Matriz calcula VI y griegas en el cliente al reaccionar a datos de la opción. Usa último precio de la opción, último precio del subyacente, strike, días al vencimiento, tipo de opción y tasa activa. La fórmula observada es Black–Scholes con dividendos fijados en cero, base 365, Theta por día, Vega por un punto porcentual de VI y Rho por un punto porcentual de tasa. Gamma mide el cambio de Delta por una unidad del precio del subyacente. El cálculo observado opera por unidad de prima. [Panel nativo](https://matriz.cocos.xoms.com.ar/byma/opciones) · [JavaScript servido por la terminal](https://matriz.cocos.xoms.com.ar/public/web/static/js/main.js).
- Las propiedades `ggd`, `ggg`, `ggt`, `ggv` y `ggr` están en `sec.greeks`. La reacción escribe allí el resultado y actualiza `sec.impliedVolatility`. En la muestra, esos campos estaban ausentes del objeto de market data `sec.md`. El formato del panel lee las propiedades de `sec.greeks`. El objeto es una dependencia interna observada en esta versión.
- En la captura del 17 de diciembre de 2026 a las 10:08 ART, la sesión de market data estaba conectada y el catálogo tenía 1.776 opciones. Había 14 con bid positivo y 45 con ask positivo en `sec.md`. En ese instante, ninguna tenía último precio positivo, VI finita o una griega finita. La muestra verifica la estructura con datos ausentes.

### Comparación durante la rueda del 17 de diciembre de 2026

Mercado BYMA, GGAL en ARS a 24 h, Matriz Cocos 4.24.9. Los vencimientos fueron el 18 de diciembre de 2026 y el 19 de febrero de 2027. Se emparejaron las celdas por ID de contrato y lado. Entre 11:41:10 y 11:41:16 ART, las 138 celdas con griegas internas finitas (46 series) coincidieron con el texto de los formateadores de Matriz en las 14 lecturas.

La coincidencia con el formateador no implica igualdad con el valor interno actual. En una lectura a las 11:40:14, de 138 valores finitos, 109 coincidieron con la celda dentro de la tolerancia de redondeo de 0,0005. En una segunda apertura del panel, entre 11:44:16 y 11:44:26, las 2.484 comparaciones (138 celdas × 18 lecturas) coincidieron con el formateador. Frente al valor interno, solo 72 coincidieron dentro de la tolerancia, 828 celdas mostraron un guion y 1.584 tuvieron un valor numérico diferente. Durante esas lecturas se observaron cambios internos con la celda fija. Por ejemplo, el put `GFGV4000FE` mostró Theta de −0,907 y Vega de 2,428 mientras el objeto devolvía −0,746402 y 2,414891. En una lectura posterior, Gamma de `GFGC5200DI` aparecía como guion con un valor interno de 0,002366. La prueba registra la divergencia en esta sesión, sin atribuirla a un mecanismo de caché específico.

Para probar el panel cerrado, se cerró la pestaña de Opciones y se recargó una pestaña de Matriz en otra ruta con el simulador de ChuchoTriz. Se seleccionaron los dos vencimientos en el simulador. De 11:42:05 a 11:43:28 ART se observaron cambios de Gamma, Theta y Vega ante nuevas operaciones en los cuatro grupos. El cambio de GGAL de 5.245 a 5.240 también actualizó las tres griegas de series que conservaron la prima y la hora del último negocio. Las cifras siguientes cuentan eventos por serie observados de 11:43:08 a 11:43:28 ART.

| Vencimiento | Tipo | Eventos con cambio en las tres griegas | De ellos, con cambio de spot y sin nuevo negocio de la opción |
| --- | --- | ---: | ---: |
| 18/12/2026 | Call | 25 | 7 |
| 18/12/2026 | Put | 13 | 4 |
| 19/02/2027 | Call | 20 | 18 |
| 19/02/2027 | Put | 10 | 7 |

Por ejemplo, `GFGV4000FE` conservó su prima de 27 y su último negocio de las 11:42:03. Con el cambio del subyacente, Gamma pasó de 0,000101960 a 0,000102529, Theta de −0,743980 a −0,742814 y Vega de 2,421338 a 2,424699. Los datos se tomaron de `sec.greeks` mientras funcionaba el lector de mercado del simulador.

Para una integración opcional, usar el valor numérico de `sec.greeks` y documentar que puede diferir de la celda visible de Matriz. Esto permite reutilizar el cálculo nativo aunque el usuario tenga cerrado ese panel. La prueba cubre GGAL y esta versión de Matriz Cocos. El lector de ChuchoTriz sigue exportando Delta y VI como antes.

### Verificación del candidato instalado

El 17 de diciembre de 2026, de 13:28:06 a 13:28:31 ART, se probó el candidato de ChuchoTriz Free 0.0.46 sobre la base `d2c5985` en el perfil compartido, conectado a Matriz Cocos 4.24.9. El lector cargado por Chrome tenía SHA-256 `2feea4389dac21c5e7c81d0aa458d738b1d35ccb677f221fdaa2770b0c38515a`. Se abrió el simulador en un tablero y el panel de opciones de Matriz permaneció cerrado. La fuente inicial era **Teórico BSM**.

Con **Matriz** seleccionada, en la última lectura de cada vencimiento todas las series de GGAL a 24 h con las tres celdas numéricas coincidieron con los valores del lector tras aplicar el formato de ChuchoTriz.

| Vencimiento | Calls verificadas | Puts verificadas | Celdas sin dato |
| --- | ---: | ---: | ---: |
| 18/12/2026 | 20 | 13 | 147 |
| 19/02/2027 | 24 | 12 | 114 |

El call `GFGC5400DI` mostró Gamma 0,0020083, Theta −38,19 y Vega 1,0883. El put `GFGV5400FE` mostró Gamma 0,00038511, Theta −1,51 y Vega 8,545. Se observaron cambios de al menos una griega en la cadena durante ambas ventanas. Al volver a **Teórico BSM**, el call `GFGC5200FE` volvió a mostrar las tres celdas teóricas con valores numéricos (Gamma 0,0003658, Theta −4,48 y Vega 7,5448).

Al terminar se restauraron el build anterior y las preferencias del simulador que se habían respaldado. Se verificaron el hash del lector activo en Chrome y la identidad habilitada de la extensión.

## Qué lee y calcula ChuchoTriz

| Dato o flujo | Comportamiento actual |
| --- | --- |
| Delta de la cadena y VI | El lector toma `sec.greeks?.ggd` y `sec.impliedVolatility` del objeto de la opción en Matriz. La disponibilidad depende del valor finito que expone la terminal. |
| Gamma, Theta y Vega de la cadena | Por defecto, el modelo europeo Black–Scholes–Merton usa VI nativa, spot, strike, días al vencimiento, tasa y dividendos de Análisis. Theta se expresa por día calendario y Vega por un punto porcentual de VI, por unidad de prima. Al seleccionar Matriz, la cadena lee `sec.greeks` y muestra `—` para cada valor ausente o no finito. |
| Detalle de VI | Reutiliza el modelo teórico y presenta probabilidades ITM/OTM bajo sus supuestos, con controles de disponibilidad y vigencia. |
| Análisis | La curva teórica vuelve a valuar cada pata al variar el spot, el plazo, la tasa, los dividendos o la volatilidad. El resultado al vencimiento usa el valor intrínseco. Una griega puntual no reemplaza la curva de valuación. |
| Rho | No figura entre las griegas implementadas por el modelo ni entre las columnas opcionales de la cadena. |

[Lector de mercado](../public/options-market-reader.js) · [Métricas de cadena](../src/optionsSimulator/marketMetrics.ts) · [Modelo](../src/optionsSimulator/model.ts) · [Columnas](../src/optionsSimulator/MarketChain.tsx).

## Criterios usados para evaluar la integración

1. **Validar la lectura.** Probar los campos del objeto que ChuchoTriz ya lee contra la misma fila del panel y con la cadena nativa cerrada. Consultar a Primary por un acceso estable. Consumir los valores numéricos del objeto y usar el panel como referencia de validación.
2. **Comparar en paralelo.** Usar el mismo `id`, subyacente, moneda, liquidación, tipo, strike y vencimiento. Tomar calls y puts dentro, cerca y fuera del dinero, al menos dos vencimientos, series sin operaciones recientes y casos cerca del vencimiento. Probar durante la rueda, ante cambios de spot sin una nueva operación de la opción y tras reconectar. Registrar disponibilidad por griega, diferencias absolutas, diferencias relativas lejos de cero, signos, redondeo y secuencia de actualización.
3. **Explicar las diferencias.** Confirmar con valores las escalas observadas en el cliente. Comparar primero con la misma tasa, spot, plazo, VI y dividendos cero, y luego con los supuestos propios de ChuchoTriz. Revisar el comportamiento con último negocio antiguo, valores no finitos y al vencimiento. Registrar por separado la hora del último negocio, la hora de lectura y la hora de cálculo si está disponible.
4. **Hacer visible la procedencia.** Si la lectura resulta estable, ofrecer «Matriz» y «Teórico BSM» como fuentes identificables para la cadena. Un cero real es un dato válido. Un faltante se muestra como `—` o con una sustitución teórica explícitamente indicada. Mantener las sensibilidades y las probabilidades del detalle de VI coherentes con el modelo que las genera.
5. **Medir el costo completo.** Matriz ya calcula VI y griegas en el navegador bajo sus propias condiciones, y ChuchoTriz sigue derivando otras métricas. La lectura estructurada puede ahorrar parte del cálculo duplicado. Medir CPU con la cadena abierta y latencia al cambiar subyacente o vencimiento, con selección y cantidad de series equivalentes. Si el objetivo es ahorrar CPU, comparar también el cálculo bajo demanda de las griegas teóricas que requieren las columnas visibles o el detalle de VI. [Cadena](../src/optionsSimulator/MarketChain.tsx) · [Lector y actualización de mercado](../src/optionsSimulator/market.ts) · [Regresión de rendimiento](manual-regression.md#rendimiento).
