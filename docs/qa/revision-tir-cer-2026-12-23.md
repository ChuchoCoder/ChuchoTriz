# Revisión de la curva CER del 23/12/2026

## Liquidación y CER de referencia

La rueda del miércoles 23/12/2026 liquida el lunes 28/12 en contado normal T+1. BYMA programó negociación sin liquidación el jueves 24/12 y el viernes 25/12 es feriado. El rezago del CER se cuenta en días hábiles del calendario aplicable a la valuación, con un propósito distinto al de la liquidación bursátil. El calendario de feriados bancarios incluye el 25 y la Comunicación B 13278 dispone operatoria de MEP y CRyL con horario especial el 24. Contando el 24, los diez hábiles anteriores al 28 son 24, 23, 22, 21, 18, 17, 16, 15, 14 y **11/12**. Se confirmó por la serie 30 del BCRA que el 11/12 vale **887,2704001418** y el 10/12 vale **886,62702260024**. [Calendario BYMA](https://www.byma.com.ar/mercado/calendario-bursatil) · [Contado normal T+1](https://www.byma.com.ar/newsroom/desde-el-27052024-byma-reduce-el-ciclo-de-liquidacin-de-operaciones-de-contado-normal) · [Feriados bancarios](https://www.bcra.gob.ar/consulta-feriados-bancarios-2026/) · [Comunicación B 13278](https://www.bcra.gob.ar/archivos/Pdfs/comytexord/B13278.pdf#page=1) · [Serie 30 del BCRA, diciembre](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-12-10&hasta=2026-12-11).

La serie UVA aporta un control independiente sobre el calendario del propio BCRA. La fórmula oficial toma el CER del día bancario anterior. Para el 28/12, el BCRA publicó $2.256,89 de UVA, que coincide con `14,05 × 893,70327815653 / 5,56363496196`, usando el CER del 24/12 y el CER base del 31/03/2016. Usando el CER del 23/12 se obtendría $2.255,81. [Metodología UVA del BCRA, p. 28](https://www.bcra.gob.ar/archivos/Pdfs/PublicacionesEstadisticas/tasmet.pdf#page=28) · [UVA del 28/12](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/31?desde=2026-12-28&hasta=2026-12-28) · [Serie 30 del BCRA, 23–24/12](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-12-23&hasta=2026-12-24) · [CER del 31/03/2016](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2016-03-31&hasta=2016-03-31).

La ficha de Finanzas descuenta los flujos de los BONCER sobre 30/360 con TIR efectiva anual, actualiza con el CER de diez hábiles antes de liquidar y prescribe redondear a cuatro decimales ambos índices y el cociente. Estas reglas son coherentes con la convención de ChuchoTriz. El CER de liquidación sirve para expresar los flujos a valor real de esa fecha. Para los cobros nominales, el contrato fija el índice de cada servicio. [Ficha de valuación de Finanzas, pp. 6–8](https://www.argentina.gob.ar/sites/default/files/ficha_tecnica_valuacion_titulos_publicos10052022.pdf#page=6).

## Comparación con el sitio de las capturas

El orden de las columnas y los grupos de especies de las dos tablas blancas coincide con Bonistas. Los valores `dF` de 93 para TZXM7, 123 para TZXA7, 154 para TZXY7 y 184 para TZX27 apuntan a la misma liquidación del 28/12. Al tomar los CER base correspondientes y el índice del **10/12**, con el cociente sin redondear, se reproducen los valores técnicos publicados de TZXM7 (245,387), TZXA7 (136,007), TZXY7 (134,403), TZX27/TZX28 (442,455), TZXO7/TZXD8 (112,020) y TZXD7 (327,111). Es el ajuste que resulta de excluir el 24/12 del conteo para un T+1 del 28/12. Es una inferencia numérica sobre esa captura. La página consultada no documenta ese conteo. [Bonistas, bonos CER](https://bonistas.com/bonos-cer-hoy).

TZXD8 figura sin rueda en ChuchoTriz. El otro sitio muestra $91 y 191,1 millones de volumen. Ambos datos coinciden con precio y volumen nominal del 22/12 a las 16:46 ($91 y 191.147.638) en la ficha de Nix. La ficha de Bonistas también identifica $91 como cierre anterior. [Nix, TZXD8 BYMA a 24 h](https://nixvaloresweb.prod.ingecloud.com/Bursatil/Especie/TZXD8/MERVAL/24hs.) · [Bonistas, ficha TZXD8](https://bonistas.com/bono-cotizacion-rendimiento-precio-hoy/TZXD8).

Bonistas muestra un único valor técnico de $122,622 para TZXS7, TZXS8, TZXM8 y TZXM9. Ese valor resulta de dividir el CER del 10/12 por 723,05998062192 y multiplicar por 100. El Tesoro emitió los bonos de septiembre el 31/03/2026 y los de marzo el 01/04/2026. Con los feriados bancarios del 23 y 24 de marzo, sus bases de diez hábiles corresponden al 13/03 (723,05998062192) y 16/03 (725,20640921375), respectivamente. Con la segunda base y el índice del 10/12, el VT de TZXM8 y TZXM9 sería $122,259. [Resolución Conjunta 16/2026, arts. 2, 3, 7 y 8](https://www.argentina.gob.ar/normativa/nacional/norma-424419/texto) · [Feriados bancarios](https://www.bcra.gob.ar/consulta-feriados-bancarios-2026/) · [Serie 30 del BCRA, marzo](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-03-13&hasta=2026-03-16).

Como control independiente, la licitación del 15/04, liquidada el 17/04, publicó TIREA de 7,95% para TZXM9 a $810 por VNO 1.000 y 7,60% para TZXS8 a $850,60. Con CER de fijación 735,98602673786 (01/04), bases distintas y 30/360, se obtienen respectivamente **7,9520%** y **7,6040%**. Aplicar a TZXM9 la base de septiembre da 8,0602%. [Llamado del Tesoro](https://www.argentina.gob.ar/noticias/llamado-licitacion-de-instrumentos-del-tesoro-nacional-denominados-en-pesos-y-en-dolares-1) · [Resultados oficiales](https://www.argentina.gob.ar/node/498260) · [Serie 30 del BCRA, abril](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2026-04-01&hasta=2026-04-01).

## Condiciones de emisión contrastadas

| Especie | Condiciones aplicables a la rueda | Fuente |
| --- | --- | --- |
| TZXA7 | Bono cero cupón emitido el 28/11/2025. Amortiza íntegramente el 30/04/2027, con CER desde diez hábiles anteriores a la emisión. La resolución lo denomina bono y explicita cero cupón. | [Resolución Conjunta 60/2025, art. 2](https://www.argentina.gob.ar/normativa/nacional/norma-420652/texto) · [CER base 12/11/2025](https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30?desde=2025-11-12&hasta=2025-11-12) |
| TX28 | Cupón 2,25% nominal anual sobre saldos ajustados y diez amortizaciones iguales cada 9 de mayo y noviembre desde mayo de 2024. Quedan cuatro cuotas de $10 de capital por VNO 100, más cupones base de $0,45, $0,3375, $0,225 y $0,1125. El primer servicio pendiente se programa para el domingo 09/05/2027 y se proyecta al lunes 10/05 con devengamiento hasta la fecha contractual. | [Tesoro, condiciones de reapertura](https://www.argentina.gob.ar/noticias/llamado-conversion-de-boncer-tx22-por-una-canasta-de-lecer-y-boncer-o-por-una-canasta-de) |
| TX31 | Cupón 2,50% nominal anual sobre saldos ajustados con base 30/360. Quedan diez amortizaciones semestrales de $10 de capital por VNO 100 desde mayo de 2027. Extiende los pagos hasta noviembre de 2031, con capital devuelto progresivamente desde el primer flujo pendiente. | [Resolución Conjunta 40/2022, art. 7](https://www.argentina.gob.ar/normativa/nacional/norma-373271/texto) |


## Reproducción con el código de ChuchoTriz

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

## Diferencia de convención en fin de mes

La decisión de esta revisión es mantener la convención 30E/360 de ChuchoTriz.

`days30360` limita siempre los días 31 a 30, como 30E/360. Dos resultados oficiales de TZXM8 coinciden con contar el día 31 del vencimiento cuando la liquidación cae antes del día 30. En estas fechas, esa regla coincide con 30U/360. La ficha de valuación indica 30/360 y sus ejemplos para BONCER dejan abierta esta distinción. [Cálculo de días](../../src/capitalizables/cerBonds.ts) · [Ficha de valuación](https://www.argentina.gob.ar/sites/default/files/ficha_tecnica_valuacion_titulos_publicos10052022.pdf#page=6).

| Liquidación TZXM8 | CER de referencia | Precio por VNO 100 | TIR Tesoro | TIR código actual | TIR contando el 31 cuando corresponde |
| --- | ---: | ---: | ---: | ---: | ---: |
| 20/04/2026, conversión | 739,3874 | 90,437 | 6,35% | 6,3619% | 6,3525% |
| 30/06/2026, efectivo | 791,4897 | 95,25 | 8,09% | 8,0892% | 8,0892% |
| 17/07/2026, efectivo | 799,7572 | 96,60 | 8,07% | 8,0886% | 8,0749% |

El 20/04 es la liquidación T+3 de la conversión. El 17/04 fue el plazo T+2 de la licitación por efectivo y de la transferencia previa del título elegible. [Llamado de abril](https://www.argentina.gob.ar/noticias/llamado-licitacion-de-instrumentos-del-tesoro-nacional-denominados-en-pesos-y-en-dolares-1) · [Resultados de abril](https://www.argentina.gob.ar/node/498260) · [Llamado de junio](https://www.argentina.gob.ar/noticias/llamado-licitacion-de-instrumentos-del-tesoro-nacional-denominados-en-pesos-y-en-dolares-6) · [Resultados de junio](https://www.argentina.gob.ar/noticias/resultado-de-la-licitacion-por-efectivo-de-instrumentos-del-tesoro-nacional-denominados-5) · [Llamado de julio](https://www.argentina.gob.ar/noticias/llamado-licitacion-de-instrumentos-del-tesoro-nacional-denominados-en-pesos-y-en-dolares-7) · [Resultados de julio](https://www.argentina.gob.ar/noticias/resultado-de-la-licitacion-por-efectivo-de-instrumentos-del-tesoro-nacional-denominados-6).

En la captura, esa regla llevaría TZXM7 de 5,9834% a 5,9172% y TZXM8 de 11,4754% a 11,4487%, con los precios y el CER locales. El impacto es de 6,6 y 2,7 pb, respectivamente. La TIR del TZXA7, cuyo vencimiento cae el día 30, queda igual.

## Forma de la curva

- **Universo.** La captura de ChuchoTriz tiene Canje CER desactivado. Faltan del gráfico DIP0, DICP, PARP, PAP0 y CUAP, que en la referencia alcanzan hasta 8,72 años de duración. Los seis TZX clasificados como LECER por Bonistas son bonos cero cupón según el Tesoro. ChuchoTriz los ajusta junto a los otros BONCER cero cupón. [Familias y filtros](../../src/capitalizables/CerCurve.tsx) · [Emisiones](fuentes-cer-emisiones-recientes.md).
- **Precio de rueda.** El gráfico actual exige un último operado de la fecha de la rueda. Al pasar el precio de $91 de TZXD8 con su fecha del 22/12, el código lo omite en la rueda del 23/12. Al simular un negocio de esa rueda al mismo precio, calcula 11,203%. [Filtro de fecha](../../src/capitalizables/bonds.ts#L117) · [TZXD8 en Nix](https://nixvaloresweb.prod.ingecloud.com/Bursatil/Especie/TZXD8/MERVAL/24hs.).
- **Ajuste.** El punto de TZXA7 entra en el ajuste logarítmico de los cero cupón. El extremo izquierdo de esa línea es 3,07% en la captura. Al recalcular la línea excluyendo ese punto para medir su influencia, pasa a 4,97% con los mismos valores de los demás bonos. La línea de BONCER con cupón se apoya en dos puntos, TX28 y TX31. [Ajuste logarítmico](../../src/capitalizables/model.ts#L107) · [Series del gráfico](../../src/capitalizables/CurveChart.tsx).
- **Duración.** ChuchoTriz divide la duración de Macaulay por `1 + TIR efectiva anual`. Para TX28 y TX31 la captura externa ubica los puntos en 1,02 y 2,20 años frente a 0,97 y 2,07. Los valores externos son compatibles con dividir por `1 + TIR/2` para bonos con cupón semestral. Esa convención se infiere a partir de la captura y modifica el eje horizontal aunque la TIR apenas cambie. [Duración del código](../../src/capitalizables/cerBonds.ts#L130) · [Bonistas](https://bonistas.com/bonos-cer-hoy).
