# Ratios de instrumentos

## Calculadora de ratios

En un dashboard de Matriz, elegí **Nuevo widget → Calculadora de ratios - ChuchoTriz**.
Escribí los tickers directamente en los campos A y B. Elegí una coincidencia
con un clic o con Enter. La calculadora guarda el par cuando las dos patas
tienen instrumentos distintos. Escape recupera el ticker seleccionado.
El botón **Intercambiar instrumentos A y B** invierte el par en una sola operación.
Ingresá una cantidad en cualquiera de las dos patas. El campo que editaste queda
marcado como **Ingresada** y el otro se actualiza como **Calculada**. Si editás
la cantidad calculada, esa pata pasa a ser el origen.
Los botones de cada instrumento muestran los precios de **Bid** (verde),
**Last** (azul) y **Ask** (rojo). El botón activo queda resaltado. Si cambiás de
precio, la calculadora vuelve a calcular desde la última cantidad que editaste.
**Ratio actual A/B** divide el precio seleccionado de A por el de B y se muestra
si ambas cotizaciones están disponibles, independientemente de la cantidad y la
dirección elegidas. **Calculada** muestra la cantidad estimada de la otra pata
para igualar los montos brutos en la misma moneda. Usa los factores monetarios de
Matriz y redondea al lote más cercano de la pata calculada. Requiere cotizaciones
y lotes de ambas patas. El par se guarda con el dashboard. Cada calculadora guarda
en este perfil de Chrome la pata de partida, la cantidad y la fuente de precio
de cada pata. Al volver al dashboard o recargarlo, la calculadora recupera esos
ajustes y calcula con las cotizaciones vigentes. Al cambiar el par, la calculadora
vuelve a sus valores iniciales. Después de una desconexión, Bid y Ask esperan datos nuevos de
Matriz. Las opciones con factor y lote de catálogo muestran su cantidad en
contratos. Las tasas y las referencias de monitor quedan fuera del cálculo.

## Abrir el gráfico nativo

Cada fila del widget Ratios, del Monitor y de Operaciones abiertas ofrece un
icono de gráfico. Abre una pestaña nueva del mismo broker con A como instrumento
principal, velas de 5 minutos y el indicador nativo Ratio configurado como
`cierre de A / cierre de B`. Conserva los IDs, el orden y las liquidaciones del par.

En un par A/B, B se compara en el eje izquierdo del panel de velas de A.
Con Referencia C, el gráfico muestra las velas de A arriba, el precio de C
en su propio panel intermedio y el ratio de cierres A/B en el panel inferior.
Los tres paneles comparten el eje temporal y usan escalas verticales numéricas.

La apertura espera al gráfico nativo y limpia los indicadores, comparaciones y
dibujos heredados del último diseño en esa pestaña. Después agrega únicamente
el Ratio A/B con **línea blanca** y la comparación B o C solicitada. No guarda ni
reemplaza el diseño predeterminado de Matriz, ni modifica las otras pestañas.
Si Matriz no puede distinguir el símbolo exacto de otra liquidación
o mercado, muestra un error. No agrega el indicador con un símbolo alternativo.
La disponibilidad del histórico depende del broker; la creación del indicador
no garantiza datos en cada intervalo. No se guardan estudios ni se envían órdenes
desde esta acción. Comprueba las funciones y los datos del gráfico en tiempo de
ejecución; no bloquea por el número de versión de Matriz ni exige que se muestre.

## Dólar intradiario y gráfico contra Referencia C

En un dashboard de Matriz, elegí **Nuevo widget → Grafico intradiario de ratio - ChuchoTriz**.
El widget arranca en MEP AL30 a 24 h. Tocá el par para elegir el instrumento A
y el instrumento B del catálogo de Matriz. El gráfico muestra A dividido B.
Cada widget guarda los dos instrumentos con su identidad exacta, incluido el
plazo, y su posición en el dashboard. Los widgets guardados con la configuración
anterior conservan su par. Si ese par no está disponible, elegí A y B en el editor.
Arrastrá la esquina inferior derecha o enfocala y usá las flechas para cambiar
el tamaño. El gráfico se adapta al espacio y el dashboard conserva las dimensiones.
Desde **+ Referencia C** se puede elegir una especie. El widget guarda esa
referencia y dibuja A/B en el eje derecho y la brecha porcentual a la izquierda. **Sólo brecha** oculta la línea A/B
en el widget actual y conserva el rango seleccionado. Cada gráfico guarda en este
perfil de Chrome el rango (**Hoy**, **2D**, **3D**, **4D** o **5D**) y la selección de
**Sólo brecha**. Los recupera al volver al dashboard o recargarlo. Si falta
histórico para el rango guardado, muestra **Hoy** hasta que haya datos suficientes.

En el widget Ratios y en el Monitor, el botón **5m** abre el gráfico
intradiario de una fila A/B en un popup. En una fila con Referencia C, el botón de
gráfico marcado **C** abre dos vistas. **Comparación** muestra A/B y la
referencia en una escala numérica común. **Brecha %** muestra
`((A/B) / (precio C × factor C) − 1) × 100`. El eje porcentual usa el mínimo y
máximo de la brecha visible más un margen. La línea de igualdad se muestra si
el cero queda dentro del eje. El ícono de gráfico nativo abre el gráfico de
Matriz con la cotización original de C.

El widget y los gráficos abiertos desde una fila de Ratios consultan los últimos
once días calendario para cubrir fines de semana y feriados. Ambos muestran los
precios en vivo con su hora de mercado argentina.
El cálculo usa el último dato de cada pata dentro del mismo intervalo de
cinco minutos. La brecha requiere también C en ese intervalo. En ambos gráficos,
**5D**, **4D**, **3D** y **2D** muestran las últimas cinco, cuatro, tres o dos
ruedas con datos de al menos una pata, respectivamente. El rango incluye la
rueda de hoy cuando hay datos. Las fechas del rango aparecen al lado de los
botones y el gráfico omite el tiempo entre ruedas. Cuando falta una pata o la
referencia en un intervalo, la serie correspondiente queda sin trazo. Cada
botón se habilita cuando hay suficientes ruedas en el histórico cargado. Si hoy
está vacío y solo hay una rueda anterior, **2D** permite verla. El gráfico
abre en **Hoy**, incluso cuando está vacío. En los popups con referencia C,
el rango se conserva al alternar entre **Comparación** y **Brecha %**.
Los cierres históricos completados prevalecen
sobre los ticks capturados de ese mismo minuto. Los faltantes quedan como
huecos. **Reintentar histórico** vuelve a consultar las series del broker.

El recorrido con datos simulados usa `tools/ratios-fixture.mjs` y
`tools/validate-intraday.playwright.js` en el perfil Playwright compartido.

## Monitor y registro de operaciones

