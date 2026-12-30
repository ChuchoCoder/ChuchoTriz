# Fuentes y validación de la curva CER

Investigación del 21 de diciembre de 2026 para «Curva y tabla» de ChuchoTriz. Se propone medir la TIR efectiva anual real de los soberanos en pesos ajustados por CER, con el precio de su especie en pesos y su liquidación de mercado.

## Índice de referencia

El CER sigue el IPC y tiene base 1 al 02/02/2002. El BCRA publica valores diarios por tramos mensuales del día 16 al día 15 del mes siguiente. Las normas de emisión consultadas expresan el ajuste mediante este coeficiente. La UVA es una unidad en pesos con base $14,05 al 31/03/2016 y dos decimales. Su fórmula usa el CER del día hábil bancario anterior, por lo que tomar dos valores UVA de las mismas fechas puede alterar tanto los días de referencia como la precisión del factor. El dato de entrada recomendado es el CER oficial. [CER del BCRA](https://www.bcra.gob.ar/en/main-data-variables/?detalle=CER&detalle_sub=%28Basis+2.2.2002%3D1%29&serie=3540) · [Metodología UVA del BCRA](https://bcra.gob.ar/Pdfs/PublicacionesEstadisticas/tasmet.pdf#page=20) · [Catálogo de series oficiales](https://www.bcra.gob.ar/catalogo_de_datos/tasas-de-interes-y-coeficientes-de-ajuste-con-validez-legal-o-judicial/).

La API pública del BCRA, sin autenticación, identifica CER como la variable 30 y UVA como la 31. `GET /estadisticas/v4.0/monetarias/30?desde=YYYY-MM-DD&hasta=YYYY-MM-DD` devuelve las observaciones en `results[].detalle[]`, con `fecha` y `valor`. Admite `offset` y `limit`. Se verificó que el CER trae más de cuatro decimales y observaciones para sábado y domingo. Para rezagos contractuales se cuentan días hábiles con el calendario aplicable y luego se busca la observación de la fecha exacta. [Manual de la API](https://www.bcra.gob.ar/Catalogo/Content/files/pdf/principales-variables-v4.pdf#page=7) · [Catálogo de variables](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias?limit=3000) · [Ejemplo de consulta al BCRA](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-11-12&hasta=2026-11-18) · [Feriados bancarios 2026](https://www.bcra.gob.ar/consulta-feriados-bancarios-2026/).

En la consulta del 17 al 23/12/2026 ambas series devolvieron siete observaciones. El CER cambió el sábado 19, el domingo 20 y el lunes 21. La UVA repitió $ 2.250,40 en esas tres fechas. [Consulta CER](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-12-17&hasta=2026-12-23&limit=10) · [Consulta UVA](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/31?desde=2026-12-17&hasta=2026-12-23&limit=10).

## TIR real y pagos contractuales

La ficha de Finanzas lleva todos los flujos pendientes a pesos de la fecha de liquidación mediante un factor común. En los BONCER y LECER de la ficha, `F = CER(liquidación - 10 hábiles) / CER(emisión original - 10 hábiles)`. La convención indicada redondea ambos índices y el cociente a cuatro decimales. El precio sucio y los flujos deben tener la misma base de valor nominal original (VNO). [Ficha de valuación de Finanzas, pp. 4–8](https://www.argentina.gob.ar/sites/default/files/ficha_tecnica_valuacion_titulos_publicos10052022.pdf#page=4) · [Informe de BYMA/IAMC](https://www.iamc.com.ar/informesmes/).

```text
Flujo valuado i = F × (amortización base i + interés base i)
Precio sucio   = suma de flujo valuado i / (1 + TIR real)^t_i
```

`t_i` mide la fracción de año entre liquidación y pago. La ficha usa 30/360 para el descuento y un único pago permite despejar `TIR real = (flujo valuado / precio sucio)^(1/t) - 1`. Con varios pagos positivos se puede resolver por bisección para `TIR real > -100 %`, incluyendo rendimientos negativos. El devengamiento del cupón se calcula con su propia base contractual sobre el saldo anterior a la cuota de capital de esa fecha. Para un eje de duration, Macaulay es el promedio de las fracciones de año ponderado por el valor presente de cada flujo y la modificada es Macaulay dividida por `1 + TIR real`, bajo descuento efectivo anual. [Ficha de Finanzas, pp. 6–8](https://www.argentina.gob.ar/sites/default/files/ficha_tecnica_valuacion_titulos_publicos10052022.pdf#page=6) · [BYMA/IAMC, curvas y calculadoras](https://www.iamc.com.ar/informesmes/).

El pago contractual nominal de cada servicio se fija con el CER de ese servicio, según su prospecto. En los bonos verificados con rezago de 10 días hábiles, el cociente usa la fecha de fijación del servicio y la fecha de fijación ligada a la emisión original. La TIR real de referencia puede valuarse con el CER conocido de liquidación sin proyectar IPC. Para mostrar un cobro nominal futuro, la observación del día de fijación debe estar publicada o el importe debe presentarse explícitamente como una proyección. [Condiciones de TZXY7](https://www.argentina.gob.ar/normativa/nacional/resoluci%C3%B3n-63-2025-421383/texto) · [Condiciones de TX28, anexo IV, apartado F](https://www.argentina.gob.ar/sites/default/files/infoleg/dec676-4-341150.pdf#page=5).

El valor técnico de liquidación es el factor CER multiplicado por la suma del capital residual y el interés corrido en unidades base. La paridad es el precio sucio dividido por ese valor técnico, con ambos importes por el mismo VNO. [Metodología de LaRueda](https://www.larueda.com.ar/documentacion/metodologias/valuacion-bonos-y-ons/).

| Especie | Término verificado | Fuente contractual |
| --- | --- | --- |
| TZXY7 | Emisión 15/12/2025, vence 31/05/2027, cero cupón y todo el capital al vencimiento. | [Resolución Conjunta 63/2025, art. 5](https://www.argentina.gob.ar/normativa/nacional/resoluci%C3%B3n-63-2025-421383/texto) |
| TZX27 y TZX28 | Emisión 01/02/2024, vencen 30/06/2027 y 30/06/2028, cero cupón y todo el capital al vencimiento. | [Tesoro, condiciones de las reaperturas](https://www.argentina.gob.ar/noticias/llamado-licitacion-de-lecap-boncer-cero-cupon-y-bono-dolar-linked-cero-cupon) |
| TX28 | Emisión 04/09/2020, cupón 2,25% nominal anual, base 30/360, diez cuotas de capital iguales de mayo de 2024 a noviembre de 2028. Los servicios se programan para el día 9 de mayo y noviembre. El llamado de 2022 establece el pago el día hábil siguiente si corresponde, con devengamiento hasta la fecha originalmente prevista. | [Decreto 676/2020, anexo IV, F](https://www.argentina.gob.ar/sites/default/files/infoleg/dec676-4-341150.pdf#page=5) · [Tesoro, condiciones de reapertura](https://www.argentina.gob.ar/noticias/llamado-conversion-de-boncer-tx22-por-una-canasta-de-lecer-y-boncer-o-por-una-canasta-de) |
| TX31 | Emisión 31/05/2022, vence 30/11/2031, cupón 2,50% nominal anual y diez cuotas iguales de mayo de 2027 a noviembre de 2031. | [Resolución Conjunta 40/2022, art. 7](https://www.argentina.gob.ar/normativa/nacional/resoluci%C3%B3n-40-2022-373271/texto) |

Para ampliar a Par, Discount y Cuasipar corresponde identificar cada ISIN y documentar su calendario, capitalizaciones, base residual y regla de fijación. El prospecto de canje de 2010 documenta ajustes sobre bases históricas y un tratamiento de intereses capitalizados en Discount. Los duales CER/TAMAR tienen condiciones propias. [Procedimiento de canje de 2010](https://www.argentina.gob.ar/sites/default/files/procedimiento_de_canje_para_argentina_30042010.pdf) · [Condiciones de emisión del canje de 2005](https://www.argentina.gob.ar/normativa/nacional/decreto-1735-2004-101861/texto) · [Llamado del Tesoro del 09/12/2026](https://www.argentina.gob.ar/noticias/llamado-licitacion-de-instrumentos-del-tesoro-nacional-denominados-en-pesos-y-en-dolares-18).

## Reproducción de resultados publicados

**Licitación del Tesoro del 26/11/2026.** Liquidación 30/11/2026. El décimo día hábil anterior fue el 13/11, considerando el feriado bancario del 23/11. El CER fue 869,63668201314 y se empleó como 869,6367. Se usó 30/360 y precio de corte por VNO $ 1.000. [Llamado y liquidación](https://www.argentina.gob.ar/node/522284) · [Resultados oficiales](https://www.argentina.gob.ar/node/522632) · [CER](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-11-13&hasta=2026-11-13) · [Calendario BCRA](https://www.bcra.gob.ar/consulta-feriados-bancarios-2026/).

| Especie | Fijación base | CER base a 4 decimales | Factor | Precio | Días 30/360 | TIREA calculada | Publicada |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TZXY7 | [28/11/2025](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2025-11-28&hasta=2025-11-28) | 659,6789 | 1,3183 | $ 1.287,00 | 180 | 4,92317% | 4,92% |
| TZX28 | [18/01/2024](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2024-01-18&hasta=2024-01-18) | 200,3880 | 4,3398 | $ 3.606,00 | 570 | 12,41046% | 12,41% |

**Cierres secundarios del 27/11/2026.** Se tomaron los precios de cierre a 24 h por VNO $ 100 del informe de Becerra, con liquidación 30/11/2026 y el mismo CER de liquidación del ejemplo anterior. La reproducción con días corridos sobre 365 coincide con las tres tasas publicadas al redondear a dos decimales. La duration del informe coincide con Macaulay para estos tres ejemplos. [Becerra Bursátil, tabla de bonos CER](https://bbsa.com.ar/wp-content/uploads/2026/11/Becerra_Bonos_en_Pesos_2026-11-27.pdf#page=6).

| Especie | Precio | TIR calculada Act/365 | Publicada | Macaulay calculada en años | Duration publicada |
| --- | ---: | ---: | ---: | ---: | ---: |
| TZXY7 | $ 129,40 | 3,80167% | 3,80% | 0,49863 | 0,50 |
| TZX28 | $ 365,45 | 11,46419% | 11,46% | 1,58356 | 1,58 |
| TX28 | $ 1.430,00 | 9,26239% | 9,26% | 1,15784 | 1,16 |

Para TX28 se tomó el CER base del 21/08/2020 (22,5440 tras redondear) y se obtuvo un factor de 38,5751. Con un residual de $ 40 por VNO $ 100 quedaron cuatro flujos base de $ 10,45, $ 10,3375, $ 10,225 y $ 10,1125. El primer servicio cae el domingo 09/05/2027 y para el descuento se usa el lunes 10/05. Los otros se ubican el 09/11/2027, 09/05/2028 y 09/11/2028. Descontar el primero el domingo habría dado 9,26861%. [CER base](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2020-08-21&hasta=2020-08-21) · [Condiciones del TX28](https://www.argentina.gob.ar/noticias/llamado-conversion-de-boncer-tx22-por-una-canasta-de-lecer-y-boncer-o-por-una-canasta-de).

**TZX27 en LaRueda, cierre del 18/12/2026.** Precio sucio de $ 426,95 por VNO 100, liquidación 21/12, CER de referencia 882,13642360883 del 03/12 y CER base 200,38801458912 del 18/01/2024. Con Act/365, 191 días y el cociente a precisión completa, se obtienen TIR real 6,02087%, valor técnico $ 440,21416, paridad 96,98688% y duración modificada 0,49357 años. Los cuatro valores coinciden al redondear a la precisión de la ficha. La misma cotización con la convención de Finanzas de 30/360 y cuatro decimales da 5,99875%. [Ficha TZX27](https://www.larueda.com.ar/datos/bonos/TZX27/?page=1) · [CER de liquidación](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-12-03&hasta=2026-12-03).

**Casos de la ficha de Finanzas.** Su ejemplo de un solo servicio da −16,01% con precio $ 2.232,50 por VNO $ 1.000, 144 días 30/360 y flujo valuado de $ 2.082,05. En su ejemplo de varios pagos, redondear la fracción CER a cuatro decimales como indica el texto da 1,57718%. Con la fracción sin redondear se reproduce el 1,5775% publicado. La diferencia es alrededor de 0,032 puntos básicos. Conviene dejar explícito el redondeo elegido para cada fixture. [Ficha de Finanzas, pp. 6–8](https://www.argentina.gob.ar/sites/default/files/ficha_tecnica_valuacion_titulos_publicos10052022.pdf#page=6).

## Referencias de producto

- BYMA/IAMC agrupa bonos y letras CER y permite usar duration modificada o días al vencimiento como eje. Su calculadora e instructivo identifican el precio sucio, el CER del BCRA y la base de descuento. [Informe diario BYMA/IAMC](https://www.iamc.com.ar/informeslecap/) · [Instructivo BYMA Educa](https://data-widgets.byma.com.ar/wp-content/uploads/2023/06/BYMAEDUCA-Instructivo-para-utilizar-la-Calculadora-de-Bonos.pdf#page=5).
- Rava publica una tabla de bonos ajustados por CER con precio, TIR y duration modificada. Sirve como contraste visual y de orden de magnitud. [Curva de rendimientos de Rava](https://www.rava.com/herramientas/curva-de-rendimientos).
- Becerra muestra TIR real, TEM real, duration, paridad y liquidez. El contraste anterior utiliza una rueda fechada, unidad de precio indicada y plazo de liquidación declarado. [Informe de bonos en pesos, 27/11/2026](https://bbsa.com.ar/wp-content/uploads/2026/11/Becerra_Bonos_en_Pesos_2026-11-27.pdf#page=6).

## Incorporación a ChuchoTriz

### Curva y tabla

Agregar **Bonos CER** al selector de familias de [Curva y tabla](../../src/capitalizables/Capitalizables.tsx). El gráfico puede reutilizar [YieldChart](../../src/capitalizables/CurveChart.tsx) con etiquetas configurables para mostrar **TIR real anual** en Y y **duración modificada en años** en X, siguiendo la presentación de BYMA Educa. La tabla al costado conserva vencimiento y días corridos para ubicar a los títulos que amortizan en distintas fechas. Mostrar precio sucio en ARS por VNO 100, TIR real, duración modificada, paridad, próximo pago y estado. El detalle muestra rueda, liquidación, hora del precio, las dos fechas y valores CER, capital residual, intereses corridos, base de descuento, flujos valuados con el CER de liquidación y fuentes. Si el usuario consulta el pago nominal y el CER de ese servicio ya está publicado, mostrarlo como **importe del servicio** con su fecha de referencia. [BYMA Educa, construcción de la curva](https://data-widgets.byma.com.ar/wp-content/uploads/2023/06/BYMA-Educa-Calculadora-de-Bonos-Taller-3-Presentacion.pdf#page=9).

El catálogo inicial puede empezar con **TZXM7, TZXY7, TZX27, TZXO7, TZX28 y TX28**. Por bono se necesita especie ARS, ISIN, fecha de emisión original, fecha y fuente del CER base, plazo de ajuste y cronograma base por VNO 100, con cupón y amortización separados. Conservar las fechas contractuales y las fechas efectivas de pago para reflejar la cláusula de días inhábiles. La fuente de precio es el último operado de la rueda a 24 h en Matriz. El lector de [Bonos USD](../../public/ratio-operations-reader.js) ya resuelve especies ARS a 24 h y devuelve factor de precio y hora. Verificar ticker, unidad y tratamiento del precio sucio en el catálogo efectivo de Matriz antes de habilitar cada punto. [Llamado TZXM7](https://www.argentina.gob.ar/node/439747) · [Llamado TZXY7 y TZXO7](https://www.argentina.gob.ar/node/523848) · [Llamado TZX27 y TZX28](https://www.argentina.gob.ar/node/433582) · [Decreto 676/2020, anexo IV](https://www.argentina.gob.ar/sites/default/files/infoleg/dec676-4-341150.pdf#page=5) · [Circular BYMA 3590](https://data-widgets.byma.com.ar/wp-content/uploads/2024/05/BYMAA-CIR3590-Plazo-de-liquidacion-CONTADO-NORMAL-o-CONTADO-24-hs.pdf).

### Cálculo y datos

- Extraer el cálculo numérico reutilizable de [bonds.ts](../../src/capitalizables/bonds.ts) para recibir flujos, precio y fracciones de año ya determinadas. Su entrada actual usa Actual/365 y devuelve Macaulay. Para CER se propone **30/360 y cociente CER a cuatro decimales** como convención visible, y duración modificada calculada a partir de Macaulay. Mantener los tests de Bonos USD al extraer el cálculo. Cerca de un servicio, verificar el derecho al cobro y la fecha efectiva de pago antes de incluir el flujo y calcular TIR.
- El calendario bursátil determina la rueda y su liquidación T+1. Los días hábiles bancarios determinan la fecha del CER. El 7/12/2026 sirve como caso de regresión porque BYMA publicó rueda sin liquidación y BCRA lo listó como no laborable bancario. [Calendario BYMA](https://www.byma.com.ar/mercado/calendario-bursatil) · [Feriados bancarios BCRA](https://www.bcra.gob.ar/consulta-feriados-bancarios-2026/).

La rueda del 30/12/2026 liquida el 04/01/2027. BYMA informó que el 31/12 y el 01/01 no hay negociación ni liquidación. El lunes 04/01 es la reapertura publicada en el cronograma de fiestas. La consulta del 30/12/2026 encontró el cronograma de 2026 y el feriado del 01/01 en el calendario oficial, pendiente la publicación del calendario anual de 2027. La fecha del cierre de 2026 se incorpora a la curva y a la comparación histórica. Para las ruedas nuevas con liquidación fuera de la cobertura se mantiene el ingreso manual. [Calendario BYMA](https://www.byma.com.ar/mercado/calendario-bursatil) · [Contado normal T+1](https://www.byma.com.ar/newsroom/desde-el-27052024-byma-reduce-el-ciclo-de-liquidacin-de-operaciones-de-contado-normal) · [Cronograma de fiestas](https://elcronista-el-cronista-prod.web.arc-cdn.net/finanzas-mercados/navidad-en-la-city-como-operaran-los-bancos-y-la-bolsa-en-las-fiestas-y-hasta-cuando-se-podra-rescatar-fondos/).

Para el rezago CER, la UVA del 04/01/2027 es $2.264,49. La fórmula del BCRA reproduce ese valor con el CER del 31/12 (896,71291548901), mientras que con el CER del 30/12 da $2.263,41. La serie publicada cuenta el 31/12 como hábil para ese cálculo. [Metodología UVA del BCRA, p. 28](https://www.bcra.gob.ar/archivos/Pdfs/PublicacionesEstadisticas/tasmet.pdf#page=28) · [UVA del 04/01](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/31?desde=2027-01-04&hasta=2027-01-04) · [CER del 30 y 31/12](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-12-30&hasta=2026-12-31).
- Extender el [worker BCRA](../../src/bcraA3500Worker.ts) y reutilizar el permiso opcional de la misma API. Usar una caché CER por fecha, separada de A 3500. Guardar el valor recibido y aplicar el redondeo en el cálculo. Consultar al entrar a la familia CER o al pedir una ventana histórica, sólo por fechas necesarias. Desduplicar fechas e intervalos cercanos y limitar las consultas sobre fallas. Un mismo CER de liquidación sirve a los títulos que comparten regla, y cada bono mantiene su propia base. Si faltan cotización, unidad, fecha de liquidación o CER exacto, mantener la fila con su estado y dibujar los puntos válidos.
- Para **Comparar**, usar los cierres ARS a 24 h y calcular cada rueda con su propia fecha de liquidación, CER y flujos elegibles. El promedio se calcula sobre las TIR individuales válidas. Mostrar cuántas ruedas aportaron a cada punto. El [lector histórico actual](../../public/ratio-operations-reader.js) valida los instrumentos contra un catálogo que excluye CER. Reutilizar la lectura de cierres con validación por familia y especie, manteniendo el catálogo contractual como autoridad para los flujos.

### Validación de la implementación

- Usar los ejemplos numéricos de esta nota para comprobar cupón cero, TIR negativa, múltiples servicios, amortización parcial y corrimiento de un pago inhábil. Agregar casos para fecha de CER ausente, feriado y cambio de año, reapertura con CER base original, precio por VNO distinto de 100 y cercanía al corte de un pago.
- Registrar la vista en el [plan de QA](../../tools/qa/test-plan.mjs) y probar en claro y oscuro los estados con datos, precarga, cobertura parcial y error de fuente. Medir arranque, reposo y apertura. Comprobar cero consultas CER en arranque y reposo fuera de la pestaña, cantidad de consultas en entrada fría, reapertura con caché y comparación, y recalcular la TIR ante una nueva cotización sin volver a pedir el índice. Confirmar en Matriz la especie, timestamp, plazo y factor de un cupón cero y un amortizante, y cotejar cada TIR con un cierre o precio controlado en la misma convención. [Regresión manual](../manual-regression.md).

## Validación de la vista en Matriz

21/12/2026. ChuchoTriz Free 0.0.50, paquete local sobre `5ef7689`. Matriz Cocos entregó las seis especies `bm_MERV_<ticker>_24hs` en ARS, factor de cotización 0,01 y último operado de la rueda. La liquidación fue el 22/12/2026. El worker del perfil compartido descargó y guardó el CER de fijación del 04/12/2026, 882,77654256423. [Serie 30 del BCRA](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-12-04&hasta=2026-12-04).

| Especie | Hora Buenos Aires | Precio ARS por VNO 100 | TIR real 30/360 |
| --- | --- | ---: | ---: |
| TZXM7 | 16:54:43 | 240,85 | 5,40% |
| TZXY7 | 17:00:13 | 130,55 | 5,80% |
| TZX27 | 16:56:43 | 427,15 | 6,08% |
| TZXO7 | 16:50:46 | 104,60 | 7,81% |
| TZX28 | 17:00:08 | 371,90 | 11,77% |
| TX28 | 17:00:05 | 1.437,00 | 10,82% |

La vista instalada mostró 6/6 puntos y cuatro servicios pendientes para TX28 en ambos temas. Se probó el tema claro con el selector de tema del documento y se restauró el oscuro original. El caso automatizado `bonos-cer` pasó siete verificaciones por tema con mercado e índice simulados. El grupo `capitalizables` pasó 116 comprobaciones por tema para las vistas existentes. Los tests de Vitest y el verificador del paquete pasaron.

En el fixture oscuro del Chrome compartido se alternaron tres corridas por paquete con CPU 4×, caché HTTP desactivada y muestra de reposo de 0,8 s. El paquete instalado anterior y el candidato obtuvieron medianas respectivas de 560 y 375 ms hasta el enlace de configuración, 277 y 327 ms al abrir «Curva y tabla», y 9 y 11 ms de trabajo del hilo principal en reposo. Los rangos se superpusieron. Ambos registraron cero cargas del módulo CER y cero consultas del índice antes de abrir la familia. Al abrir **Bonos CER**, la mediana hasta los seis puntos fue de 961 ms con datos simulados. En 10,6 s de uso activo se observaron tres lecturas de mercado contando la inicial y una sola consulta CER. En los 5,2 s posteriores a cambiar de familia los contadores siguieron iguales.

### Comparación histórica y promedio

La comparación quedó validada en Matriz Cocos el 21/12/2026. En **Promedio**, el período del 05/12 al 18/12 tuvo nueve ruedas válidas para cada uno de los seis bonos. El promedio por especie usa la media de las TIR y duraciones obtenidas por rueda, con el cierre 24 h, la fecha de liquidación y el CER que aplican a cada una.

| Rueda histórica | Liquidación | Fijación CER | Cierre TZX27 por VNO 100 | TIR real 30/360 |
| --- | --- | --- | ---: | ---: |
| 07/12/2026 | 09/12/2026 | 20/11/2026 · 873,8570 | 425,70 | 4,41% |
| 18/12/2026 | 21/12/2026 | 03/12/2026 · 882,1364 | 426,95 | 6,00% |

En ambos temas la instalación mostró seis puntos actuales y seis de comparación, con la tabla completa. La regresión `bonos-cer` pasó doce comprobaciones por tema, incluidas la cobertura parcial, la fecha histórica y la desactivación. La regresión `capitalizables` pasó 116 por tema. Pasaron `npm test`, seguridad y el empaquetado Free.

Se alternaron tres corridas del paquete anterior y del candidato en el Chrome compartido con CPU 4× y caché HTTP desactivada. La mediana hasta el enlace de configuración fue 376 y 349 ms, respectivamente. El trabajo del hilo principal durante 0,8 s de reposo tuvo una mediana de 6 ms en ambos. Ya dentro de Curva y tabla, los seis puntos actuales aparecieron en 1.027 y 1.070 ms, con rangos superpuestos. El candidato mostró también los seis puntos del promedio a los 1.088 ms de mediana desde el clic en Bonos CER.

La comparación inició seis lecturas de cierres de Matriz y una solicitud agrupada de CER en el fixture. Durante 10,5 s de uso se añadieron dos lecturas de cotizaciones actuales y ninguna de cierres o CER. Al apagarla, los contadores de cierres y CER quedaron estables. Al reactivarla se reutilizaron los cierres y se consultó la caché CER del worker. La prueba unitaria del worker verificó una única descarga del rango y la reutilización del índice sin otra descarga.

### Catálogo ampliado y filtros por familia

Se identificaron las 19 especies del listado en vivo de Bonistas y se confirmó su especie ARS a 24 h en Matriz. Se sumó la LECER X29E7, también disponible a 24 h. La clasificación sigue las condiciones de emisión y ubica como BONCER cero cupón los seis TZX que Bonistas publica en su bloque LECER. El gráfico ajusta por separado las curvas actuales e históricas de cada familia con suficientes datos. La única LECER del catálogo aporta un punto en cada período disponible. [Listado de Bonistas](https://bonistas.com/bonos-cer-hoy) · [Fuentes de las emisiones recientes](fuentes-cer-emisiones-recientes.md) · [Fuentes de los bonos de canje](fuentes-cer-canje.md).

| Familia | Cantidad | Especies |
| --- | ---: | --- |
| BONCER cero cupón | 12 | TZXM7, TZXA7, TZXY7, TZX27, TZXS7, TZXO7, TZXD7, TZXM8, TZX28, TZXS8, TZXD8, TZXM9 |
| BONCER con cupón | 2 | TX28, TX31 |
| LECER | 1 | X29E7 |
| Canje CER | 5 | DICP, DIP0, PARP, PAP0, CUAP |

Validación instalada en Matriz Cocos para la rueda 21/12/2026. Las veinte especies tuvieron TIR actual y promedio. En el período 05–18/12, PAP0 aportó ocho ruedas con cierre válido y las otras diecinueve aportaron nueve. Con **Canje CER** aislado, la tabla quedó en cinco especies y el gráfico mostró cinco puntos actuales y cinco de promedio. Se verificó en claro y oscuro y se restauró el tema original.

La regresión automatizada CER pasó 16 comprobaciones en cada tema, incluidas el filtro y la continuidad de color entre las curvas de cada familia. Pasaron también las 116 comprobaciones por tema del grupo de capitalizables y Bonos USD, las pruebas de Node y Vitest, la revisión de seguridad y el empaquetado Free.

Se alternaron tres corridas de la versión anterior y la ampliada en el Chrome compartido con CPU 4× y caché HTTP desactivada. Las medianas desde el clic en Bonos CER hasta ver actual y promedio fueron 1.181 ms con seis especies y 1.251 ms con veinte, con rangos superpuestos. En ambas versiones hubo cero cargas del módulo CER o solicitudes CER antes de entrar a la familia. La carga histórica ampliada leyó veinte series de Matriz en cinco lotes de cuatro y emitió una solicitud agrupada de índices históricos. Aislar Canje con tres clics tomó 389 ms en la corrida controlada y reutilizó los datos. Durante los 10,3 s siguientes solo se agregaron dos lecturas del último operado.

### Correcciones de revisión

Cuando la rueda actual queda fuera de la cobertura del calendario BYMA, la comparación conserva las ruedas anteriores con liquidación confirmada. La liquidación actual sigue admitiendo confirmación manual. Para las ruedas de comienzos de enero de 2026, el rezago CER puede retroceder a diciembre de 2025. Los valores oficiales de UVA de Navidad y Año Nuevo corroboran que el 24 y el 31 de diciembre de 2025 se trataron como hábiles bancarios. La consulta de bonos sigue usando exclusivamente CER. [Calendario bursátil de BYMA](https://www.byma.com.ar/mercado/calendario-bursatil) · [Feriados bancarios 2025](https://www.bcra.gob.ar/consulta-feriados-bancarios-2025/) · [UVA oficial del 24/12/2025 al 02/01/2026](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/31?desde=2025-12-24&hasta=2026-01-02).

El cálculo comparte el control de cercanía al corte de pagos con la curva USD y también abarca el período entre la fecha contractual CER y el pago corrido. Las TIR afectadas quedan fuera del promedio. El worker conserva una cola por serie para que un pedido CER pendiente no demore el acceso a A 3500. La regresión CER corre en claro y oscuro también en los checks ordinarios de la PR.

## Revisión de la curva CER del 23/12/2026

### Liquidación y CER de referencia

La rueda del miércoles 23/12/2026 liquida el lunes 28/12 en contado normal T+1. BYMA programó negociación sin liquidación el jueves 24/12 y el viernes 25/12 es feriado. El rezago del CER se cuenta en días hábiles del calendario aplicable a la valuación, con un propósito distinto al de la liquidación bursátil. El calendario de feriados bancarios incluye el 25 y la Comunicación B 13278 dispone operatoria de MEP y CRyL con horario especial el 24. Contando el 24, los diez hábiles anteriores al 28 son 24, 23, 22, 21, 18, 17, 16, 15, 14 y **11/12**. Se confirmó por la serie 30 del BCRA que el 11/12 vale **887,2704001418** y el 10/12 vale **886,62702260024**. [Calendario BYMA](https://www.byma.com.ar/mercado/calendario-bursatil) · [Contado normal T+1](https://www.byma.com.ar/newsroom/desde-el-27052024-byma-reduce-el-ciclo-de-liquidacin-de-operaciones-de-contado-normal) · [Feriados bancarios](https://www.bcra.gob.ar/consulta-feriados-bancarios-2026/) · [Comunicación B 13278](https://www.bcra.gob.ar/archivos/Pdfs/comytexord/B13278.pdf#page=1) · [Serie 30 del BCRA, diciembre](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-12-10&hasta=2026-12-11).

La serie UVA aporta un control independiente sobre el calendario del propio BCRA. La fórmula oficial toma el CER del día bancario anterior. Para el 28/12, el BCRA publicó $2.256,89 de UVA, que coincide con `14,05 × 893,70327815653 / 5,56363496196`, usando el CER del 24/12 y el CER base del 31/03/2016. Usando el CER del 23/12 se obtendría $2.255,81. [Metodología UVA del BCRA, p. 28](https://www.bcra.gob.ar/archivos/Pdfs/PublicacionesEstadisticas/tasmet.pdf#page=28) · [UVA del 28/12](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/31?desde=2026-12-28&hasta=2026-12-28) · [Serie 30 del BCRA, 23–24/12](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-12-23&hasta=2026-12-24) · [CER del 31/03/2016](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2016-03-31&hasta=2016-03-31).

La ficha de Finanzas descuenta los flujos de los BONCER sobre 30/360 con TIR efectiva anual, actualiza con el CER de diez hábiles antes de liquidar y prescribe redondear a cuatro decimales ambos índices y el cociente. Estas reglas son coherentes con la convención de ChuchoTriz. El CER de liquidación sirve para expresar los flujos a valor real de esa fecha. Para los cobros nominales, el contrato fija el índice de cada servicio. [Ficha de valuación de Finanzas, pp. 6–8](https://www.argentina.gob.ar/sites/default/files/ficha_tecnica_valuacion_titulos_publicos10052022.pdf#page=6).

### Comparación con el sitio de las capturas

El orden de las columnas y los grupos de especies de las dos tablas blancas coincide con Bonistas. Los valores `dF` de 93 para TZXM7, 123 para TZXA7, 154 para TZXY7 y 184 para TZX27 apuntan a la misma liquidación del 28/12. Al tomar los CER base correspondientes y el índice del **10/12**, con el cociente sin redondear, se reproducen los valores técnicos publicados de TZXM7 (245,387), TZXA7 (136,007), TZXY7 (134,403), TZX27/TZX28 (442,455), TZXO7/TZXD8 (112,020) y TZXD7 (327,111). Es el ajuste que resulta de excluir el 24/12 del conteo para un T+1 del 28/12. Es una inferencia numérica sobre esa captura. La página consultada no documenta ese conteo. [Bonistas, bonos CER](https://bonistas.com/bonos-cer-hoy).

TZXD8 figura sin rueda en ChuchoTriz. El otro sitio muestra $91 y 191,1 millones de volumen. Ambos datos coinciden con precio y volumen nominal del 22/12 a las 16:46 ($91 y 191.147.638) en la ficha de Nix. La ficha de Bonistas también identifica $91 como cierre anterior. [Nix, TZXD8 BYMA a 24 h](https://nixvaloresweb.prod.ingecloud.com/Bursatil/Especie/TZXD8/MERVAL/24hs.) · [Bonistas, ficha TZXD8](https://bonistas.com/bono-cotizacion-rendimiento-precio-hoy/TZXD8).

Bonistas muestra un único valor técnico de $122,622 para TZXS7, TZXS8, TZXM8 y TZXM9. Ese valor resulta de dividir el CER del 10/12 por 723,05998062192 y multiplicar por 100. El Tesoro emitió los bonos de septiembre el 31/03/2026 y los de marzo el 01/04/2026. Con los feriados bancarios del 23 y 24 de marzo, sus bases de diez hábiles corresponden al 13/03 (723,05998062192) y 16/03 (725,20640921375), respectivamente. Con la segunda base y el índice del 10/12, el VT de TZXM8 y TZXM9 sería $122,259. [Resolución Conjunta 16/2026, arts. 2, 3, 7 y 8](https://www.argentina.gob.ar/normativa/nacional/norma-424419/texto) · [Feriados bancarios](https://www.bcra.gob.ar/consulta-feriados-bancarios-2026/) · [Serie 30 del BCRA, marzo](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-03-13&hasta=2026-03-16).

Como control independiente, la licitación del 15/04, liquidada el 17/04, publicó TIREA de 7,95% para TZXM9 a $810 por VNO 1.000 y 7,60% para TZXS8 a $850,60. Con CER de fijación 735,98602673786 (01/04), bases distintas y 30/360, se obtienen respectivamente **7,9520%** y **7,6040%**. Aplicar a TZXM9 la base de septiembre da 8,0602%. [Llamado del Tesoro](https://www.argentina.gob.ar/noticias/llamado-licitacion-de-instrumentos-del-tesoro-nacional-denominados-en-pesos-y-en-dolares-1) · [Resultados oficiales](https://www.argentina.gob.ar/node/498260) · [Serie 30 del BCRA, abril](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-04-01&hasta=2026-04-01).

### Condiciones de emisión contrastadas

| Especie | Condiciones aplicables a la rueda | Fuente |
| --- | --- | --- |
| TZXA7 | Bono cero cupón emitido el 28/11/2025. Amortiza íntegramente el 30/04/2027, con CER desde diez hábiles anteriores a la emisión. La resolución lo denomina bono y explicita cero cupón. | [Resolución Conjunta 60/2025, art. 2](https://www.argentina.gob.ar/normativa/nacional/norma-420652/texto) · [CER base 12/11/2025](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2025-11-12&hasta=2025-11-12) |
| TX28 | Cupón 2,25% nominal anual sobre saldos ajustados y diez amortizaciones iguales cada 9 de mayo y noviembre desde mayo de 2024. Quedan cuatro cuotas de $10 de capital por VNO 100, más cupones base de $0,45, $0,3375, $0,225 y $0,1125. El primer servicio pendiente se programa para el domingo 09/05/2027 y se proyecta al lunes 10/05 con devengamiento hasta la fecha contractual. | [Tesoro, condiciones de reapertura](https://www.argentina.gob.ar/noticias/llamado-conversion-de-boncer-tx22-por-una-canasta-de-lecer-y-boncer-o-por-una-canasta-de) |
| TX31 | Cupón 2,50% nominal anual sobre saldos ajustados con base 30/360. Quedan diez amortizaciones semestrales de $10 de capital por VNO 100 desde mayo de 2027. Extiende los pagos hasta noviembre de 2031, con capital devuelto progresivamente desde el primer flujo pendiente. | [Resolución Conjunta 40/2022, art. 7](https://www.argentina.gob.ar/normativa/nacional/norma-373271/texto) |


### Reproducción con el código de ChuchoTriz

Se ejecutó `valueCerBond` con los precios impresos por VNO 100 y el CER oficial del 11/12. Los 13 BONCER con TIR de la captura local coincidieron a dos decimales. Para la LECER X29E7, $108,43 exactos dan 4,1464% frente al 4,18% de la captura. Un precio de $108,427 se muestra como $108,43 y da 4,1798%. La diferencia es compatible con el redondeo visible. El precio bruto de Matriz para esa operación quedó sin confirmar. [Cálculo CER](../../src/capitalizables/cerBonds.ts) · [Formato visible](../../src/capitalizables/CerCurve.tsx).

La cuarta columna aplica el cálculo local al precio de Bonistas. La última usa también el valor técnico publicado por Bonistas. En los cero cupón, el valor técnico es el único flujo. En los de cupón, se recupera el factor que produce ese valor técnico con el capital residual y el cupón corrido del código, y se aplica a cada pago pendiente. A un decimal, la última columna reproduce las 19 TIR de la referencia con sus datos visibles. [Método del Tesoro](https://www.argentina.gob.ar/sites/default/files/ficha_tecnica_valuacion_titulos_publicos10052022.pdf#page=6) · [Bonistas](https://bonistas.com/bonos-cer-hoy) · [Bonos de canje](fuentes-cer-canje.md).

| Especie | Precio local / Bonistas | TIR local | Cálculo local al precio de Bonistas | TIR Bonistas | TIR con precio y VT de Bonistas |
| --- | ---: | ---: | ---: | ---: | ---: |
| TZXM7 | 241,95 / 241,95 | 5,98% | 5,983% | 5,7% | 5,675% |
| TZXA7 | 136,40 / 136,40 | −0,63% | −0,626% | −0,8% | −0,848% |
| TZXY7 | 130,65 / 130,65 | 7,12% | 7,120% | 6,9% | 6,938% |
| TZX27 | 432,30 / 432,30 | 4,85% | 4,852% | 4,7% | 4,700% |
| TZXS7 | 116,10 / 115,75 | 7,60% | 8,035% | 7,9% | 7,932% |
| TZXO7 | 104,90 / 104,90 | 8,26% | 8,263% | 8,2% | 8,171% |
| TZXD7 | 297,80 / 298,80 | 10,31% | 9,930% | 9,8% | 9,847% |
| TZXM8 | 106,75 / 106,95 | 11,48% | 11,309% | 11,5% | 11,506% |
| TZX28 | 371,70 / 371,40 | 12,33% | 12,385% | 12,3% | 12,331% |
| TZXS8 | 100,80 / 100,80 | 11,88% | 11,875% | 11,8% | 11,805% |
| TZXD8 | — / 91,00 | — | 11,203% | 11,2% | 11,162% |
| TZXM9 | 97,50 / 97,50 | 10,62% | 10,617% | 10,7% | 10,726% |
| TX28 | 1.448,50 / 1.448,00 | 10,70% | 10,737% | 10,7% | 10,662% |
| TX31 | 1.460,00 / 1.460,00 | 13,95% | 13,952% | 13,9% | 13,917% |
| DIP0 | — / 49.100,00 | — | 13,399% | 13,4% | 13,373% |
| DICP | — / 49.755,00 | — | 12,851% | 12,8% | 12,826% |
| PARP | — / 32.300,00 | — | 12,972% | 13,0% | 12,958% |
| PAP0 | — / 33.445,00 | — | 12,318% | 12,3% | 12,305% |
| CUAP | — / 40.900,00 | — | 11,136% | 11,1% | 11,128% |

En TZXA7, el precio de $136,40 supera el valor técnico local de $136,11. Con 122 días en 30/360, `(136,11 / 136,40)^(360 / 122) - 1` da −0,626%. Con el valor técnico de Bonistas de $136,007, da −0,848%. El día de CER explica el cambio del valor técnico y ambos resultados son negativos. En TZXD7, tomar $298,80 en vez de $297,80 baja la TIR local 38 pb. Al aplicar también el valor técnico de Bonistas baja otros 8 pb y da 9,847%, visible como 9,8% a un decimal.

### Diferencia de convención en fin de mes

La decisión de esta revisión es mantener la convención 30E/360 de ChuchoTriz.

`days30360` limita siempre los días 31 a 30, como 30E/360. Dos resultados oficiales de TZXM8 coinciden con contar el día 31 del vencimiento cuando la liquidación cae antes del día 30. En estas fechas, esa regla coincide con 30U/360. La ficha de valuación indica 30/360 y sus ejemplos para BONCER dejan abierta esta distinción. [Cálculo de días](../../src/capitalizables/cerBonds.ts) · [Ficha de valuación](https://www.argentina.gob.ar/sites/default/files/ficha_tecnica_valuacion_titulos_publicos10052022.pdf#page=6).

| Liquidación TZXM8 | CER de referencia | Precio por VNO 100 | TIR Tesoro | TIR código actual | TIR contando el 31 cuando corresponde |
| --- | ---: | ---: | ---: | ---: | ---: |
| 20/04/2026, conversión | 739,3874 | 90,437 | 6,35% | 6,3619% | 6,3525% |
| 30/06/2026, efectivo | 791,4897 | 95,25 | 8,09% | 8,0892% | 8,0892% |
| 17/07/2026, efectivo | 799,7572 | 96,60 | 8,07% | 8,0886% | 8,0749% |

El 20/04 es la liquidación T+3 de la conversión. El 17/04 fue el plazo T+2 de la licitación por efectivo y de la transferencia previa del título elegible. [Llamado de abril](https://www.argentina.gob.ar/noticias/llamado-licitacion-de-instrumentos-del-tesoro-nacional-denominados-en-pesos-y-en-dolares-1) · [Resultados de abril](https://www.argentina.gob.ar/node/498260) · [Llamado de junio](https://www.argentina.gob.ar/noticias/llamado-licitacion-de-instrumentos-del-tesoro-nacional-denominados-en-pesos-y-en-dolares-6) · [Resultados de junio](https://www.argentina.gob.ar/noticias/resultado-de-la-licitacion-por-efectivo-de-instrumentos-del-tesoro-nacional-denominados-5) · [Llamado de julio](https://www.argentina.gob.ar/noticias/llamado-licitacion-de-instrumentos-del-tesoro-nacional-denominados-en-pesos-y-en-dolares-7) · [Resultados de julio](https://www.argentina.gob.ar/noticias/resultado-de-la-licitacion-por-efectivo-de-instrumentos-del-tesoro-nacional-denominados-6).

En la captura, esa regla llevaría TZXM7 de 5,9834% a 5,9172% y TZXM8 de 11,4754% a 11,4487%, con los precios y el CER locales. El impacto es de 6,6 y 2,7 pb, respectivamente. La TIR del TZXA7, cuyo vencimiento cae el día 30, queda igual.

### Forma de la curva

- **Universo.** La captura de ChuchoTriz tiene Canje CER desactivado. Faltan del gráfico DIP0, DICP, PARP, PAP0 y CUAP, que en la referencia alcanzan hasta 8,72 años de duración. Los seis TZX clasificados como LECER por Bonistas son bonos cero cupón según el Tesoro. ChuchoTriz los ajusta junto a los otros BONCER cero cupón. [Familias y filtros](../../src/capitalizables/CerCurve.tsx) · [Emisiones](fuentes-cer-emisiones-recientes.md).
- **Precio de rueda.** El gráfico actual exige un último operado de la fecha de la rueda. Al pasar el precio de $91 de TZXD8 con su fecha del 22/12, el código lo omite en la rueda del 23/12. Al simular un negocio de esa rueda al mismo precio, calcula 11,203%. [Filtro de fecha](../../src/capitalizables/bonds.ts#L117) · [TZXD8 en Nix](https://nixvaloresweb.prod.ingecloud.com/Bursatil/Especie/TZXD8/MERVAL/24hs.).
- **Ajuste.** El punto de TZXA7 entra en el ajuste logarítmico de los cero cupón. El extremo izquierdo de esa línea es 3,07% en la captura. Al recalcular la línea excluyendo ese punto para medir su influencia, pasa a 4,97% con los mismos valores de los demás bonos. La línea de BONCER con cupón se apoya en dos puntos, TX28 y TX31. [Ajuste logarítmico](../../src/capitalizables/model.ts#L107) · [Series del gráfico](../../src/capitalizables/CurveChart.tsx).
- **Duración.** ChuchoTriz divide la duración de Macaulay por `1 + TIR efectiva anual`. Para TX28 y TX31 la captura externa ubica los puntos en 1,02 y 2,20 años frente a 0,97 y 2,07. Los valores externos son compatibles con dividir por `1 + TIR/2` para bonos con cupón semestral. Esa convención se infiere a partir de la captura y modifica el eje horizontal aunque la TIR apenas cambie. [Duración del código](../../src/capitalizables/cerBonds.ts#L130) · [Bonistas](https://bonistas.com/bonos-cer-hoy).
