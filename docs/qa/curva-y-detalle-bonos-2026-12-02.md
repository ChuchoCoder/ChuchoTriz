# Curva y detalle de bonos USD

Validación del 2 de diciembre de 2026, hora de Buenos Aires. La validación en Matriz se hizo con el código de `6717537` montado temporalmente en una pestaña conectada, usando el lector del candidato para las suscripciones de cotizaciones. `git range-diff` confirmó que el parche funcional es idéntico tras incorporar `b50c8df` de `main`.

## Cotizaciones reales en Matriz

Último operado a 24 h en **USD MEP por VNO 100**, capturado a las 16:47:01. Liquidación el 3 de diciembre. El gráfico mostró cuatro puntos. Al seleccionar una fila se comprobó el precio, la hora del último negocio y el detalle contractual del título.

| Especie | Precio USD | Hora del último | TIR ChuchoTriz | Próximo flujo contractual, USD por VNO 100 |
| --- | ---: | ---: | ---: | --- |
| AL30D | 49,62 | 16:47:00 | 17,77% | 09/01/2027 · 0,24 de interés y 8,00 de capital |
| GD30D | 51,40 | 16:46:21 | 15,28% | 09/01/2027 · 0,24 de interés y 8,00 de capital |
| YMCJD | 97,50 | 16:42:44 | 8,02% | 30/03/2027 · 3,50 de interés |
| BA7DD | 61,23 | 16:39:51 | 16,04% | 01/03/2027 · 2,85 de interés y 3,28 de capital |

El panel también mostró cuatro puntos al pasar a USD cable (AL30C, GD30C, YMCJC y BA7DC). En ARS mostró AL30, GD30, YMCJO y BA37D con precio y con la indicación de ingresar un MEP de referencia para obtener la TIR.

La tabla identifica AL30 y GD30 como soberanos Hard Dollar, YPF Clase XVIII como ON y Buenos Aires Bono A USD 2037 como subsoberano. Las tres plazas usan la clasificación y el calendario del título de origen.

## Comparación con el cierre oficial de BYMA

Se recalculó cada TIR con el precio en USD de la misma especie en el cierre PPT de BYMA del **1 de diciembre a 24 h**, liquidación el **2 de diciembre**. Los cuatro resultados coinciden con la precisión publicada. Los precios de la sección anterior corresponden a la rueda siguiente. [Resumen Diario de Mercado de BYMA](https://www.iamc.com.ar/informesmes/).

| Especie | Cierre USD por VNO 100 | TIR BYMA | TIR ChuchoTriz | Diferencia sin redondear (pb) |
| --- | ---: | ---: | ---: | ---: |
| AL30D | 49,21 | 18,3421% | 18,3421% | +0,0004 |
| GD30D | 50,85 | 16,0002% | 16,0002% | +0,0034 |
| YMCJD | 97,88 | 7,9230% | 7,9230% | +0,0029 |
| BA7DD | 60,88 | 16,2007% | 16,2007% | +0,0015 |

Como segundo contraste, se reprodujeron a dos decimales las TIR de AL30D (17,70%) y GD30D (15,33%) con los precios que Bonerío Local mostraba a 24 h el 2 de diciembre a las 16:45:54. Las vistas de ON y provinciales solicitaron acceso PRO. [Bonerío Local](https://boneriolocal.com.ar/).

## Arranque y sondeo

La comprobación del 2 de diciembre usó cuatro especies por sondeo. El catálogo ampliado incluye 60 instrumentos y solicita las especies disponibles en la moneda seleccionada. El lector de bonos no consulta durante el arranque ni mientras se muestra Capitalizables. Cambiar de familia o esconder la pestaña pausa el sondeo. El módulo de renta fija se carga al abrir Curva y tabla.

## Cotizaciones ARS tras restablecer el reloj del perfil

El 3 de diciembre se reprodujo en el perfil Free un reloj de Playwright fijo a las 16:56:58. El lector descartaba los últimos negocios sellados después de esa hora. Matriz ya mostraba AL30 a 83.170,00 ARS y AL30D a 50,19 USD MEP. Con el reloj sincronizado se comprobaron seis precios ARS con TIR, 49 puntos y un MEP automático AL30/AL30D de 1.657,10 ARS/USD. Se conserva el rechazo de operaciones futuras y fuera de rueda. La prueba de alertas intradiarias ahora simula la fecha únicamente en el documento del fixture.