En **Configuración → Ratios** hay tres pasos: Monitor, Abrir operación de ratio
y Operaciones abiertas. Este tab usa cotizaciones nativas de Matriz y un registro
manual local. Abrir o cerrar un registro no manda órdenes al broker.
El lector de este tab admite también Matriz 4.24.5, con las mismas verificaciones
de cuenta, instrumentos y unidades de cotización.

### Alertas dinámicas del Monitor

**Detectar saltos intradiarios** activa la observación de todos los pares del
Monitor mientras está abierto y Matriz está conectado. La preferencia se guarda
por sitio y cuenta. Cada par calibra ambos sentidos por separado con las puntas
de la rueda, en una ventana móvil de 20 minutos. El indicador de calibración
cuenta los pares con suficientes observaciones. La detección espera puntas
recientes con cantidad visible en ambas patas y una referencia C vigente cuando
la fila la usa. Una señal de precio tiene un piso relativo de aproximadamente
0,30 % y debe superar la banda de ruido del par, venir acompañada por el punto
medio y seguir presente al menos tres segundos. Si pasan más de quince segundos
entre actualizaciones que confirman el salto, la confirmación empieza de nuevo.
Sin un punto medio comparable, el piso sube a aproximadamente 0,60 %. En un
mismo sentido, las señales de precio se espacian dos minutos. Una mejora de
aproximadamente 0,20 % con un tamaño excepcional puede avisar en el acto, aunque
el precio se recupere antes de la siguiente lectura de la grilla.

El icono de alerta de la fila guarda el último salto durante cinco minutos.
Al pasar el puntero muestra la hora, el movimiento y las puntas observadas. El
aviso emergente muestra esos datos y el botón **Ver intradiario** durante 90 segundos. Si hay más
de un par con aviso pendiente, al cerrar el actual aparece el siguiente. Tanto el aviso
como el icono abren el mismo gráfico del par. Con **Mostrar aviso emergente**
desactivado, el icono sigue disponible para abrirlo. El aviso se muestra dentro
de Matriz y comprueba el libro mediante la conexión de mercado abierta por
Matriz. El gráfico usa precios operados en intervalos de cinco minutos.

## Futuros como referencia C

En el Monitor y en el widget podés buscar **DLR/NOV26**, **DLR/DIC26** u otro
contrato futuro de A3 disponible en Matriz y elegirlo como **Referencia C**.
Cada vencimiento conserva su identidad exacta; no se sustituye por DLR/SPOT
ni por otro contrato cuando falta su cotización.

Se usa el último precio nativo del futuro, sin multiplicarlo por el tamaño del
contrato. Por ejemplo, `MEP AL30 vs DLR/DIC26` compara el dólar MEP con ese
futuro mediante `((A/B)/C − 1) × 100`. Si no tiene último precio, muestra la
cotización como no disponible; no completa datos con el cierre anterior.
En el Monitor los futuros se eligen como referencia. El gráfico nativo muestra
el contrato en el panel de Referencia C, entre las velas de A y el indicador
A/B. En la apertura, elegí **Long C**, **Sin pata C** o **Short C** arriba del
panel de Referencia C. **Sin pata C** conserva C para calcular la brecha.
La selección activa usa verde para **Long C**, rojo para **Short C** y gris
para **Sin pata C**. En A/B, el color indica el sentido de A.
El sentido de la pata C se elige de forma independiente de A y B. Al editar,
se muestra el sentido registrado y, si ya hay cierres, la selección queda fija.
Para DLR y un par en pesos y dólares, Ratios sugiere la cantidad de contratos
a partir del monto de la pata en dólares y el multiplicador del futuro. Usa
el factor monetario y el lote publicados por Matriz, redondea hacia abajo al
lote y muestra el remanente estimado. Podés corregir la cantidad para
registrar lo ejecutado. Los contratos se ingresan debajo del precio de C.
Para otros futuros o pares, ingresá la cantidad ejecutada. El formulario pide los DDMM y los datos que falten
en el catálogo. En el cierre podés marcar
**Ingresar cantidades por pata**
para registrar las cantidades ejecutadas y cerrar C por separado si corresponde.
Si A y B tenían saldo en la fecha elegida, se registran juntas para conservar
el ratio de cierre. Después de cerrar los contratos de C, los accesos de
25% y 50% siguen disponibles para A y B.

## Factor de conversión de Referencia C

El precio de Referencia C se multiplica por el factor de conversión del
instrumento en Matriz (`PriceConvertionFactor`, disponible como
`refData.factor` en el catálogo web). Por ejemplo, D29E7 y D15E7 tienen factor `0,01` en CI y
a 24 h, y DLR/SPOT tiene factor `1`. La brecha usa
`((A/B) / (precio C × factor C) − 1) × 100`. La columna Referencia C, la
diferencia absoluta, la variación diaria y los gráficos de brecha diarios e
intradiarios usan esa misma conversión. Si no hay factor disponible, la brecha queda sin valor.
Las filas anteriores recuperan el factor por ID de instrumento. Los registros de
operaciones incorporan el factor recuperado en el siguiente guardado del registro.

Los precios de apertura y cierre se ingresan tal como cotizan y se guardan en
esa unidad. El factor de conversión de C es independiente del factor monetario
que usa el registro para calcular el resultado de una pata operada.

**D29E7** y **D15E7**, en contado inmediato o 24 h, también se pueden
registrar como **tercera pata**. Al abrir la operación, elegí **Long C** o
**Short C**. Con un par en pesos y dólares, se sugieren los
nominales según el monto de la pata en dólares, a USD 1 de valor nominal
por unidad y redondeado al lote. Podés editar esa cantidad debajo del precio ejecutado.
El factor monetario, el lote y los DDMM se completan con los datos del catálogo
y los valores predeterminados de Ratios cuando están disponibles. La brecha
multiplica el precio ingresado por el factor de conversión de Matriz. El resultado
monetario de C usa el precio original, los nominales y el factor monetario.

## Dólar oficial y brecha contra MEP

El selector encuentra **DLR/SPOT** al buscar **Dólar oficial**, **Dólar USA** o
**DLR/SPOT**. Se toma el spot nativo que alimenta el último de la cabecera
**Dólar USA** de A3, sin usar un contrato de futuro ni el producto agrupador.
Es una referencia de sólo monitor y no admite registrar una operación long/short.
Si ese spot no está en el catálogo, no se ofrece una cotización alternativa.

Los widgets y registros nuevos incluyen por defecto las brechas **MEP/oficial**
y **CCL/oficial** con AL30, ambas en porcentaje. Los widgets guardados conservan
sus filas; en registros existentes del tab, **Agregar pares predeterminados**
agrega los faltantes sin duplicar ni reordenar. Si falta el spot oficial, se
omiten las dos brechas y se informa cuáles no pudieron cargarse.

Para agregar manualmente la brecha MEP/oficial, tanto en el Monitor como en el widget:

1. Elegí **AL30** como A y **AL30D** como B, con el plazo que quieras comparar.
2. En el tab, marcá **Agregar referencia C**; en el widget, **Comparar A/B con una referencia**.
3. En **Referencia C**, buscá **Dólar oficial** y seleccioná **DLR/SPOT**.
4. Agregá el par. El widget propone **Porcentaje (%)**; el Monitor muestra la
   brecha porcentual. También podés conservar el AL30/AL30D simple en otra fila.

La fila se identifica como **MEP AL30 vs DLR/SPOT** y muestra por separado los
últimos A, B y C. La brecha es `((A / B) / C − 1) × 100`. Por ejemplo, con datos
ficticios, MEP de 1.600 y oficial de 1.572,50 da **1,75%**; si ambos son 1.600,
da **0,00%**. En el widget, **Número** muestra `(A / B) / C`.

En las filas con Referencia C, el ratio agrega la diferencia absoluta
`|A / B − C convertido|` entre paréntesis, en la unidad del precio convertido y con dos
decimales. El porcentaje conserva su signo: por ejemplo **+6,50% (104,45)**
o **-6,50% (104,45)**; el número entre paréntesis nunca lleva signo. En el
widget se respeta el formato elegido: **Número** puede mostrar
**1,065 (104,45)**. El tab usa porcentaje para las comparaciones con C.
Las filas sin C conservan su presentación. Ocultar las columnas de precios
no oculta esta diferencia ni cambia su cálculo; si falta una cotización válida,
se retiran juntos el ratio y el importe.

La referencia es opcional y también puede ser otro instrumento del catálogo.
Sin último válido de C o con C menor o igual a cero se muestra **—**, sin volver
al ratio simple. La variación diaria compara la fórmula completa con las tres
referencias diarias nativas; una referencia ausente o fechas distintas oculta
sólo esa variación. Los datos se actualizan con las cotizaciones de Matriz y la
selección queda guardada al recargar.

Desde **Configuración → Ratios → Monitor**, pulsá **Abrir operación** en la fila
con C. La apertura conserva los instrumentos seleccionados y usa el factor de
conversión de la referencia.
Ingresá **Precio C al abrir** con la cotización de la fecha y hora de apertura.
Para una operación del momento, podés copiar **Usar último C**. Al copiar una
cotización en un minuto posterior, la apertura toma la hora nueva y pide
volver a elegir los precios de mercado copiados antes. Al elegir una fecha
de apertura o cierre, se cargan los precios manualmente. Escribí siempre
el precio original de C. La brecha de entrada usa los precios A y B registrados
y el precio de C convertido con el factor de Matriz. Si hay referencia C, el único objetivo opcional es
la **brecha para el desarme (%)**. En nuevas operaciones y al cambiar el objetivo
o el sentido, el lado Long del numerador usa **mayor o igual (≥)** y el lado
Short usa **menor o igual (≤)**. Para el futuro DLR, la brecha del Monitor y de
nuevas operaciones mantiene la pata en pesos como numerador, incluso si se
cargó como B. Los registros anteriores conservan su fórmula. El objetivo de
las operaciones sin C aplica la regla al ratio A/B.

En **Operaciones abiertas**, la grilla y el detalle comparan la brecha de
entrada con la indicativa calculada con los últimos precios y muestran el estado del objetivo de brecha. Si falta
una cotización válida, el objetivo figura **sin cotización**. Al quedar
cerrada, se muestra la brecha del último cierre con ambas patas A/B registradas
juntas, calculada con el C de ese cierre si está disponible. En operaciones
anteriores con C se conserva la condición de brecha hasta que se cambie
el objetivo o el sentido. Si sólo
tenían un objetivo A/B, podés editar la operación abierta para definir su
objetivo de brecha.

En el Monitor, **Invertir A/B** queda desactivado en las filas con C. Para
elegir otra comparación, editá el widget o quitá y agregá la fila del Monitor.
Cada operación guarda su referencia aunque después quites la fila.

Los guardados con una operación que incluye C usan el esquema 4. Si incluyen
una operación cuya brecha usa B/A, usan el esquema 5. Al guardar un préstamo
de valores, el registro pasa al esquema 6 para que las versiones que lo abran
puedan descontar ese interés del neto. La extensión lee los esquemas anteriores.
Después de actualizar la extensión, recargá las pestañas de Matriz.

### Copia del Monitor en Chrome

Abrí **Configuración de ChuchoTriz → General → Copias en Chrome → Copia de pares del Monitor en Chrome** y usá
**Guardar en Chrome** o **Recuperar de Chrome**. La copia incluye los
pares, sus referencias, el orden manual, los grupos y sus asignaciones.
Usá el mismo sitio y cuenta de Matriz para recuperar el Monitor.
Para guardar la primera copia de una cuenta, abrí su Monitor una vez.
Las instalaciones deben compartir el ID de extensión y la cuenta de Google.
[Requisitos de Chrome Sync](ticket.md#copia-de-preferencias-en-chrome)

### Copia de operaciones abiertas en Chrome

En **Configuración de ChuchoTriz → General → Copias en Chrome → Copia de
operaciones abiertas de Ratios en Chrome**, elegí **Guardar en Chrome** y
confirmá. Se guardan las operaciones abiertas de la cuenta y el sitio
activos, con sus cierres parciales y los datos necesarios para seguirlas.
La copia refleja el registro al momento de guardar.
Las copias comparten la cuota de Chrome Sync. Si el guardado supera el
espacio disponible, se conserva la copia anterior y el registro local.

En el otro equipo, abrí la misma cuenta y sitio de Matriz y elegí
**Recuperar de Chrome**. Se agregan las operaciones que falten y se conserva
la versión local de las que ya estén registradas, incluso si fueron cerradas
en ese equipo. El historial de operaciones completamente cerradas queda en
el equipo donde se registró.

## Pares del monitor

Si la cuenta todavía no tiene una lista de grupos guardada, el Monitor muestra
**Acciones**, **Bonos**, **Dólar** y **CEDEARs** vacíos. Podés borrar cualquiera
de estos grupos. El Monitor conserva la lista que dejes guardada, aunque quede vacía.

Usá **Nuevo grupo** para crear una lista de pares. Las pestañas **Todos**,
**Sin grupo** y las de cada grupo filtran el Monitor y muestran cuántos pares
hay en cada vista. Podés asignar un grupo al agregar o editar un par. Para
mover varios juntos, marcá las filas visibles y elegí **Mover a grupo**.
Elegí **Sin grupo** como destino para quitarles la asignación. Para borrar un
grupo, seleccionalo y elegí **Eliminar grupo**. Sus pares pasan a **Sin grupo**
y conservan su posición en **Todos** y su configuración. Los grupos y sus pares
se guardan con el Monitor de la cuenta y el sitio activos.

Los pares del mismo instrumento y plazo aparecen como **MEP AL30** para
AL30/AL30D, **CCL AL30** para AL30/AL30C y **CANJE AL30** para AL30D/AL30C.
Para contado inmediato se agrega **CI**, por ejemplo **CANJE AL30 CI**.

El monitor inicial incluye, en este orden: MEP AL30, CCL AL30,
CANJE AL30, GD30/AL30, BMA/GGAL, ALUA/TXAR, TGSU2/TGNO4 y
PESOS - 7D/PESOS - 1D, MEP AL30 vs DLR/SPOT y CCL AL30 vs DLR/SPOT. En registros existentes se agregan sólo los faltantes,
sin reordenar ni duplicar los pares personalizados ni modificar operaciones.
La inicialización se guarda una sola vez: si quitás un par, no reaparece al
recargar. **Agregar pares predeterminados** permite recuperar los faltantes.
Se resuelven coincidencias exactas y únicas de BYMA del catálogo de cada sitio;
los pares no disponibles o ambiguos se informan para reintentar explícitamente.

Las cauciones PESOS muestran sus últimos valores como **% TNA**. Su ratio
compara tasas `(TNA A / TNA B − 1) × 100`. Estos pares tienen **Sólo monitor**:
una TNA no es un precio de compra/venta y no se usa para registrar un long/short
ni para calcular P&L de instrumentos con precio. El resto del monitor mantiene
los formatos y el flujo de apertura habituales.

La tabla adapta sus columnas al contenido y agrupa los controles de alta y
restauración en una fila (se reacomodan en pantallas angostas). **Var. diaria**
es `(ratio actual / ratio de referencia diaria − 1) × 100`, calculada desde
`md.refp` y las fechas de referencia de Matriz. No es la diferencia entre los
porcentajes mostrados del ratio. Sin referencia válida, o con fechas distintas,
muestra **—** con el motivo al pasar el cursor y conserva el ratio actual.

**⇄ Invertir A/B** conserva la fila y recalcula el ratio y su variación diaria;
no cambia las operaciones registradas. Si el par inverso ya está en la tabla,
se informa para evitar duplicados. Precios y ratio usan el mismo resaltado de
opciones: verde al subir, rojo al bajar, con limpieza a los 500 ms. No se resalta
la carga inicial, un dato faltante ni el cambio de identidad al invertir. Con
movimiento reducido se usa una marca estática breve.

- Elegí **Agregar ratio** arriba de la grilla y seleccioná A y B en el diálogo.
  Si necesitás comparar con C, activá **Agregar referencia C**. Un ticker exacto
  y único se resuelve al salir del campo. El par sigue en el Monitor después de
  registrar una apertura.
- Elegí los instrumentos y precios de entrada desde el book, último o
  escribiéndolos, y luego ingresá la cantidad A. Con la misma moneda, B se dimensiona al lote más cercano para
  igualar montos brutos, usando factores nativos (bonos por 100 nominales: 0,01).
  Con monedas distintas, B copia exactamente los nominales de A, sin conversión
  ni dependencia de los precios; la cantidad debe respetar los lotes de ambas
  patas. Los precios elegidos no se mueven con el mercado.
- Cada pata presenta instrumento → precio → cantidad en una sola fila, con los
  tres inputs alineados y de la misma altura, seguido del book compacto
  de cinco niveles: Vol. C, Compra, Venta y Vol. V. Los datos son los mismos del
  book nativo: mejor punta desde `md.bid/bsz/ask/asz` y cuatro niveles siguientes
  desde `book.*Book1..4`. Los niveles incompletos muestran — y quedan
  deshabilitados. La compra del book se marca en verde y la venta en rojo.
  El último precio y la variación diaria están centrados en cada encabezado,
  con los tickers y sus botones hacia el espacio entre las patas.
  Tocar el último precio lo fija como entrada; el
  encabezado sigue mostrando el mercado aunque se elija otro precio. La
  variación usa `(último / referencia diaria − 1) × 100`; sin referencia muestra —.
  El precio manual sigue disponible.
- Cada ticker tiene un botón **Long · Compra** o **Short · Venta** junto al
  símbolo. Pulsar cualquiera de esos botones o **Invertir lados** cambia los
  lados de A y B y conserva el orden de los tickers. Entre las patas se ven
  el ratio de mercado y el de entrada, o las dos brechas si hay referencia C.
  En ancho reducido, ese bloque se muestra encima de las patas.
  Al invertir se carga y resalta la mejor Ask para la pata Long y la mejor Bid
  para la Short. **Actualizar puntas** vuelve a cargar las mejores puntas para
  el sentido actual. En una apertura con fecha histórica se conservan los
  precios ingresados.
  Esos precios actualizan la cantidad calculada y conservan los nominales
  ingresados.
  Los precios quedan fijos hasta otra selección. Si falta una punta, deja ese
  precio vacío y avisa; admite ingreso manual o reintento, sin sustituirlo por
  último ni niveles más profundos. Elegir la dirección no registra la apertura.
- En **Calcular desde**, elegí **A** o **B** e ingresá los nominales de esa
  pata. La otra se calcula con los precios de entrada y factores de ambos
  instrumentos. Si comparten moneda, iguala los montos al lote más cercano
  de la pata calculada. Si tienen monedas distintas, copia los nominales y
  ambas cantidades deben respetar su lote. **Fijar ambas** conserva los
  valores visibles y permite editar las dos cantidades por separado.
- En una apertura, tocar el precio o volumen de un nivel del book copia ambos
  a esa pata y prepara instrumento, precio y nominales en el Mini Order Form.
  El aviso indica si corresponde comprar o vender según el lado de la pata.
  Si copiás un nivel de la pata calculada, la apertura fija las dos
  cantidades. Volvé a elegir **A** o **B** para reanudar el cálculo.
  El envío sigue siendo una acción del usuario en el Mini Order Form.
- Cada pata usa la comisión de General al abrir y cerrar. Editar el porcentaje aplica una tarifa común. Las operaciones guardadas conservan sus tarifas. Los DDMM de cada pata son editables y aparecen antes
  de su Monto A/B, en la misma fila del resumen debajo de los books.
- En un ratio simple, el ratio y su objetivo se expresan como `(A/B − 1) × 100`
  si las monedas coinciden y como A/B si son distintas. El objetivo se guarda
  como cociente positivo, donde 0% equivale a 1. Se alcanza al alza para Long A
  o a la baja para Short A. Es independiente del P&L monetario.
- En una apertura nueva, el objetivo se precarga con la media de **1 mes** del
  histórico diario con bandas **Estáticas**. Usa los cierres coincidentes y
  excluye la rueda en curso. Podés editarlo, borrarlo u omitirlo durante la
  carga. El campo queda vacío si el histórico está incompleto o no permite
  calcular un ratio positivo con al menos dos cierres coincidentes.
- No se pide tipo de cambio para dimensionar cantidades. El P&L se muestra
  separado por moneda; no suma ARS, USD y USD C. Al editar un registro anterior
  con distinta cantidad B se conserva esa cantidad hasta cambiar A o los
  instrumentos, sin modificar cantidades históricas al corregir otro campo.
- Cada operación conserva entradas, cantidades, factores y tasas. Su neto incluye
  los gastos de apertura y el cierre estimado al último precio. Para una pata
  short de contado, **Estimar préstamo** permite guardar la fecha efectiva de
  inicio en Argentina, una TNA promedio y un precio base opcional en la moneda
  y unidad de cotización de la pata. Si el precio queda vacío se usa la entrada.
  Para una pata 24 h, indicá el día en que liquidó. El formulario usa el
  calendario de BYMA incluido para excluir fines de semana y jornadas sin
  liquidación al elegir una fecha nueva. Podés corregir la TNA o el precio
  conservando la fecha efectiva guardada. Fuera de la cobertura del calendario,
  comprobá los feriados al elegir la fecha.
  El interés simple se calcula sobre días corridos con divisor 365 y se muestra por separado. El
  realizado descuenta el interés hasta la fecha de cada cierre, y el pendiente
  descuenta el interés del saldo hasta la fecha actual. Cambiar la TNA o el
  precio recalcula el período completo. Los cargos del boleto quedan fuera de
  la estimación. **Registrar cierre** propone la fecha y hora actuales de
  Argentina, el saldo abierto completo de cada pata y los últimos precios
  disponibles. Revisá los datos antes de guardar. Para un cierre parcial,
  cambiá la cantidad de cualquiera de las patas. Las demás se calculan
  con la proporción que queda abierta, al lote más cercano. Debajo de cada campo
  se ve la cantidad abierta y la que quedaría después. Los precios de cierre no
  modifican esas cantidades. Completar todo el remanente de una pata toma
  exactamente el remanente de las otras.
  **Registrar cierre** guarda las cantidades y sus precios reales, conserva
  los cierres anteriores y congela el resultado realizado. También se mantienen
  los accesos **Cerrar 25%**, **Cerrar 50%** y **Cerrar todo**. Cantidades inválidas,
  mayores al remanente o que no alcanzan un lote impiden el cierre. Si la operación
  cambia mientras se completa el borrador, **Actualizar datos del cierre**
  vuelve a cargar los valores sugeridos para que se puedan revisar antes de guardar.
- Para registrar un cierre anterior, cargá la fecha, hora y precios efectivos.
  Si la operación tiene referencia, ingresá también **Precio C al cerrar**. Si C
  se cierra como pata, se usa su precio de cierre. Cada cierre guarda los precios
  para mostrar el A/B de cierre y, cuando corresponde, la brecha. La vista de
  una operación cerrada resume el último cierre que tiene precios de A y B.
- En el detalle, **Historial de cierres** agrupa las patas de cada cierre.
  **Editar cierre** permite corregir sus precios y cantidades y recalcula el
  ratio y la brecha. **Cancelar** descarta la edición. **Eliminar cierre** pide confirmación y devuelve al
  saldo abierto las cantidades de ese cierre. Ambos cambios recalculan el P&L.
  Para corregir un cierre de una operación cerrada, elegí **Todas**.
  Si varios registros antiguos comparten la misma marca de tiempo y no se
  pueden emparejar con certeza, cada pata se muestra por separado.
- Editar reemplaza el mismo registro y conserva cierres. Tras cierres parciales
  no se cambian instrumentos/sentido/unidades y las cantidades totales deben
  cubrir lo cerrado. Corregir la entrada o gastos recalcula el resultado histórico.
  Eliminar una operación abierta o parcial pide confirmación. Las eliminaciones
  admiten deshacer y también se pueden eliminar registros cerrados.
- En Operaciones abiertas, el par mantiene el orden A/B: cada instrumento usa
  un chip verde con «Long» o rojo con «Short», según el lado registrado. El
  estado Abierta/Parcial/Cerrada aparece en su propia columna, sin repetir el sentido A/B.

### Columnas y hora del último valor

En el Monitor, abrí el engranaje a la izquierda del encabezado **Par A/B** para
mostrar u ocultar campos opcionales. En Operaciones abiertas, usá **Columnas**.
**Restablecer columnas** recupera la configuración inicial de cada grilla.
Par y Acciones permanecen visibles; en Operaciones también permanece Estado,
separado de los chips Long/Short para mantenerlos centrados en la fila. Las preferencias se guardan por cuenta/sitio
y por grilla, independientemente del registro de operaciones. Al ocultar
una columna que elegiste para ordenar, la grilla muestra el orden manual. En el Monitor, mostrar
de nuevo esa columna recupera el orden elegido.

**Últ. valor** muestra `HH:mm:ss` de Argentina: la hora de mercado más reciente
de los precios que forman el ratio (A/B, incluyendo C si se usa una referencia).
Se puede ordenar por esa hora. No es la hora del refresco de pantalla; si falta
alguna hora o no puede calcularse el ratio, muestra **—**. El tooltip incluye
la fecha y hora completas para distinguir cotizaciones de días anteriores.
Cuando el reloj de la PC está atrasado, Ratios admite operaciones hasta dos
segundos por delante dentro del mismo día de Buenos Aires. Conserva la hora
publicada por Matriz tanto para **Últ. valor** como para el desvío.

### Orden y lectura de las grillas

Monitor y Operaciones abiertas tienen encabezados con fondo, filas alternadas,
resaltado al pasar el cursor y una marca para la operación seleccionada. Los
encabezados permanecen visibles al desplazarse dentro de una lista larga;
en pantallas angostas la grilla tiene desplazamiento horizontal propio.

- Clic en un encabezado: ascendente → descendente → orden manual. Se ordenan
  los valores numéricos publicados. Los valores ausentes siempre quedan al
  final. Ratio/brecha usa el valor mostrado y la columna de cantidad ordena por
  la cantidad abierta de A.
- Si no hay un orden guardado, el Monitor abre con **Desvío** en **|σ|**.
  Los pares más alejados de la media aparecen primero, en ambos sentidos.
  Se ordena por el valor absoluto antes de redondear. Los empates respetan
  el orden manual y los pares sin desvío aparecen al final. Pulsá **Desvío**
  para alternar entre este criterio y el orden manual. La escala y su
  encabezado se ocultan junto con **Ratio / brecha**.
  Desde el orden manual, **Var. diaria** recorre ascendente, descendente,
  valor absoluto y manual.
- Arrastrá el agarre ⠿ hasta otra fila para guardar su posición. También podés
  enfocarlo y usar ↑/↓ varias veces seguidas. Si partís de una vista ordenada,
  ese orden visible, con el movimiento aplicado, pasa a ser el nuevo orden manual.
- El Monitor guarda localmente el criterio elegido por cuenta y sitio, incluso
  **Orden manual**, y lo recupera al volver al tab, reabrir la página o
  recargarla. **Orden manual** recupera las posiciones guardadas. En
  Operaciones abiertas, con el filtro Abiertas, las cerradas conservan sus
  posiciones ocultas y la selección de columna dura la sesión.
- Para ordenar Realizado/Pendiente/Neto con varias monedas, elegí **P&L en**.
  Se compara sólo esa moneda, sin sumar ARS, USD o USD C; los registros sin
  importe en la moneda elegida quedan al final.
- Un movimiento guarda únicamente la posición: conserva instrumentos, cantidades,
  entradas, tasas, objetivos e historial. Si otra pestaña cambia el registro
  durante el arrastre, el movimiento desactualizado se rechaza.

Se guardan hasta 100 pares y 500 operaciones, separadas por cuenta y sitio en
`chrome.storage.local`. La revisión y un bloqueo entre pestañas previenen
sobrescrituras de ediciones viejas. Un cambio de cuenta limpia la vista antes de
cargar el registro correspondiente. Al desinstalar o borrar los datos del perfil
se pierde este registro; no es el historial del broker. El widget del dashboard
continúa usando su guardado nativo independiente.

### Procedencia de los DDMM

Se usa la [tabla común de derechos de mercado](pnl-derechos-mercado.md) para nuevas operaciones.

| CFI de Matriz (BYMA) | Tipo | DDMM inicial |
| --- | --- | --- |
| ESXXXX / EMXXXX | Acción / CEDEAR | 0,0605% (0,05% + IVA 21%) |
| DBXXXX / DBXXFR | Bono / ON | 0,01% |
| DYXTXR | Letra | 0,001% |
| OCASPS / OPASPS | Opción sobre acciones | 0,242% sobre prima con IVA |

No se infiere el tipo por el ticker. Para tipos o mercados sin regla verificada,
la tasa queda vacía y debe completarse. Un factor/lote ausente también exige una
entrada explícita. Son valores iniciales editables, no una consulta de aranceles
vigentes al broker, ni un vínculo en ejecución con ChuchoBot Premium.

Tests específicos: `src/ratios/trading*.test.ts` y
`scripts/ratio-operations-reader.test.mjs`. El validador
`tools/validate-ratio-operations.playwright.js` recorre el bundle real sobre el
fixture loopback de `tools/preview-free.mjs`, con catálogo/precios sintéticos;
se ejecuta con Playwright MCP compartido. Ver `docs/manual-regression.md`.

### Oportunidades en el Monitor

En Matriz de Cocos Pro, activá **Oportunidades**. El Monitor conserva los
grupos y los filtros de desvío. El orden inicial del buscador es por neto en
USD. Pulsá **%** para comparar rendimientos y **Solo cumplen** para exigir
ambos mínimos y un resultado positivo. Al desactivar el buscador recuperás
el orden habitual. El acceso se determina por el origen exacto de Matriz
de Cocos, como en Entre bases.

- **USD / pata** es el presupuesto por instrumento. Se inicia en 500.000
  para dos títulos de deuda y en 100.000 para los demás. Se guarda localmente
  por cuenta y par. En pesos, **ARS/USD** vacío toma el MEP AL30 del Monitor
  si hay factores de precio válidos y ambas patas operaron hoy con hasta
  30 segundos de diferencia. Podés ingresar un cambio manual para esta sesión.
- Para A/B en pesos o con ambas especies en dólar local (sufijo D),
  debajo de la media se compra A y se vende B. Por encima se invierten los lados. La entrada pondera hasta
  cinco niveles del libro por lado y respeta lotes y factores. Si falta
  profundidad, faltan datos o los últimos difieren en más de 30 segundos,
  se muestra el motivo. Las referencias C, monedas mixtas y cauciones
  conservan el seguimiento habitual sin estimación de resultado.
- **Media** y **Banda ±1σ** toman la muestra y período del indicador.
  El objetivo de banda requiere estar afuera de ±1σ y volver a la banda
  del mismo lado. El objetivo tiene que quedar por delante de la entrada.
- El resultado supone B y dólar constantes al cierre. Descuenta las comisiones
  de General y los derechos de ambas patas a la entrada y la salida. **Extra %**
  permite sumar préstamo, financiación y deslizamiento estimados como porcentaje
  total del monto efectivo de A. El buscador no verifica disponibilidad del
  préstamo ni garantiza ejecución. El desfase entre últimos no mide la antigüedad
  de las puntas.
- **Histórico** muestra el desglose. **Abrir operación** carga los lados,
  cantidades fijas, precios promedio y objetivo en el formulario editable.
  El extra del escenario no modifica los costos del registro. Revisá el
  borrador antes de guardar. No se envían órdenes al broker.

### Histórico diario de Ratios

El encabezado de la última columna tiene tres chips, **Todos**, **±1σ** y
**±2σ**. Los umbrales muestran los pares que quedan estrictamente fuera de la
banda superior o inferior del grupo seleccionado. **±1σ** incluye los pares
que también superan dos desvíos.

En **Bandas del indicador**, dentro de la ruedita del Monitor, elegí
**Estáticas** o **Móviles** y **1 mes** o **3 meses**. La configuración se
guarda por cuenta. Las estáticas usan meses calendario completos y mantienen
el mismo rango durante el mes en curso. Las móviles usan el período que
termina en el día anterior a hoy. El ajuste inicial es **Móviles · 1 mes**.
La media y el desvío usan los cierres coincidentes de ese rango. Si faltan
cotizaciones de hoy, hay menos de dos cierres coincidentes o el desvío es cero,
el par queda disponible en **Todos**.

La escala de **Desvío** comparte las bandas del filtro y del histórico.
La línea central marca la media. Las líneas verdes discontinuas marcan ±1σ
y las amarillas punteadas, ±2σ. El círculo indica el valor actual, incluso
dentro de ±1σ. Si el desvío supera ±3σ, el círculo se queda en el extremo
y el número conserva su magnitud con dos decimales. Al pasar el puntero
se ven el desvío con más precisión, la cantidad de cierres y la configuración.
Sin dispersión medible o sin precios válidos de hoy se muestra **—**.
Al abrir el histórico desde la fila, **Histórico** o la escala,
los tres accesos usan la misma muestra del indicador,
incluso si antes elegiste otro período en el gráfico. La fila puede mostrar
las bandas aunque el ratio esté dentro de ±1σ o falte la hora de una pata.
El punto **En curso** y la escala requieren cotizaciones de hoy en todas las patas.

En **Estáticas**, la línea llega hasta la última rueda disponible. **Muestra de
la señal** indica las fechas y la cantidad de cierres usados para las bandas.
Por ejemplo, el 29 de diciembre, con **3 meses**, la línea comienza el 29 de
septiembre y la muestra va del 1 de septiembre al 30 de noviembre. Las ruedas de
diciembre se ven en el gráfico y recién entran en la muestra en enero.
El desvío es poblacional (divisor N). El indicador compara el ratio actual con
la media y divide la diferencia por ese desvío, antes de redondear los valores
para mostrarlos. Si falla la consulta,
**Histórico parcial** muestra los cierres disponibles y permite reintentar.
Con el gráfico abierto, el rango automático acompaña el cambio de fecha en
Argentina. Si el cierre anterior llega con demora, el gráfico lo incorpora
cuando el Monitor actualiza la muestra al empezar la rueda. En **Móviles**,
las bandas de cada rueda usan los cierres del período de **1 mes** o **3 meses**
anterior a esa rueda. Si hay datos válidos de hoy, su punto muestra los niveles
que usó el indicador. **Fechas** muestra el intervalo graficado. Elegí otro
período o aplicá un intervalo para volver al histórico normal.
El Monitor reutiliza las series y las vuelve a consultar al retomar la vista cuando la
última lectura tiene al menos cinco minutos. Hace un reintento si la lectura
falla o llega vacía.

En **Ratios → Monitor**, hacé clic en la fila del par o pulsá **Histórico** con el teclado.
El gráfico aparece a la derecha de la tabla o debajo si el Monitor es angosto.
En el widget **Panel de ratios - ChuchoTriz**, pulsá **1D** en la fila para
abrir el mismo gráfico.
El histórico independiente del indicador (por ejemplo, en el widget o con
la columna oculta y sin filtro) abre en **3 meses**. También podés elegir
**1, 3, 6 o 12 meses** o abrir **Fechas** para aplicar un intervalo de hasta
12 meses. En este histórico y al cambiar manualmente el período o las bandas
del gráfico se aplican estas reglas.

- **Estáticas** usa la media y el desvío estándar de los cierres coincidentes
  del rango visible. **Móviles** usa los 20 cierres coincidentes anteriores a
  cada punto. Si hace falta, busca cierres hasta un año antes del inicio del rango.
- **±1σ** se dibuja en verde con línea discontinua y **±2σ** en amarillo
  con línea punteada, con los colores del simulador de Opciones. El eje
  derecho muestra la media y el valor de cada banda. En modo móvil, muestra los
  valores del último punto y al recorrer el gráfico se ven los de la rueda elegida.
  Los niveles, la media y el desvío del resumen se muestran con hasta dos
  decimales para magnitudes menores a 10, hasta uno desde 10 y sin decimales
  desde 100. El gráfico conserva los valores originales para trazar las bandas.
  Si un desvío positivo redondea a cero, el resumen muestra **<0,01**.
- Cada día usa los cierres de la misma rueda para los instrumentos del par,
  incluida C cuando corresponde. El cálculo respeta la fórmula, el factor de
  conversión de C y el formato de la fila. Si el rango incluye hoy y hay
  cotizaciones de la rueda para todas las patas, el gráfico agrega el ratio
  del Monitor como **En curso** y lo actualiza con las cotizaciones. Las
  estadísticas se calculan con los cierres.
  Al pasar el mouse por el gráfico se muestran la fecha, el ratio y la
  cotización publicada de cada pata. También se puede recorrer el gráfico
  con las flechas del teclado.
  El eje horizontal espacia por igual los cierres coincidentes. Los fines de
  semana, los feriados y las fechas sin cierres coincidentes quedan fuera de la
  línea. La disponibilidad de las series depende del broker.

Con **DLR/SPOT** como C, la brecha diaria usa
`((cierre A / cierre B) / referencia de la rueda − 1) × 100`, según el sentido
del par. La referencia es la serie mayorista **A 3500 · BCRA** empaquetada con
Free. Si falta el oficial para la última rueda con cierres válidos de A y B, puede usarse la
referencia fechada **DLR/SPOT · Matriz (provisorio)** de esa misma rueda.
El detalle de cada punto informa la fuente. Entre los cierres observados,
una fecha con A 3500 queda como hueco si faltan los dos precios. Los días
sin alguno de los precios positivos o sin una referencia válida tampoco
entran en las bandas. Hoy usa las
cotizaciones de Matriz y se muestra como **En curso**.

Al abrir el histórico con referencia A 3500, ChuchoTriz consulta al BCRA las
observaciones faltantes y las guarda localmente para el Monitor y el widget.
Si la consulta falla, el histórico conserva los datos disponibles y ofrece
**Reintentar A 3500**.

También podés desplegar **Actualizar A 3500**, abrir el JSON del BCRA del
período elegido y pegarlo en el gráfico. La importación se guarda localmente.
La serie empaquetada cubre del 2 de enero de 2024 al 2 de diciembre de 2026.
[Serie oficial del BCRA](https://www.bcra.gob.ar/tipo-cambio-referencia-comunicacion-a-3500-tcnpm/)

## Widget del dashboard

Dentro de un dashboard de Matriz, abrí **Nuevo widget → Panel de ratios - ChuchoTriz**.
El panel se mueve desde su título y se redimensiona desde la esquina inferior
derecha, también con las flechas del teclado sobre ese control.
El ancho inicial es de 560 px y se puede reducir hasta 360 px. La grilla de Matriz
impide solapar otros widgets al moverlos: el destino debe tener espacio libre.

El **engranaje del encabezado de Acciones**, a la derecha de la tabla, abre
**Mostrar columnas**. Podés activar o desactivar por separado **Último A**,
**Último B** y **Referencia C**. Inicialmente están todas activadas y cada widget
conserva su elección al recargar el dashboard. Referencia C aparece sólo si hay
algún par con esa referencia. Ocultar una columna no cambia la fórmula, las
cotizaciones utilizadas ni la variación diaria. El menú se cierra con Escape,
con otro clic en el engranaje o al pulsar fuera.

## Agregar y editar pares

Cada widget nuevo comienza, en este orden, con MEP AL30, CCL AL30,
CANJE AL30, GD30/AL30, BMA/GGAL, ALUA/TXAR, PESOS - 7D/PESOS - 1D, MEP AL30 vs DLR/SPOT y
CCL AL30 vs DLR/SPOT.
Se resuelven las especies BYMA exactas del catálogo y se aplica el formato por
moneda. Si alguna falta o tiene varias coincidencias, se omite ese par y se
informa en el widget, sin inventar instrumentos. Las filas se pueden editar o
eliminar; no se vuelven a insertar al recargar ni se cambian widgets existentes.

1. Pulsá **＋**: el foco queda en **A · Numerador**. **Tab** pasa directamente
   a **B · Denominador**, y **Shift+Tab** vuelve a A.
2. Ingresá el ticker completo: al salir del campo se elige automáticamente si
   hay una coincidencia exacta única. También podés elegir una opción del catálogo,
   verificando ticker, mercado y moneda. El plazo
   está implícito en el ticker: por ejemplo, AL30 o AL30 CI.
3. Elegí **B · Denominador** y pulsá **Agregar**.

El formato **Mostrar → Número / Porcentaje (%)** se configura por cada fila y
queda guardado con el par. Al agregar un par, se propone **Porcentaje** si ambos
instrumentos tienen la misma moneda conocida y **Número** si tienen monedas
distintas o falta esa información. Una elección manual y los formatos ya guardados
se respetan. El porcentaje representa `(A/B − 1) × 100`: un ratio
de 1,065 se muestra como 6,50 %. Es independiente de la columna de variación
diaria. En formato número, los valores de magnitud al menos 100 se muestran con
dos decimales; por ejemplo, 1.584,986387 se muestra como 1.584,99. Los ratios
más pequeños conservan hasta seis decimales.

El ticker admite espacios exteriores y mayúsculas/minúsculas. `AL30 CI` también
encuentra la especie nativa `AL30 (CI)`. Si varios instrumentos comparten el
ticker exacto, se solicita una selección explícita en vez de adivinar la especie.

Cada fila muestra par, último A, último B, ratio y variación diaria. El lápiz
edita el par, **⇄** invierte A/B y **×** elimina la fila. La **×** del título
retira sólo ese widget del dashboard. Se admiten varios paneles y hasta 50 pares
por panel; no se permiten pares idénticos repetidos en el mismo panel.

Se usa el catálogo disponible en Matriz: acciones, CEDEARs, bonos, especies en
dólares, futuros, opciones y otros instrumentos publicados. No se fabrican
instrumentos ausentes ni se incluyen portfolios sintéticos de la cuenta.

Los selectores distinguen especies del mismo símbolo por mercado, moneda y
liquidación. La moneda nativa `EXT` se identifica como **USD C**; se conserva
su identidad separada de USD. No se presupone ARS para monedas desconocidas.

## Cálculo y datos faltantes

```
Ratio = último A / último B
Variación diaria % = (ratio actual / (referencia A / referencia B) − 1) × 100
```

La referencia diaria es el precio de referencia `md.refp` publicado por Matriz.
No se reemplaza por el último, BID/ASK ni por un cierre de fecha desconocida.
Si ambas referencias informan fecha y no coinciden, se omite la variación.

Los precios se dividen **tal como cotizan**. No se convierten monedas, ajustan
ratios de CEDEARs ni normalizan unidades de cotización de bonos. Por ejemplo,
AL30/AL30D conserva la división entre los dos precios publicados.

Un precio faltante, un denominador cero o un instrumento ausente se informa
en la fila. Si falta sólo una referencia, el ratio sigue visible sin variación.
Las filas ocupan una sola línea. Al pasar el mouse se pueden consultar mercado,
moneda y fechas/horas de ambas últimas operaciones. Un indicador de reloj destaca
si alguna supera 15 minutos. Los motivos de datos faltantes se consultan al pasar
el mouse por el valor y se conservan para lectores de pantalla. No se confunde la
hora de lectura con la operación.
Al desconectarse Matriz se retiran los valores de mercado; al reconectar se
reinicia la verificación de secuencias y se solicitan suscripciones nuevamente.

## Guardado y compatibilidad

Pares, orden de filas, identidad del widget, posición y tamaño se guardan mediante
el guardado nativo del dashboard de Matriz. Los cambios de pares se confirman
con una lectura nueva del servidor. Ante un guardado no confirmado, se muestra
un aviso y debe comprobarse el estado al recargar antes de repetir el cambio.

El cierre/eliminación se hace por identidad exacta, sin usar la agrupación por
instrumento de los widgets nativos vacíos. El ajuste de tamaño conserva las
dimensiones de los otros widgets cuando Matriz redondea sus unidades de grilla.

Disponible en `https://*.xoms.com.ar/*`, `https://remarkets.matriz.com.ar/*`
y `https://matriz.maxcapital.matrizoms.com.ar/*`. La integración comprueba la estructura del
dashboard, el catálogo y las funciones necesarias, sin lista de versiones
admitidas. Un cambio del número de versión no desactiva Ratios. Si falta una
función o dato necesario, sólo se informa el problema concreto de esa operación.

Sin ChuchoTriz, Matriz conserva el registro del panel pero su contenido queda
vacío. Para retirarlo antes de desinstalar, cerrá el panel desde su título.

## Verificación

- Tests de cálculo: `src/ratios/model.test.ts`; selección al salir del campo y
  respuestas asíncronas: `src/ratios/InstrumentPicker.test.tsx`.
- Contrato del lector y guardado nativo: `node --test scripts/ratios-reader.test.mjs`.
- Prueba del bundle completo sin broker: `node tools/ratios-fixture.mjs`.
  Abrí la URL loopback informada en el navegador compartido y ejecutá
  `tools/validate-ratios-widget.playwright.js` con el MCP Playwright. Si el MCP
  restringe filenames al workspace original, copiá el validador a su carpeta
  ignorada `.playwright-mcp/` antes de llamarlo. No usa otro perfil.

El recorrido del bundle pasó 37 comprobaciones: pares iniciales y su persistencia,
formato predeterminado por moneda,
elección manual, foco inicial, Tab entre instrumentos,
resolución del ticker sin mover el foco, cálculo, varios pares y widgets,
precios actualizados/faltantes, referencias faltantes, monedas/plazos distintos,
duplicados, inversión, edición, borrado, desconexión/reconexión, tamaño, cambio de
dashboard y recarga, selección exacta al salir del campo y formato persistido por
fila. Evidencias locales en `test-results/ratios-widget/`.

Los contenedores descartables de pruebas deben retirarse al terminar. Matriz
reserva su posición aunque no dibuje su contenido: un contenedor de tipo
desconocido puede quedar invisible y bloquear un destino de arrastre. El
contenedor inicial de la prueba de integración fue retirado por identidad exacta;
se comprobó el mismo gesto antes bloqueado y su persistencia tras recargar.

En la sesión de ReMarkets del 16/11/2026, los instrumentos consultados no tenían
último precio publicado, por lo que se verificó el estado **Sin último precio**.
La aritmética y las actualizaciones se verificaron con datos controlados en el
fixture, sin modificar las cotizaciones de ReMarkets.

En Cocos 4.24.4 se verificaron selección automática de AL30, AL30D y AL30 CI,
AL30/AL30D con dos decimales (1.584,99) y AL30D/AL30C en porcentaje (6,16 %),
con variación diaria independiente (+0,01 %). El formato sobrevivió a la recarga;
se restauró después la presentación original en número, conservando los cinco
pares, su orden, posición y tamaño. Las cotizaciones no se alteraron.
