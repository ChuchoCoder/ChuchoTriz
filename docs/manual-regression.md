# Smoke y regresión de ChuchoTriz Free

## PPC en el gráfico de Matriz

Abrí el gráfico de un instrumento en Matriz y pulsá **P&L del día**. El control
se activa por gráfico y se cierra al volver a pulsarlo. La flecha circular
actualiza las ejecuciones. Solo se consideran las de la rueda de Buenos Aires
de la cuenta, instrumento y plazo seleccionados. El saldo arranca en cero.
Una venta de tenencia anterior puede por eso figurar como posición intradiaria
Short. La pantalla independiente **P/L de hoy** conserva su criterio FIFO.

Al ampliar, se promedian los precios por cantidad. Una reducción conserva el
PPC y realiza únicamente los nominales cerrados. Al invertir, el remanente
toma el precio de la nueva ejecución. El abierto usa (último − PPC) por
cantidad con signo y factor monetario. Ambos resultados son brutos. Sin
último válido del día, el cerrado sigue visible. Con saldo cero se retira
la línea y se conservan las flechas. Se agrupan por lado y vela, con hasta
100 marcas recientes, en intervalos de minutos o diario.

La barra y la línea muestran el mismo PPC. A partir de 10.000 se redondea
a la unidad. Para precios menores se usan hasta cinco cifras significativas,
sin ceros de relleno. Por ejemplo, 82.345,81234567 se muestra como 82.346
y 12,345678 como 12,346. Pasar el puntero por el PPC de la barra muestra
hasta ocho decimales. El precio de la línea y los cálculos de ambos resultados
usan el promedio sin redondear. Se oculta la etiqueta duplicada del eje,
cuya precisión depende de TradingView.

### Regresión

1. Ejecutá `npm run test:regression -- --group=ratio-chart` (en PowerShell,
   `npm.cmd run test:regression '--' '--group=ratio-chart'`). Con el paquete
   en claro y oscuro, verificá el inicio sin consulta, Long verde, Short rojo,
   factor de bono, anclaje y preservación de los estudios al desactivar.
   Comprobá en ambos sentidos que el texto del PPC coincida con la línea,
   que el detalle conserve los decimales y que la línea siga en el precio exacto.
2. En Matriz con cuenta activa, verificá el estado sin ejecuciones o compará
   las ya existentes con el reporte de la rueda. No ingreses órdenes para QA.
   Confirmá que las compras apuntan al mínimo y las ventas al máximo, que el
   PPC respeta la escala y que al cambiar de intervalo no quedan duplicados.
3. Verificá cierre parcial, inversión y cierre completo en la simulación.
   Ocultá y recuperá la pestaña. Al cambiar de cuenta, rueda o instrumento
   no deben quedar importes ni dibujos del contexto anterior.

El panel visible verifica el contexto y el último cada dos segundos. Vuelve
a leer el reporte al detectar cambios en la lista de eventos o reconexión
(separación mínima de cinco segundos entre estas lecturas automáticas), al
retomar y aproximadamente cada minuto como respaldo. La frecuencia de
aparición de operaciones depende de cuándo las informa Matriz.
Si detecta actividad o una desconexión, retira los importes y dibujos
hasta validar el nuevo reporte. Mientras espera la reconexión solo verifica
el contexto. También descarta la vista previa si la lectura de respaldo
tarda más de 1,5 segundos.

### Evidencia de la integración

- El paquete de prueba pasó 66 comprobaciones en claro y 66 en oscuro del
  grupo `ratio-chart`, incluidos foco, contraste, espacio, estado vacío y
  error de sesión. El grupo cubre también las funciones previas de Ratios.
  Los datos de este grupo son sintéticos.
- El domingo 20/12/2026 en Buenos Aires, el componente compilado y los
  lectores del build se cargaron temporalmente en una pestaña de Cocos del
  perfil Free. AL30 24 h devolvió el estado sin ejecuciones de la rueda.
  En otra pestaña se usaron velas nativas de cinco minutos del 18/12 y
  ejecuciones simuladas para Long y Short. Se verificaron los precios de las
  flechas, la línea del PPC y la conservación de cuatro dibujos y nueve
  estudios anteriores. No se instaló una actualización. Falta verificar una
  ejecución nueva y la evolución de la vela en una rueda activa.
- Rendimiento de la primera versión del PR en la ruta del gráfico con el fixture local, Chrome compartido
  y CPU 4×. Tres aperturas sin caché por versión, base `4580af5` y candidata.
  JavaScript decodificado de 425.469 a 439.700 bytes. Mediana de carga de
  230 ms (225–914) a 216 ms (185–602), sin diferencia concluyente.
  Con la barra cerrada hubo cero lecturas y 0 ms de JavaScript medido en
  ventanas de 1,2 s. Medianas del hilo principal de 3,2 y 2,9 ms.
  Con una posición simulada, tres marcas sucesivas actualizaron el importe
  con un reporte y dos dibujos. El cambio de cuenta retiró ambas marcas
  en 2 s en la prueba que esperó la actualización. El sondeo es aproximado,
  una espera fija de 2,4 s no alcanzó en otra corrida bajo carga.

## Validación de P/L de hoy

Para **P/L de hoy**, `node tools/qa/run.mjs --group=intraday-pnl` prueba el
paquete Free en claro y oscuro con el reporte de cuenta simulado. Comprueba la
carga automática al entrar, la reconstrucción de saldo con tenencia y ejecuciones, la reversión sin PPC anterior, el ajuste manual,
monedas separadas, cotización ausente, cambio de cuenta y foco del detalle.
Dentro de cada línea de negociación, el FIFO empareja primero las compras y
ventas de la rueda. Sólo los nominales sin contraparte se aplican al saldo
anterior o quedan como una apertura pendiente. Una línea completamente emparejada
se puede calcular aunque falte el saldo inicial. En el caso simulado, las ventas y la
recompra de 100 nominales a 24 h realizan $110 brutos aunque haya saldo en CI.
Si luego hay una venta adicional a 24 h, puede cerrar la tenencia inicial de CI
que quedó disponible tras emparejar las propias ejecuciones de CI.
El 21/12/2026, `intraday-pnl` pasó 17 comprobaciones en claro y 17 en oscuro
con el paquete Free y datos simulados en el perfil compartido. Para ese caso,
verificó $97,83 realizados con DDMM e IVA estimados y comisión ALyC en cero,
$0,00 pendientes y el cierre del excedente contra el saldo de CI.
Comprobar que las cauciones de pesos y dólares queden fuera de las operaciones,
los saldos y los totales de P/L en claro y oscuro.
Las tarjetas por moneda quedan visibles al alternar entre **Operaciones de hoy**
y **Saldos iniciales**. La tabla activa usa la altura disponible y conserva su
encabezado al desplazarse.
En **Operaciones de hoy**, usar Tab y Enter sobre el gráfico junto al ticker.
Verificar que abra el instrumento en otra pestaña de Matriz con intervalo de
5 minutos, sin desplegar la fila ni cambiar la selección. Si hay varios plazos
para el mismo ticker, comprobar los accesos de CI y 24 h por separado.
El gráfico abierto desde estos botones debe mostrar **P&L del día** activo
sin otro clic. Verificar la posición del plazo elegido. En claro y oscuro,
partir de un diseño con Ratio, comparación e indicadores ocultos. Deben
quedar velas de cinco minutos y solo volumen sobre el precio, sin panel
de Ratio. Comprobar que se vean la primera vela de la rueda anterior con
datos del instrumento y la última disponible, incluso al pasar de viernes
a lunes. Si el histórico es insuficiente, verificar las velas disponibles.
Cambiar el zoom y agregar un indicador. Actualizar las ejecuciones con ↻
y alternar entre pestañas. Confirmar que se conservan ambos cambios.
Reabrir el instrumento desde Matriz y comprobar el diseño original.
TradingView puede seguir mostrando el nombre del diseño cargado. La
extensión no lo guarda. Evitar pulsar Guardar durante la prueba.
Desactivar el P&L y alternar entre pestañas para confirmar que no reaparece.
Al recargar, copiar la URL o abrir desde Ratios o Matriz, el control debe
empezar desactivado.
Si tarda en estar disponible el gráfico, la cuenta o el servicio de
ejecuciones, la apertura automática espera hasta 30 segundos. Pasado
ese tiempo, usar ↻. Un rechazo de autorización detiene la lectura.
El grupo `intraday-pnl` recorre esa apertura con el worker del paquete,
mensajes y pestañas de Chrome simulados y una posición Short ficticia en CI.
El 21/12/2026 pasaron 18 comprobaciones en claro y 18 en oscuro en ese
grupo, incluidas la limpieza inicial y la conservación de cambios al usar ↻.
En `ratio-chart`, que verifica el arranque manual desde Ratios, pasaron
68 en claro y 68 en oscuro tras incorporar la comparación del PPC de la
barra, la etiqueta y el anclaje para Long y Short. Ambos grupos usan datos
simulados.

En una pestaña de prueba de Cocos en oscuro se cargaron el componente y
los lectores locales con la autorización de apertura simulada. Con velas y
ejecuciones reales se pasó de nueve estudios y dos paneles a uno con volumen.
Se vio desde las 10:30 del viernes 18/12 hasta la última vela del lunes 21/12,
con PPC y flechas. Se conservaron el zoom y una media móvil agregada después.
El adaptador de diseños no recibió solicitudes de guardado ni borrado.
Al abrir normalmente el mismo instrumento volvieron los nueve estudios.

Se compararon la base `0abe6ba` y la vista limpia en Chrome compartido con
CPU 4×, sin caché, tres aperturas alternadas por versión y gráfico simulado.
Desde la navegación hasta ver el P&L, las medianas fueron 1.925 ms
(1.582–1.966) y 1.762 ms (1.408–1.785). El JavaScript decodificado pasó de
447.113 a 450.465 bytes. Cada apertura tuvo una lectura de ejecuciones.
El candidato limpió y encuadró una vez. En los siguientes 2,35 s las medianas
de JavaScript fueron 6,2 y 4,7 ms y las de hilo principal 26,8 y 21,4 ms.
Los rangos se superponen. Esta medición no incluye el costo de descargar
histórico ni de dibujar las velas reales de TradingView.

Con el mismo escenario se comparó la vista limpia antes y después del
redondeo del PPC. Se repitió la medición con la pestaña en primer plano
tras agotar el tiempo de espera en el primer intento. En tres aperturas
por versión, las medianas fueron 1.837 ms (1.669–1.885) y 1.818 ms
(1.675–4.030). Se agregaron 356 bytes de JavaScript decodificado. En los
2,35 s siguientes las medianas de JavaScript fueron 5,8 y 8 ms y las de
hilo principal 16,6 y 15,4 ms. La dispersión impide atribuir un cambio de
latencia. Se mantuvo una lectura por apertura. La etiqueta se calcula con
la posición y se reutiliza cuando cambia el último precio.

En claro y oscuro, comprobar que el ícono de **P/L de hoy** muestre una barra
verde por encima de la línea de cero y una roja por debajo, tanto en el menú
como en la barra lateral, también al seleccionar el acceso.
En una ventana ancha, verificar que contexto, tarjetas y acciones compartan
la misma línea, con borde de 1 px, importes en negrita y las banderas de ARS y USD.
Comprobar que los códigos de moneda se lean con el color de texto de cada tema.
Cuando falte el último precio de alguna apertura, verificar que la tarjeta de su
moneda indique cuántas aperturas quedaron sin precio. Si hay otras pendientes
valuadas, mostrar **Pendiente (subtotal)** con su suma. El **P/L %** total queda
en **N/D** hasta contar con todos los precios.
Simular una cotización a 24 h que llega tarde con una cotización de CI ya
disponible para la misma especie. El pendiente debe actualizarse al recibir la
de 24 h, sin volver a leer ejecuciones ni posiciones.
En una fila ancha, verificar que moneda, porcentaje e importes compartan la
misma línea de base y que las banderas queden centradas junto a ellos.
Cada tarjeta debe ajustar su ancho a los importes que muestra y poder saltar
de línea en una ventana angosta.
Verificar que la fecha de lectura aparezca después de las tarjetas. En claro y
oscuro, **Actualizar** queda a la izquierda incluso cuando el encabezado
salta de línea, usa el mismo estilo e ícono cian que **Operaciones de opciones**
y vuelve a leer Matriz al activarlo con el teclado.
**Comisión ALyC % por lado** queda en el encabezado de operaciones y se puede dejar vacía.
La base bruta de entrada se usa para el cálculo. Verificar en ambos temas que la moneda
aparezca en su propia columna en operaciones y saldos, y que el texto del ticker no la incluya.
En **Operaciones de hoy**, una sola línea de BYMA muestra el ticker y su plazo, por ejemplo **BMA · 24 h**.
En el detalle de la apertura, contrastar **DDMM**, **IVA** y **Comisión ALyC** de BYMA y
confirmar que editar la comisión no cambia los derechos. En el fixture de pruebas, la opción
sobre GGAL aplica 0,20% más IVA sobre las dos primas negociadas y muestra +9,49%.
Para DLR, el fixture prueba la
referencia A 3500 automática, el ingreso manual y el P/L bruto si falta la observación.
Cada ticker agrupa las pestañas **Trades** y
**Ejecuciones** y mantiene el detalle por plazo y moneda. En ambos temas,
verificar que un clic sobre cualquier celda de su fila expanda o colapse el
detalle y que se pueda hacer lo mismo con el teclado desde el botón del ticker.
Verificar que quedan
visibles los tickers **Sólo cierres** y **Por conciliar**, con acceso a sus
ejecuciones. Si un ticker sólo contiene una corrección, su fila debe quedar
visible y la tarjeta debe identificar el subtotal de la moneda cuando haya otras
aperturas conciliadas. Con dos aperturas a precios y cantidades distintos, comprobar que
seleccionar una apertura sólo ajusta las tarjetas por moneda.
Verificar que un reporte de orden reemplazada con la misma orden, acumulado,
fecha, lado, cantidad y precio cuente una vez aunque cambie su identificador de
fila. En ambos temas, revisar el motivo concreto de una ejecución por conciliar
en **Ejecuciones** y **Saldos iniciales**, por ejemplo **Precio de ejecución inválido**.
El fixture también comprueba que una hora posterior a la lectura deje visible el
resto del reporte, que una copia con estado 5 sin identidad suficiente indique
qué dato falta y que una caución resuelta fuera del catálogo local no interfiera
si comparte un identificador de ejecución con otro instrumento.
Comprobar que los fondos de los tickers, las aperturas y las ejecuciones
alternen en claro y oscuro. Al desplegar el detalle de una apertura, la
secuencia de fondos de las aperturas debe mantenerse.
En las aperturas, verificar las etiquetas **Long** en verde y **Short** en rojo.
Al abrir el detalle de una apertura, verificar en ambos temas que el título del
instrumento use el color de texto de P/L sobre el fondo del panel.
En los dos temas, alternar las pestañas con las flechas, Inicio y Fin.
Verificar en una ventana de 760 × 560 que sólo se muestre la pestaña activa,
que el desplazamiento horizontal quede en su tabla y que al volver a operaciones
se conserve el detalle del ticker.
En Matriz, abrir **ChuchoTriz → P/L de hoy** y comprobar que aparecen ejecuciones
y P/L sin intervención si se reconcilian el detalle, los totales y las compras y ventas.
En **Saldos iniciales**, comparar **Inicial**, **Rueda** y **Total**
con el mismo instrumento y plazo de **Posición** en Matriz. Verificar que
Inicial + Rueda = Total y que las compras y ventas coincidan por separado.
Para una especie operada a 24 h, comprobar que se vea su tenencia en CI aunque
ese plazo no haya operado. En el fixture, una venta de 100 a 24 h contra 50
iniciales en 24 h y 40 en CI cierra 90 nominales previos y abre un short de 10.
En la tabla, verificar los números alineados a la derecha y el desplazamiento
horizontal dentro del panel al reducir el ancho.
Comprobar que las filas de saldos alternen los mismos colores que las de
**Operaciones de hoy** en ambos temas.
Si la ALyC aportó nominales para habilitar un short, elegir **Nominales
habilitados para short** en ese instrumento y plazo. Ajustar parte o todo el
Inicial, comprobar el saldo propio resultante y verificar el P/L pendiente de
una venta a 24 h sin recompra. Validar también el rechazo de una cantidad
superior al Inicial y recuperar el cálculo con **Usar Matriz**.
Corregir manualmente sólo una cantidad que conozcas y comprobar que **Usar Matriz**
restaura el saldo reconstruido. Revisar las filas que no se pudieron reconciliar.

El 17 de diciembre de 2026, el grupo `intraday-pnl` pasó las 13 comprobaciones
en tema claro y las 13 en tema oscuro con el paquete candidato y el fixture
local en el perfil compartido. En Matriz autenticada, la suscripción de mercado
devolvió último precio y hora para BOLT y NVDA a 24 h.

## Ratios

Para el **gráfico nativo de ratios**, ejecutar
`tools/validate-ratio-chart.playwright.js` sobre `/fixture` del servidor
`node tools/ratios-fixture.mjs`, con el MCP compartido. Los gráficos del fixture
comienzan con estudios y dibujos heredados: al abrir desde widget, Monitor u
Operaciones deben quedar sólo el Ratio con línea blanca y la comparación
solicitada. Para un par A/B, B se muestra en el eje izquierdo del panel de A.
Con Referencia C, C tiene escala numérica propia en el panel intermedio,
entre las velas de A y el Ratio A/B. El gráfico mantiene velas de cinco minutos.
En una comprobación nativa, usar una pestaña propia sin guardar el gráfico y
comprobar que al reabrir un gráfico normal se recupera el diseño original.

En **Operaciones abiertas**, `node tools/qa/run.mjs --group=ratio-chart`
comprueba que **5m** abra el gráfico A/B, que el texto y el icono entren
y tengan contraste suficiente, y que el foco vuelva al cerrar con Escape
con un contorno de al menos 3:1. Incluye una fila parcial con acceso a
Comparación y Brecha % y una fila cerrada sin **5m** en **Todas**.
El 18 de diciembre de 2026 pasaron 55 comprobaciones en claro y 55 en oscuro
con datos simulados.

Para **futuros como referencia C**, ejecutar además
`tools/validate-ratio-futures.playwright.js` sobre `/fixture` del servidor
`node tools/ratios-fixture.mjs`, con el MCP compartido. Verifica selección de
DLR/NOV26 en el widget y DLR/DIC26 en Monitor, cálculo sin multiplicador de
contrato, persistencia tras recarga, actualización y ausencia de precio,
apertura habilitada para A/B y gráfico de C en su panel numérico propio, con
las velas de cinco minutos arriba y A/B abajo. Usar sólo la página loopback con datos
sintéticos, nunca el broker.

Para el tab **Ratios**, ejecutá además
`tools/validate-ratio-operations.playwright.js` en la URL `/fixture?scenario=regression`
del preview con el MCP compartido. El script instala únicamente en esa página
loopback un catálogo sintético. Comprueba DDMM, puntas con cantidades, entrada
fija, dimensionamiento, edición con cierres, borrar/deshacer, recarga, cambio de
cuenta y bonos de distinta moneda. No debe ejecutarse sobre un broker.
En claro y oscuro, comprobar que los botones junto a cada ticker y el botón
**Invertir lados** cambien Long/Compra y Short/Venta en ambas patas, conservando
el orden A/B. Verificar que cada encabezado centre la cotización y que los dos
ratios y la inversión estén entre las patas en escritorio y arriba en ancho
reducido. Verificar foco, contraste y ajuste a 420, 1024 y 1440 px.
En **Calcular desde**, comprobar que A sea la base inicial y que se pueda
elegir B con el teclado. Con precios de 8.365 y 2.832,50, ingresar 10.000
en B y verificar 3.386 en A para un lote de una unidad. Revisar el redondeo
con un lote mayor, la copia de nominales con moneda distinta y el registro
de ambas cantidades. **Fijar ambas** debe habilitar los dos campos y
conservar las cantidades al actualizar puntas. Volver a A recupera el
cálculo de B. Revisar que los botones entren en los tres anchos anteriores.
Con el paquete Free compilado y el fixture local, `ratio-operations` pasó
73 comprobaciones en claro y 73 en oscuro. Se verificó el foco por teclado,
el contraste de la selección y del resultado, y el registro del cálculo
desde B con el factor monetario y el lote de A.
Comprobar que comisión, fecha de apertura y ratio objetivo entren en el
panel derecho a 1024 y 1440 px. En formularios con referencia C, comprobar
que C quede debajo de las patas y el panel de datos siga a la derecha.
A 420 px, comprobar el orden de lectura de los campos apilados. Verificar
que **Abrir operación** y **Volver al monitor** queden al pie del panel de
datos y que el foco avance a ambos botones desde el último campo.
La revisión del panel derecho pasó las 66 comprobaciones de Ratios en claro
y las 66 en oscuro con el paquete compilado y el fixture local. El cambio
de distribución se resuelve con CSS y reutiliza las lecturas de la apertura.
Después de mover los botones al panel, pasaron las 10 comprobaciones
focalizadas de apertura en cada tema, incluido el recorrido por teclado
desde DDMM B hasta Comisión y desde Ratio objetivo hasta ambos botones.

En **Registrar cierre**, la botonera muestra **Compra**, **Último** y
**Venta** en ese orden para cada pata. La prueba verificó el orden visual
a 420, 1024, 1440, 1920 y 2048 px con el paquete Free en el perfil
compartido. `ratio-operations` pasó 68 comprobaciones en claro y 68 en
oscuro. La botonera usa las cotizaciones que ya recibe el cierre.

Los valores iniciales de **Registrar cierre** pasaron 70 comprobaciones en
claro y 70 en oscuro. El fixture verificó la fecha y hora de Argentina, el
último de cada pata y de la referencia C, las cantidades remanentes y su
registro con la acción principal. También verificó la edición manual, la
fecha histórica y el nuevo remanente después de un cierre parcial.

El orden inicial por variación diaria absoluta y la recuperación del
criterio elegido pasaron 71 comprobaciones en claro y 71 en oscuro en
`ratio-operations`. Se comprobó la navegación entre tabs, la recarga, el
orden manual y los valores faltantes al final. `ratio-groups` pasó 30
comprobaciones por tema, incluido el reordenamiento de un grupo.
En `theme-controls` pasaron 151 verificaciones por tema. El caso TH-45
comprueba el contraste del aviso cuando falla el guardado y que el Monitor
recupere el orden que tenía antes de la edición.

El 18 de diciembre de 2026, `ratio-operations` pasó 67 comprobaciones en
claro y 67 en oscuro con el paquete Free compilado y el fixture local en
el perfil compartido. El objetivo automático multiplica el A/B de entrada
por 1,05 con A Long y por 0,95 con A Short. La prueba cubre precios
faltantes y demorados, inversión de lados, edición y borrado del objetivo,
pares en distinta moneda, reapertura desde el paso 2 y conservación del
objetivo guardado al editar. Las pruebas de cálculo verifican que el objetivo
se alcance con el precio exacto en los dos sentidos.

En el perfil compartido con CPU limitada a 4×, se alternaron tres corridas
de cada compilación (`fdc0703` y el candidato) en el fixture BMA/GGAL.
La mediana desde cambiar el precio hasta actualizar el ratio de entrada
fue de 8,6 ms (6,4–16,6 ms) a 9,4 ms (6,1–18,6 ms), con 15 cambios por
compilación. Con la apertura visible, ambas hicieron tres lecturas para
tres cambios de cotización. La mediana de JavaScript fue de 146,9 a
136,1 ms y la del hilo principal de 719,9 a 735,1 ms en ese tramo, con
rangos superpuestos. La revisión del código confirmó que el cálculo se
actualiza al cambiar los precios de entrada, el lado o los instrumentos
del borrador.

Probar los clics sobre el precio y el volumen, la precarga del instrumento
por ID nativo, el lote por pata, la cantidad B automática y el borrador al
invertir o volver al cálculo automático.
Verificar **Actualizar puntas**, los precios con fecha histórica y el bloqueo
al editar una operación que ya tiene cierres.

El 17 de diciembre de 2026, el candidato local sobre `077166c` pasó las 66
comprobaciones de Ratios en oscuro y las 66 en claro con el fixture en el
perfil compartido. En la repetición de claro se confirmó el alta del par de
prueba con Enter. A 420, 1024 y 1440 px se verificó el ajuste de los botones.
En Matriz, con ALUA/TXAR, se comprobó la inversión desde ambos tickers y
desde el control general, con actualización de las puntas de entrada.
El cambio reutiliza las cotizaciones que ya observa el formulario y se
limitó la revisión de rendimiento a las rutas de apertura e interacción.
En la revisión del encabezado A, los casos de apertura pasaron en claro y
oscuro a 420, 1024 y 1440 px. Se comprobó que el foco avanza desde el último
precio de A hacia su botón Long/Short. En Matriz se confirmó la misma
distribución y la inversión desde ese botón con ALUA/TXAR.

En la revisión con columna de ratios y precarga desde el book, la regresión
pasó 66 comprobaciones en oscuro y 66 en claro, incluidos los casos de
apertura a 420, 1024 y 1440 px. En Matriz, una
apertura de ALUA/TXAR cargó 50 nominales de ALUA a 933,50 desde un nivel Bid.
La pata y el Mini Order Form coincidieron con el instrumento ALUA de 24 h
y el borrador quedó sin envío.

La revisión del PR agregó comprobaciones en ambos temas para una selección
nativa demorada, un ID de distinto plazo, un rechazo de cantidad y la
edición manual del ticket. También probó el reflujo en un panel de 810 px
con el viewport a 1440 px.

En la primera compilación de la precarga, con CPU limitada a 4× en el
perfil compartido y cinco clics por compilación
sobre el mismo fixture, la mediana de clic a precio visible en la pata pasó
de 56,1 ms (52,8–83,2 ms) a 72,8 ms (51,0–105,6 ms). La precarga completa
del Mini Order Form tuvo una mediana de 214,5 ms (176,2–302,0 ms). La
verificación de contexto y la búsqueda del instrumento se ejecutan al
elegir un nivel. Las celdas de volumen se actualizan como texto, con las
mismas suscripciones de mercado.
También verifica orden por columna, incluido el valor absoluto de la variación
diaria del ratio, valores faltantes, arrastre desde una vista
ordenada, movimientos consecutivos por teclado, persistencia del orden manual,
P&L por moneda, operaciones ocultas, guardados demorados y revisiones concurrentes.
Los cierres por nominales cubren ingreso desde A/B, proporción del remanente,
lotes, rechazo de cantidades inválidas, historial tras recarga y borradores
obsoletos o de otra cuenta. También verifican P&L ARS/USD con factores y DDMM,
remanentes históricos desparejos, una pata ya cerrada, doble click y conflictos
de revisión o cambio de cuenta mientras el cierre espera el lock de guardado.
Incluye lotes mayores a 1: para un lote de 10, 100 y 110 deben ser válidos,
105 inválido, y una apertura con 110 debe poder guardarse y eliminarse.
La regresión cubre carga manual de C con fecha histórica, objetivos A/B y
brecha independientes, corrección de C al cerrar, la conversión de C con el factor de Matriz, cierres independientes de futuros
y el ratio de cierre de un par común. En ambos temas se comprueban el ajuste y
el foco por teclado de los campos nuevos en ancho reducido.
En Matriz instalada, comprobar selección, precios nativos y tasas por CFI, sin
alterar cotizaciones ni enviar órdenes. Registrar qué parte fue simulada y cuál
se observó en el broker.

## Mapa de la rueda

En Matriz, abrir **ChuchoTriz → Mapa de la rueda**. El tipo selecciona el panel nativo de BYMA, A3 o FCI y la moneda filtra sus especies. Al cerrar se vuelve al panel nativo elegido. Para probar el paquete local, ejecutar `npm run package:free` y `node tools/preview-free.mjs`, y abrir `/byma/lider?chuchotriz=mapa` en el puerto loopback indicado. Esta vista usa el paquete compilado y un catálogo simulado. La muestra de ON tiene 2.500 especies.

El área corresponde a `md.voe`. CI y 24 h se suman cuando la identidad base nativa, el ticker, el CFI, la plaza y la rueda coinciden. La celda muestra `sec.change` de 24 h cuando ese plazo tiene monto positivo y variación, con CI como segunda opción. El detalle muestra cada aporte y el origen del color. Una sola pata confirmada puede aportar un monto parcial. Si Matriz sólo cataloga una serie, se muestra individualmente. La rueda es la fecha actual de Buenos Aires. Se exige un último negocio fechado o un cierre/ajuste del mismo día aplicado por el tick nativo de mercado.

Abrir **Fuera del mapa** para examinar volumen cero, datos ausentes e identidades ambiguas. En cauciones la tasa no colorea el mapa. En A3 se requiere volumen efectivo de la especie. Los contratos operados y el volumen nominal no aportan área. Los índices de referencia de los paneles no son especies negociadas. En fondos se requiere un panel habilitado y monto comparable. Para deuda y títulos BYMA en USD se usan los vínculos nativos de la especie en pesos para separar MEP y cable. Una plaza sin confirmar queda fuera del total.

El grupo `npm run test:regression -- --group=heatmap` recorre la carga diferida, selección, monto por plazo, cambio de plaza, secuencias atrasadas al actualizar, ausencia de datos, densidad, ancho de 390 px y reposo tras cerrar. Corre en claro y oscuro. Las pruebas de `scripts/heatmap-reader.test.mjs` cubren también fecha, reconexión, alias, plazos contradictorios y contratos sin monto.

El fixture de CEDEAR comprueba el texto blanco sin contorno de los símbolos y sus
variaciones en las siete bandas y en el recuadro tramado **Sin dato**. El 18 de
diciembre de 2026 pasaron 50 de 50 comprobaciones en claro y 50 de 50 en oscuro,
con un contraste mínimo de 4,72:1 frente a los fondos de la paleta en ambos temas.
Para rendimiento alcanzó con revisar el código, ya que la paleta conserva las
lecturas, las condiciones de repintado y la cantidad de operaciones del lienzo.

El ETF local MERV figura en ETF por su identidad en el catálogo. El panel nativo puede no enviar sus cotizaciones al abrir directamente. El mosaico muestra el último dato recibido de la rueda si está disponible y lo identifica en el detalle. La hora de lectura corresponde al momento en que la extensión consultó Matriz.

La revisión del PR #162 y el resultado de las pruebas en la base 0.0.46 se registran en [el reporte del mapa de la rueda](qa/mapa-de-la-rueda-pr162-2026-12-06.md).

### Evidencia del desarrollo, 3 y 4 de diciembre de 2026

| Prueba en el perfil compartido, con fixture | Claro | Oscuro |
| --- | --- | --- |
| Mapa de la rueda, incluidos el cambio de especie y el plegado por segundo clic, la carga de bonos por tandas, el verde de 0 %, el ajuste de la escala a 390 px y la recuperación del feed | 37/37 | 37/37 |
| Arranque diferido y foco por teclado | 15/15 | 15/15 |
| Controles de tema y accesos de la barra | 25/25 | 25/25 |

- **Lectura real.** MCP Playwright del perfil compartido, Cocos Matriz 4.24.7. Se ejecutó transitoriamente la lógica del lector sobre los paneles nativos, con limpieza del canal al terminar. En Acciones · Líder ARS, 19 de 19 especies tenían monto en ambos plazos. En Bonos ARS, 90 de 433 tenían al menos un aporte y 69 tenían ambos. AL30 expuso IDs y secuencias distintos, con ARS 159.266.293.041,90 a 24 h y ARS 262.445.828.281,80 en CI. En A3, futuros financieros ARS, la primera lectura no tenía montos. Con el panel nativo poblado aparecieron 11 de 81 series con efectivo confirmado. Por ejemplo, GGAL/DIC26 trajo monto propio y DLR/DIC26 siguió sin él. Son observaciones de esa rueda. La interfaz integrada se ejercitó con el paquete compilado sobre el fixture.
- **Datos de cierre.** En el cliente examinado, `processMarketDataTicks` decodifica MD y estado desde el mismo tick y los aplica juntos para una especie. Se observaron cierres con fecha de rueda, sin último negocio intradiario informado. Un último negocio presente de otra fecha descarta el monto aunque exista un cierre de hoy. La fecha de referencia del precio no fecha el volumen.
- **Rendimiento.** Chrome compartido, CPU 4×, fixture y tres repeticiones con caché HTTP desactivada. Tiempo hasta el primer preset, desde navegación: base `e50c755` 1.424–4.571 ms (mediana 1.517), candidato 1.070–1.806 ms (mediana 1.473). En ninguno se solicitó el lector ni el módulo del mapa al arrancar. El rango no permite atribuir una mejora de arranque.
- **Panel grande.** Cambiar desde Líder hasta el primer lienzo con 2.500 ON demandó 1.038 ms de mediana (1.036–1.263 ms, tres repeticiones a 4×). En 11,2 s con el mapa abierto se observó una lectura y 53 ms de JavaScript del documento. Tras cerrar hubo cero lecturas y 31 ms de JavaScript del documento en otro intervalo de 11,2 s. La extensión lee el catálogo en tandas, usa un lienzo, omite el envío y el dibujo de filas iguales y no abre conexiones ni agrega suscripciones al panel de Matriz.

## Curva y tabla de capitalizables

En **Curva y tabla → Letras y capitalizables**, **Configurar instrumentos**
permite editar el conjunto inicial, el vencimiento y el rescate de cada
instrumento. Ingresá el rescate en ARS por VN 1, 100 o 1000. El cálculo lleva
precio y rescate a ARS por VN 100. La comparación arranca activada y promedia
los últimos 14 días corridos hasta la última rueda cerrada. Cambiá **Desde**,
elegí una rueda histórica o desmarcá **Comparar** para ver sólo la actual.
Al agotarse la cobertura del calendario, el promedio predeterminado toma
solamente las ruedas confirmadas que queden dentro de los 14 días anteriores.
Para consultar un período anterior cubierto, elegí **Desde**.
Cada TEM histórica usa el cierre de la especie a 24 h y la liquidación de su
rueda. Si el calendario incluido no confirma la liquidación de la rueda actual,
completá **Liquidación 24 h según Matriz**. La fecha se guarda para esa rueda,
se comparte con Bonos CER y Bonos USD y habilita el cálculo de la TEM con el
último precio operado de la rueda. [Calendario de BYMA](https://www.byma.com.ar/mercado/calendario-bursatil)

El 30/12/2026, el grupo `bonos-cer` pasó 69 comprobaciones en claro y 69 en
oscuro. Las tres curvas calcularon la liquidación del 30/12/2026 el 04/01/2027.
Durante el cierre de Año Nuevo, Letras
conserva la cotización de la última rueda. Al reabrir BYMA, el promedio de
Letras incluye el cierre del 30/12. Para la rueda del 04/01 se comprueba que
Letras exige una fecha posterior, calcula la TEM tras ingresarla y comparte
la fecha con ambas curvas de bonos.

Ejecutá `npm run test:regression -- --group=capitalizables` en el perfil Free
compartido. El recorrido verifica los ocho instrumentos iniciales, la
persistencia de cambios y exclusiones, y la carga desde un catálogo ficticio
a T+1. También cubre corrección del vencimiento, rescate por VN 1000, cambio de rueda, selección
por teclado, datos faltantes y ausencia de sondeo al salir. Se ejecuta en
ambos temas. También verifica la tipografía del panel, la densidad de los controles,
el tamaño de los rótulos del gráfico y el apilado en móvil. En escritorio,
el gráfico y la tabla crecen al disponer de más altura y la cobertura de ruedas
queda a la derecha de la TEM media, en la misma línea. En Matriz, registrá qué especies y barras T+1 ofrece el catálogo
del broker.

La distribución compacta de Letras, Bonos USD, Bonos CER y Futuros de dólar
muestra la tasa en el gráfico y la tabla. **Metodología y fuente** se abre
con Enter y se cierra con Escape, que deja la curva abierta y el foco en el botón.
Las acciones están en la barra de controles y pasan a otra
línea si falta ancho. **Reintentar CER** sigue disponible si falla la consulta.
Al volver de la configuración de Bonos USD, el foco vuelve al botón o pasa a la
barra de controles si la lectura falló. El aviso queda a la vista y la barra
conserva el foco al recuperarse.

En el paquete candidato Free 0.0.51, el fixture local pasó 144 comprobaciones
de `capitalizables` y 35 de `bonos-cer` en claro. En oscuro pasaron 144 y 35,
respectivamente. Se inspeccionaron las cuatro pestañas en ambos temas y se
verificó el ajuste de controles a 390 px y la metodología a 320, 510 y 650 px.
La metodología recalcula su posición mientras está abierta si cambia el contenido
anterior al gráfico, el tamaño de la ventana o la posición o desplazamiento del panel.
La consulta y el cálculo de datos conservan sus rutas de arranque, reposo e interacción.

En Bonos USD se comparó el posicionamiento anterior (`58d73e8`) con el
candidato. El fixture oscuro usó seis cotizaciones simuladas, una ventana de
1200 × 580 px y CPU limitada a 4×. Se alternaron tres recorridos de 48 cuadros
con desplazamientos hasta 64 px y la metodología abierta. La mediana de
`TaskDuration` pasó de 499,1 a 402,2 ms por recorrido, `LayoutDuration` de 113,4
a 32,3 ms y `ScriptDuration` de 25,7 a 52,3 ms. Los resultados corresponden a
ese recorrido simulado.

Frente a `69e2cae`, que reposicionaba también al actualizar cotizaciones,
el candidato pasó de cuatro lecturas de la posición del botón a cero durante
cuatro actualizaciones de precio. Ambos hicieron cuatro layouts. El tiempo de
layout del tramo fue 22,9 frente a 30,1 ms; se midió una sola secuencia por versión.
Al repetir el ensayo de desplazamiento con esta base, la mediana de tareas
pasó de 428,7 a 468,3 ms (rangos 373,9–499,4 y 456,7–480,0 ms) y ambos
hacían 47 layouts por recorrido. El solapamiento de los rangos deja
inconclusa la comparación del tiempo total de desplazamiento.

### Curva de futuros de dólar

En **Curva y tabla → Futuros de dólar**, la curva usa el último operado de cada
contrato durante la rueda si hay una referencia del mismo día. Al cerrar A3 o
si falta una de las dos cotizaciones, usa el último cierre con referencia de
su rueda. El ajuste de hoy entra como cierre cuando Matriz lo fecha y también
hay una referencia compatible. El modo **Automática** usa el A 3500 por rueda.
Si falta, admite el DLR/SPOT de la misma fecha y lo rotula como provisorio.
La TNA usa `(precio / referencia - 1) × 365 / días corridos al vencimiento`.
La comparación toma una rueda o promedia las TNA de las ruedas disponibles
en el período. Cada observación usa la referencia y los días de esa rueda.
La comparación muestra los contratos todavía vigentes en la rueda base.
La vista consulta hasta 90 días al abrirse. Con la pantalla visible, consulta
los últimos de la rueda cada 5 s y revisa el ajuste con reintentos acotados
después del cierre. El gráfico y la tabla indican la fuente y hora o fecha. Si falta
una referencia, **Cargar referencia** permite ingresar fecha y valor en
ARS/USD separados por tabulación o punto y coma. La carga se guarda en la
extensión y tiene prioridad para esa fecha. **Quitar referencia manual** recupera
la fuente seleccionada para esa rueda. La serie A 3500 incluida abarca
del 04/05/2026 al 02/12/2026. **Importar A 3500 del BCRA** admite el JSON
de la serie para ampliar su cobertura y sustituye la referencia provisoria
cuando llega el dato de esa fecha. La leyenda muestra las fuentes de las
dos curvas y el Δ lleva un asterisco cuando compara fuentes distintas.
El gráfico muestra debajo del ticker la TNA del punto etiquetado.
Si ninguna fecha tiene una referencia, se muestran los últimos cierres
sin calcular tasas. El grupo
`capitalizables` valida apertura, comparación, falta de datos y ancho de 390 px
en ambos temas. También comprueba que una respuesta inválida conserve el último
cierre válido, que **Actualizar cierres** recupere el histórico y que salir de
Futuros retire una lectura en curso.
El 31/12/2026 pasaron 147 comprobaciones en claro y 147 en oscuro en Chrome
compartido. Se simularon último de hoy, cierre de A3 y llegada del ajuste
fechado. Las consultas de cierres en ese tramo quedaron en 18.

La detección usa el calendario y los horarios argentinos publicados. A3 DLR
opera habitualmente de 10 a 15 h. BYMA renta fija a 24 h opera de 10:30 a 17 h.
El 24/12/2026 BYMA cerró a las 15 h y A3 no negoció DLR. Ambos cerraron el 31/12.
Validar los cambios de horario, feriados y ruedas especiales al actualizar la
cobertura de `curveSession.ts`.
[Horarios de A3](https://a3mercados.com.ar/info-de-mercado/datos-de-mercado) ·
[A3 24/12](https://a3mercados.com.ar/api/site-docs/circular-nro-1263-26-actividad-del-24-de-diciembre-de-2026) ·
[A3 31/12](https://a3mercados.com.ar/api/site-docs/circular-nro-1265-26-actividad-del-31-de-diciembre-de-2026) ·
[Horarios de BYMA](https://www.byma.com.ar/mercado/horarios) ·
[Calendario de BYMA](https://www.byma.com.ar/mercado/calendario-bursatil)

### Curva y detalle de bonos USD

El grupo `capitalizables` también abre **Curva y tabla → Bonos USD** en los
temas claro y oscuro. En escritorio, la tabla ocupa toda la columna derecha
y se desplaza dentro de su panel, con el detalle debajo del gráfico. A 390 px
se apilan el gráfico, el detalle y la tabla. La casilla **Gráfico** de cada
bono arranca marcada. Al desmarcarla, se retira el punto del gráfico y del
ajuste de su grupo, y se conserva la fila y el detalle seleccionado. La prueba
también comprueba la selección por teclado desde el gráfico, el cambio de
especie preservando el flujo USD, la conversión manual y una fila sin cotización. El fixture deja
los bonos sin sondeo hasta abrir su vista. En Matriz, comparar las especies
de los instrumentos de referencia, moneda, plazo, unidad y hora de último negocio.
Al abrir Bonos USD se muestra el indicador de búsqueda mientras se esperan
las primeras cotizaciones. Si Matriz devuelve una lectura vacía o incompleta
durante la rueda, la tabla, el detalle y el gráfico conservan el último precio,
la TIR y la duración disponibles por especie. Una operación nueva con precio,
hora y unidad válidos actualiza los valores. La columna **Var. diaria %**
compara el último operado con la referencia diaria de Matriz para la especie
de la moneda seleccionada y muestra `—` cuando falta un dato.
La variación positiva va en verde y la negativa en rojo. Cualquier encabezado
ordena la grilla de menor a mayor al activarlo. Volvé a activarlo para invertir
el orden. Los valores faltantes quedan al final y el bono seleccionado conserva
su detalle.
Los filtros de tipos, los botones de referencia y configuración, y las
acciones de edición y pagos muestran iconos junto a sus etiquetas. A 390 px,
los cuatro filtros conservan el icono y el rótulo abreviado junto a Cotización.
**HD Ley Arg.**, **HD Ley NY**, **Subsoberanos** y **ONs** se pueden
combinar junto a **Cotización**. Cada grupo con al menos dos duraciones
distintas tiene su propio ajuste logarítmico dentro del rango observado.
Los soberanos guardados con ley sin indicar aparecen cuando ambas leyes
están activas y quedan fuera de los ajustes hasta que se les asigne una ley.
El [catálogo y sus fuentes](qa/fuentes-catalogo-bonos-usd.md) documenta el
corte de los soberanos Hard Dollar, subsoberanos USD y ONs seleccionadas.
La vista valúa el precio de mercado con cupón devengado por VNO 100, al
vencimiento contractual, con TIR efectiva ACT/365 y duración Macaulay.
Si el calendario BYMA cargado no confirma la liquidación T+1, ingresá la
fecha informada por Matriz. El calendario incluye la liquidación del 30/12/2026
el 04/01/2027. Cuando falte cobertura, la curva solicita la fecha y conserva
las cotizaciones disponibles.
En **Bonos USD → Configurar instrumentos**, buscá por especie o emisor y elegí **Editar** en una fila o
**Agregar bono**. Cada acción abre su propia pantalla con los flujos
desplegados. Los nuevos instrumentos necesitan su nombre, tipo y al menos
una especie a 24 h. Cargá los pagos en USD por VNO 100 uno por uno o pegá
filas `fecha;interés;capital`, también con tabulaciones. Guardar y cancelar
devuelven al listado. **Eliminar** pide confirmación y ofrece deshacer.
Los bonos iniciales quitados se pueden reincorporar con sus últimos datos.

La cotización en pesos usa el MEP implícito de AL30/AL30D a 24 h por
defecto. **Referencia MEP** abre una pantalla aparte para seleccionar o
guardar otro par desde la curva o la configuración de instrumentos.
La curva en pesos muestra el precio implícito y las horas de los dos últimos
negocios, de la misma rueda. Si hace falta, se puede indicar un MEP manual
para esa rueda. La regresión comprueba los guardados y el par de referencia.
Ante una lectura incompleta se conserva el MEP ya validado para ese par y esa
rueda. Si Matriz cambia el identificador nativo o la unidad de una especie,
la vista espera una cotización válida con la nueva identificación y unidad.
Al cambiar de rueda, la TIR en pesos queda pendiente hasta contar con una
referencia válida para la rueda activa.
Cuando falta cobertura del calendario BYMA, la TIR requiere la fecha de
liquidación 24 h informada por Matriz, ingresada para esa rueda. Al corte de
un pago, contrastar fechas de registro y acreditación contra el aviso
vigente. La vista muestra los vencimientos contractuales. [Convenciones de
BYMA](https://www.iamc.com.ar/informesmes/), [calendario
bursátil](https://www.byma.com.ar/mercado/calendario-bursatil).

La regresión de continuidad pasó en Chrome compartido con cotizaciones
simuladas, con 123 comprobaciones en oscuro y 123 en claro. El caso de bonos
verificó la tabla y el gráfico tras una lectura sin catálogo, y el cambio de
TIR al recibir la siguiente operación válida.

### Curva de bonos CER

Abrí **Curva y tabla → Bonos CER** en Matriz. Verificá veinte especies ARS a
24 h agrupadas en BONCER cero cupón, BONCER con cupón, LECER y Canje CER.
Comprobá rueda y liquidación, fecha del CER y cobertura de TIR. Seleccioná TX28
en el gráfico y comprobá que el detalle muestre los intereses y las
amortizaciones pendientes en pesos al CER de liquidación.

Dejá activado solo **Canje CER**. La tabla queda con las cinco especies de
canje. Al volver a activar una familia, el ajuste se traza por separado para
cada grupo con suficientes puntos. Esto aplica a ambas curvas al comparar.

Con **Comparar** activado, seleccioná **Rueda histórica** y verificá el
cierre a 24 h, la fecha de liquidación y la fijación CER en el detalle.
En **Promedio**, cambiá **Desde** y verificá que el gráfico y la tabla se
actualicen juntos. Cada bono indica cuántas ruedas con TIR válida entraron
en su promedio. Las ruedas sin cierre operado o sin CER quedan fuera del
cálculo. Al desactivar **Comparar**, la curva actual sigue disponible.

Ejecutá `node tools/qa/run.mjs --group=bonos-cer` con el paquete compilado
para comprobar en claro y oscuro la carga del índice, el reintento ante un CER
faltante, la cobertura de la curva, el filtro por familia, la selección del amortizante y la comparación
con cobertura parcial. El caso también incorpora una especie después de abrir
la pantalla y comprueba que se carguen sus cierres sin actualizar a mano.
El procedimiento y
la [validación en Matriz](qa/fuentes-curva-cer.md#validación-de-la-vista-en-matriz)
usan el calendario bursátil para liquidar y el calendario bancario para fijar
el CER. Al cambiar de año, el comparador conserva las ruedas anteriores con
liquidación confirmada. Cuando falte cobertura para la rueda actual, ingresá las
fechas confirmadas para esa rueda. Cerca del corte de un pago, el punto queda
pendiente cuando el derecho al cobro sea incierto.

La liquidación manual se guarda localmente para la rueda y se comparte entre
Letras y capitalizables, Bonos CER y Bonos USD. La regresión verifica la fecha al
cambiar de curva, al salir de Curva y tabla, al recargar y al pasar a otra rueda.
También comprueba que corregir la liquidación invalida la fijación CER manual
anterior y que los dos valores se sincronizan en pestañas abiertas. La fijación
se guarda asociada a la revisión de la liquidación para aislar las correcciones
simultáneas. Fuera del calendario cargado, las curvas conservan la rueda del
viernes durante el fin de semana. La reapertura descarta las claves de fijaciones
que quedaron obsoletas. Bonos USD conserva el MEP del viernes ante lecturas
parciales durante el fin de semana. CER mantiene la fecha ingresada en memoria
y muestra el aviso de guardado si falla el almacenamiento local.
Se prueban dos ediciones seguidas de la fecha CER con una escritura demorada y,
por separado, con una notificación fuera de orden. Tras un fallo de guardado,
las fechas confirmadas en otra pestaña vuelven a actualizar el cálculo.
También se comprueba el orden de las ediciones al cerrar y reabrir Curva y tabla.

### Inflación implícita en Curva y tabla

**Última disponible** usa los últimos de ambas patas de la rueda durante la
negociación. Si falta una pata o cierra el mercado, usa ambos cierres de la
última rueda común. El detalle, los puntos y la tabla indican la fecha del
cierre o las dos horas de última operación. En Evolución, un cierre anterior
conserva su fecha y la selección de una rueda histórica muestra esa rueda.
El fixture alterna rueda abierta, una pata sin último de hoy y cierre reducido.
El 31/12/2026 pasaron 34 comprobaciones en claro y 34 en oscuro en Chrome
compartido. Se conservaron las consultas iniciales de cierres y fuentes macro
durante la transición de últimos a cierres.

`node tools/qa/run.mjs --group=inflacion-implicita` ejercita la vista en tema
claro y oscuro. El caso comprueba el aviso en otro bróker sin consultas de
inflación. Para la prueba positiva sustituye el origen en los recursos del
fixture local y usa cierres, CER, IPC y XLSX REM simulados. Comprueba las dos
métricas, la evolución, el corte de publicación, el detalle y el desmontaje.
También comprueba el aviso de permiso pendiente en Matriz, la pantalla de
autorización en 1100 × 450 y 390 × 560 px, el estado de espera de Chrome,
la autorización rechazada, el reintento y la vuelta a la pestaña de origen.
El 24/12/2026 pasaron 19 comprobaciones en tema claro y 19 en oscuro en
Chrome compartido. La respuesta del diálogo nativo se simula en este caso.

El 28/12/2026 pasaron 21 comprobaciones en claro y 21 en oscuro. El aviso de
Cocos Pro comparte el fondo, el borde lateral y el ícono del aviso de
permisos. Se comprobó el ajuste del texto a 390 px y la ausencia de consultas
de inflación en otro bróker. El cambio visual se revisó en el código porque
solo afecta el marcado y el estilo de los avisos al abrir la pestaña.

La revisión de etiquetas del 28/12/2026 pasó 24 comprobaciones en claro y
24 en oscuro. En vencimientos, se cotejó cada porcentaje visible con su
punto de implícita o REM, incluidos dos puntos casi coincidentes. Se verificó
que las etiquetas no choquen con otras etiquetas ni con los puntos y que
entren completas a 390 px. En evolución se etiquetan los dos valores del par
y la rueda seleccionados.

En el fixture de Chrome compartido, con CPU 4× y tres corridas por versión, la
mediana hasta el primer punto fue de 189 ms (176–272) en la base y 200 ms
(161–242) con el cambio. El paso a vencimientos tardó 93 ms (73–124) y
102 ms (80–161), respectivamente. En el candidato se esperó a que apareciera
el porcentaje del REM. Los rangos se superponen y ambas versiones consultaron
las fuentes una vez.

La leyenda interactiva pasó 30 comprobaciones en claro y 30 en oscuro.
El botón del REM comparte rombo y color con el gráfico. Con clic o teclado
se ocultan y vuelven a mostrar puntos, línea y porcentajes. Se mantiene la
elección entre las dos vistas y se conservan el eje y el detalle del par.
Las pruebas verificaron que el control usa los datos ya cargados en ambas
vistas.

En Matriz de Cocos, en el perfil compartido del 28/12/2026, el botón ocultó y
restauró 11 puntos y la línea del REM en evolución por rueda. Por vencimiento
ocultó y restauró los tres rombos con sus porcentajes. Se comprobó que la
implícita, el eje y el detalle del par se mantuvieron al alternar la leyenda.

En la extensión instalada, abrir la pestaña junto a **Bonos CER** desde
una sesión activa de Matriz de Cocos. Si falta el permiso, elegir **Abrir
autorización**, pulsar **Mostrar aviso de Chrome** y seleccionar **Permitir**
en el aviso del navegador. Usar **Volver a Matriz** y cotejar un cierre y
su REM con las fuentes publicadas. Confirmar el aviso desde otro bróker y que
no se consulta la vista con el panel cerrado. [Fuentes y medición del cambio](qa/fuentes-inflacion-implicita.md#integración-en-matriz)

### Ajustes locales de Curva y tabla

En **Letras y capitalizables** y **Bonos CER**, elegí fechas distintas para
**Promedio** y **Rueda histórica**. Seleccioná un instrumento en cada vista,
desactivá **Comparar** en una y ocultá una familia CER. En **Bonos USD**,
cambiá **Cotización**, ocultá un tipo y un bono individual, y ordená la tabla.
Salí de **Curva y tabla** y volvé a entrar. Después, recargá y abrí la
herramienta otra vez. Debe abrirse la última pestaña visitada y cada vista debe
recuperar sus propios ajustes. Al reactivar **Comparar**, verificá las fechas
de ambos modos. Si borrás una fecha, la vista vuelve a calcular la fecha
predeterminada a partir de la rueda vigente.

Con dos pestañas de Matriz abiertas en Bonos CER, cambiá la visibilidad de una
familia en cada una. Al volver a entrar, deben conservarse ambas elecciones.

En Chrome compartido con datos simulados, `capitalizables` pasó 122
comprobaciones en claro y 122 en oscuro. `bonos-cer` pasó 26 en claro y 26
en oscuro. Ambos grupos cubren navegación y recarga con preferencias guardadas.
El caso CER también cubre los cambios en dos pestañas y simula fallos de
lectura y guardado local.

## Ejecutar antes de un PR

Desde el checkout del cambio, con dependencias instaladas (`npm ci --ignore-scripts --no-audit`):

```powershell
npm run test:pr
```

Ejecuta seguridad, todos los tests de Node/Vitest, empaquetado, auditoría y la
regresión de navegador. Un fallo devuelve código de salida distinto de cero.
No necesita sesión de broker ni mercado abierto. Para ejecutar solo la interfaz:

```powershell
npm run test:smoke
npm run test:regression
```

Ambos compilan primero el paquete de producción. Smoke ejecuta los recorridos
básicos; regression agrega las 34 comprobaciones anteriores de estrategias y
los casos ampliados de contabilidad, cuentas/vencimientos, rolado, límites y
las suites del widget, las operaciones, el gráfico nativo y el intradiario de Ratios.
Los tests usan el bundle recién generado y los lectores reales sobre APIs externas
ficticias. **No prueban por sí solos que Chrome haya instalado ese bundle ni que
la versión actual de Matriz mantenga el contrato simulado.**

Para ejecutar con el perfil compartido se requiere Windows, PowerShell 7 (`pwsh`
en PATH), Node compatible con `package.json` y el perfil ChuchoTriz abierto. El ejecutor usa el
servidor MCP del launcher `Start-Browser.ps1 -Mcp`; verifica el perfil mediante
ese launcher, sin crear otro navegador. Si está cerrado o no se puede conectar,
falla y registra el motivo. Abrilo explícitamente con el launcher compartido.
La ubicación habitual es `%LOCALAPPDATA%/AgentBrowsers/ChuchoTriz/Start-Browser.ps1`;
se puede indicar otra con `CHUCHOTRIZ_BROWSER_LAUNCHER`.

El recorrido usa pestañas propias y servidores en puertos loopback asignados
por el sistema. Las pestañas de prueba bloquean solicitudes externas y los
casos que abren un gráfico validan su destino local. El almacenamiento y el
portapapeles son ficticios. En `ticket-position`, la fecha del reporte se simula
en los datos del fixture y el reloj del navegador compartido sigue en tiempo
real. El caso TP-13 se ejecuta cuando el día en Buenos Aires permite un cálculo
de más de cinco minutos de antigüedad. Al terminar, el ejecutor cierra sus
pestañas y servidores y conserva el navegador, las pestañas y las preferencias
de Matriz.
Durante la ejecución, dejá las pestañas de prueba bajo el control del ejecutor. Un lock impide dos
ejecuciones CLI simultáneas. Si se interrumpe abruptamente y queda un lock,
comprobar que el PID del archivo temporal `chuchotriz-free-qa.lock` ya no existe
antes de eliminarlo; no cerrar ni terminar procesos del navegador para limpiarlo.

Cada ejecución guarda `report.json` y `report.md` en una carpeta nueva bajo
`test-results/qa-<fecha-UTC>/`, con commit, indicador de cambios locales, versión,
SHA-256 del ZIP, suites completadas y pendientes y resultados por tema. Guarda
un checkpoint JSON después de cada suite confirmada. Una aserción que falla
queda como `FAIL`. Un corte del MCP sin resultado confirmado deja la suite
`BLOCKED` y pendiente, junto con las suites que todavía no se iniciaron. Ante
un fallo del recorrido intenta guardar una captura del fixture por tema y grupo.
El mismo directorio conserva los bytes del paquete verificado en `package.zip`.
Los artefactos se ignoran en Git. Adjuntar al PR el resumen revisado o copiarlo a
`docs/qa/` siguiendo la allowlist. No marcar aprobado un reporte parcial.

Para retomar después de recuperar la conexión, usá el reporte de la ejecución
interrumpida junto con su `package.zip`. El comando verifica el SHA-256 del ZIP
guardado y el plan de pruebas. Si quedaron abiertas pestañas de la suite
interrumpida, verifica sus identidades y las cierra antes de ejecutar las suites
pendientes en una carpeta nueva. Los fixtures sirven los archivos extraídos y
verificados del ZIP guardado.

```powershell
npm.cmd run test:regression -- --resume="test-results/qa-<fecha-UTC>/report.json"
```

Si la ejecución era de smoke, usá `npm.cmd run test:smoke` con el mismo argumento.
Si usaste `--group`, repetí ese argumento. Las aserciones `FAIL` y las suites
aprobadas conservan su resultado. Para volver a ejecutar aserciones que fallaron,
iniciá una ejecución nueva del grupo correspondiente. El resultado queda
confirmado cuando finaliza la suite y se cierra su pestaña de prueba. Si una
aserción y el cierre de la pestaña fallan, el reporte conserva el `FAIL` y
registra el error de limpieza. El reporte también puede recibir la confirmación
por loopback si el MCP pierde su respuesta.

Para depurar un grupo sin repetir todo:

```powershell
npm.cmd run test:regression -- --group=scope
```

Ese reporte ejecuta el grupo en ambos temas y se marca **PARTIAL**, aun si el grupo aprueba.

### GitHub Actions

El workflow **Extension validation** ejecuta el smoke de Playwright en claro y oscuro
en cada PR, en la cola de merge y en `main`. Corre ambos temas en paralelo con Chromium
headless, un contexto nuevo por suite y los mismos fixtures del paquete Free, con datos
simulados en loopback. Los jobs **Playwright (light)** y **Playwright (dark)** guardan su
reporte y las capturas de errores durante siete días en un artefacto por tema e intento,
por ejemplo `playwright-light-attempt-1`.

Para ejecutar todas las suites, abrí **Actions → Extension validation → Run workflow**,
elegí la rama y activá **Run the full Playwright regression**. La regresión completa
usa su propio grupo de concurrencia. También podés ejecutarla localmente con
`npm run test:regression` en el perfil compartido.

## Temas claro y oscuro

El 31/12/2026, con el paquete local y datos simulados en Chrome compartido,
pasaron 52 comprobaciones de `ratio-deviation` y 81 de `ratio-history` en
claro, y las mismas en oscuro. En el Monitor, dejá abierto el Histórico
durante el cambio de fecha en Argentina. El gráfico conserva el panel y
las bandas elegidas, incorpora el cierre anterior y agrega **En curso**
cuando las patas tienen precios de la rueda nueva. Las pruebas de React
cubren las bandas móviles, un rango manual con fechas fijas y un cierre
anterior demorado, con la caché vigente, después de la primera relectura y
al volver a la pestaña con la rueda ya iniciada. Si una señal del Monitor
pierde su desvío, el gráfico conserva los cierres y oculta las bandas.
Al abrir sin señal, conserva el rango inicial de tres meses.

En el dashboard, agregá la **Calculadora de ratios** y elegí A y B en sus
campos, con clic o Enter. Escribí una cantidad en A y después editá la de B.
Comprobá que se inviertan **Ingresada** y **Calculada** y que se usen los
precios de los botones activos. Cambiá Bid, Last y Ask, verificá que se muestren
los seis precios y que una punta ausente muestre un guion. Probá Escape,
una selección duplicada y la recuperación del par y los ajustes al recargar.
`ratio-quantity` automatiza el recorrido en los dos temas y comprueba que
los controles quepan en 360 × 180 px.

El 30/12/2026, `ratio-quantity` pasó 76 comprobaciones en claro y 76 en oscuro
con datos simulados en el perfil de Chrome compartido. Incluye el intercambio de
A y B en un solo guardado, la selección del campo calculado al cambiar una
cotización, el cambio de sentido al reingresar el mismo valor y el
desplazamiento del autocompletado con flechas. Verifica los anuncios accesibles
del resultado, de las búsquedas sin coincidencias y de los errores del catálogo,
incluso cuando el error llega sin un mensaje.
También cubre el aviso ante una escritura fallida de la cantidad aunque el
guardado de la fuente de precio tenga éxito.

El 30/12/2026 la escala del Monitor de Ratios pasó en oscuro y en claro
44 comprobaciones por tema de `ratio-deviation`, 81 de `ratio-history`,
72 de `ratio-operations` y 157 de `theme-controls` con el paquete local y
datos simulados del perfil compartido. Se compararon colores y trazos con
el histórico, orden inicial por |σ|, cambio por teclado al orden manual,
filtros, foco al volver a la media y recuperación ante errores de guardado.
Se comprobó la grilla con Referencia C a 1440 px y la alineación de las
acciones a 420, 1024 y 1440 px.

El 30/12/2026, `layout` verificó en claro y en oscuro que las cuatro pestañas
del Simulador conservan su ancho y su alto compacto de 27 px al cambiar de
vista. Pasó a 1024 × 1000 y 1920 × 670 px con el paquete local en el perfil
compartido y datos simulados. Antes del ajuste, pasar de **Entre bases** a
**Análisis** cambiaba el ancho y elevaba los botones a 34 px en ambos temas.

El 29/12/2026 se ejecutaron los validadores del Monitor en el perfil compartido
por Playwright MCP, con el paquete local y series simuladas. En claro pasaron
40 comprobaciones de `ratio-deviation` y 81 de `ratio-history`. En oscuro pasaron
40 y 81 respectivamente. Se compararon los niveles, las fechas de la muestra,
la media y σ al abrir desde la fila y la señal, incluso después de cambiar el
período. También se verificó **Histórico** por teclado y el histórico independiente
con la columna de ratio oculta. En ambos temas, `RatioOperations.test.tsx` cubre
una fila abierta antes de recibir los horarios de mercado, la reconexión con
una fecha en edición y la llegada de una cotización dentro de la banda sin
cambios de los niveles. Una muestra pendiente respeta el rango manual.

En Armado, `layout` verifica que el aviso de contratos incompletos siga visible,
que los cuatro desvíos se puedan leer al desplazar la grilla y que la fuente,
la VI y los días estén disponibles en **Config.** con teclado y mouse. En
**Posición actual**, **σ** junto a Strike abre la referencia de esa grilla.
Se ejecuta en claro y oscuro a 1024 × 1000 y 1920 × 670 px.

`ratio-deviation` compara en ambos temas todos los puntos abiertos desde la
fila y desde el indicador de **3 meses · Estáticas** el 28/12/2026. La base
saltaba del cierre de noviembre a la cotización en curso. El gráfico corregido
incluye los cierres de diciembre y muestra las fechas de la muestra de la banda.
El indicador y la fila reutilizan las series del Monitor, sin lecturas nativas
adicionales cuando cubren todo el rango. La prueba verifica el trazado parcial
ante errores, respuestas vacías o ruedas sin cierres coincidentes. También
cubre el reintento, la fecha de corte al cambiar el mes, la continuidad de la
serie al cambiar las bandas y el cálculo móvil para un rango de sólo hoy.

El 28 de diciembre de 2026, `ratio-history` pasó 80 comprobaciones y
`ratio-deviation` pasó 24 en cada tema con el paquete compilado y datos
simulados. Los cuatro indicadores **↑1σ**, **↓1σ**, **↑2σ** y **↓2σ** abren el
histórico con el tipo de banda y período de la señal. Las bandas móviles se
desplazan en cada rueda y el punto de hoy conserva los niveles del Monitor.
Volver a elegir el tipo y período activos conserva el trazado. La importación
manual de A 3500 actualiza el cierre histórico sin salir de la señal móvil.
La prueba en la base `e2db3af` reprodujo la selección incorrecta de **Estáticas**.
`ratio-a3500` pasó 18 comprobaciones por tema. Incluye la recuperación de un
cierre de DLR/SPOT al recibir el A 3500 faltante, la exclusión de la referencia
provisoria anterior al rango, la conservación de los cinco niveles de hoy,
un hueco descubierto al importar y cierres corregidos dentro y antes del rango
o retirados al volver a abrir la señal.

`quotes` comprueba que Armado oculta una punta de profundidad que cambió en
una primera reconexión y quedó retenida en la segunda. Una secuencia nueva
recupera la punta. Pasó en claro y oscuro con el paquete compilado.

El grupo `option-bases` del paquete Free verifica, en cada tema, el Radar de
calls y puts, el tamaño del libro, los cierres con huecos, las proporciones sin
relecturas y la navegación de la curva al par. Mantiene el cierre del vertical
cuando falta el del subyacente y excluye pares con lotes distintos de los
selectores históricos. También verifica el aviso
Cocos Pro y que la vista queda sin cargar fuera del origen habilitado.
La fila **Hoy · en curso** comprueba los horarios argentinos separados, el
punto intradiario y el hueco cuando una pata solo tiene una operación anterior.
La curva verifica **Hoy · últimas operaciones** con una hora por strike.
El Radar centra diez strikes en ATM. La prueba recorre las flechas y una
selección manual, y verifica anchos iguales a 1440 × 670 y 2498 × 825.
A 1024 × 560 conserva las dos líneas de precios y, al desplazar
la grilla hasta la última columna, la base de compra sigue visible en cada fila.
Diez strikes generan 90 cruces dirigidos y diez celdas de BID / ASK en
la diagonal. Verificá que al pasar el puntero sobre un Bull quede marcado
el Bear correspondiente, que cada precio use las puntas de su lado y que
el detalle coincida al seleccionar la celda de abajo. El filtro por base
incluye los dos sentidos. Histórico conserva el sentido elegido y un único
par de bases ordenadas de menor a mayor.
En la cadena de prueba de trece Calls, Histórico permite elegir
los dos extremos y la curva muestra las trece bases con sus variaciones.
Los tres botones de vista muestran ícono y texto en una fila de 26 px.
**Ver histórico del par** abre el gráfico y destaca la serie correspondiente
al par seleccionado en la tabla, incluso si solo hay un cierre aislado y una
operación de hoy. Las comparaciones se gestionan en Histórico.
La curva de libro ejercita Calls y Puts, el strike activo, el punto medio por
nominal y las solicitudes del tipo elegido. Al recargar se verifican el
centro manual, las bases elegidas, Puts, los gastos, los pares, la métrica,
las proporciones y la curva de libro en porcentaje. Una serie vencida
vuelve a ATM. También se prueban el restablecimiento y la recuperación
tras un error de guardado. Pasaron 15 casos en claro y 15 en oscuro.
En **Fuente** se verifica que Automático use el libro por sentido y, al
perder una punta, pase a ambas operaciones de hoy o al último cierre común.
Al recuperar la punta vuelve al libro. Probá también las tres fuentes
manuales, los horarios por pata y la persistencia de la elección. Solo el
libro debe generar señales. El reloj simulado queda limitado a la página
de prueba para conservar la hora real en las demás pestañas.
En Matriz de Cocos, en claro y oscuro, se probaron las cuatro fuentes con
ocho Puts de GGAL. Se comprobó la diferencia entre un par sin BID, las
dos operaciones del día y el último cierre común. En Automático se vieron
18 cruces de libro y 38 de últimas operaciones con ocho Calls. La barra
ocupó una fila de 27 px en ambos temas, sin recortes en los 56 cruces.
La verificación se hizo fuera de rueda con los datos disponibles en Matriz.
En ambos temas se comprueban el signo y el color de los importes del Radar
y del detalle para Calls y Puts. También se verifican los gastos que llevan
un crédito a cero y los que lo convierten en un débito.
En Matriz de Cocos se probaron Bull Call, Bear Call, Bull Put y Bear Put
en ambos temas. Con ocho bases, las 56 celdas de verticales y las ocho
de la diagonal entraron sin recortes. Se comprobó el resaltado inverso,
la coincidencia con el detalle, la recarga del Bear Put y su nivel en Histórico.
En Matriz de Cocos se verificó la recarga del Radar de Calls con centro
manual en claro y la selección de tres Puts en oscuro. También se recuperaron
el par y la métrica de Histórico y la curva de libro en porcentaje.
El vencimiento se simuló en las pruebas locales. El fixture
emula el origen habilitado solo para los casos positivos. Ejecutá
`node tools/qa/run.mjs --group=option-bases` después de empaquetar.

En **Entre bases → Radar**, el caso `bases-build` transfiere un Bull Call
de libro a Armado y abre Análisis. Cancela el reemplazo, verifica las patas
originales y prueba el Bear Put con último operado y cierre común. Controla
sentido, cantidades, vencimiento y primas sin duplicar el factor. Se usa la
lectura existente del par y se reactiva la cadena normal al volver a Armado.
No se agregan consultas ni temporizadores al Radar. El caso `bases-append`
repite el par tras editar precio y cantidad, comprueba cuatro patas en
Análisis y quita una sola fila. La cadena agrupa las entradas por serie
cuando cambian las patas para evitar recorrerlas todas en cada cotización.

En **Entre bases → Volumen**, el caso `bases-volume` comprueba el detalle
diario, el cambio de lado, el rango en Mapa, la selección en Espejo y la
reutilización de históricos. Verifica los indicadores de Ambos, Calls y Puts,
las marcas logarítmicas y que un mismo volumen conserve su color al cambiar
de filtro. Comprueba el contraste del texto a ocho intensidades en Volumen
y Rango %. Pasaron los 23 casos de `option-bases` en claro y los 23 en oscuro
con la escala nueva.
En Espejo verifica el orden inicial por base ascendente, la continuidad entre
las dos tablas y la recuperación del orden al volver desde Volumen.
En `bases-volume-today` se verifica la rueda parcial, el volumen nominal
sin multiplicador, el rango intradiario y la exclusión de operaciones
anteriores. En `bases-volume-day` la celda del Mapa abre la distribución de
esa rueda. En Perfil se puede elegir otra rueda desde cualquier celda de su fila,
incluida la de Hoy, o activar Fecha con el teclado. Un segundo clic sobre la
misma fila o Enter sobre su botón de Fecha vuelve a **Acumulado**. Cambiar de
base conserva la fecha elegida.
El caso `bases-volume-load-error` interrumpe la descarga del módulo y
verifica que no se soliciten históricos ni cotizaciones de Volumen y
que Radar siga accesible. En claro y oscuro pasaron los 23 casos
de `option-bases` por tema. Se verificaron las tres vistas con datos reales
en Matriz de Cocos cambiando el tema local del panel. En 1440 × 650, con
37 bases, Mapa mostró las 20 ruedas y Espejo las 37 bases en dos tablas.
Perfil permite plegar el gráfico para dar más espacio al detalle.

En **Entre bases → Radar**, `bases-price-axis` verifica en claro y oscuro
el último precio y el cierre, el cambio de ITM a OTM al alternar Calls y
Puts, y ambas líneas alrededor de una base ATM exacta. Los cortes deben
ser discontinuos de 1 px. Junto al corte, las flechas amarillas apuntan
hacia las bases ITM (↑ y ← en Calls, ↓ y → en Puts). Revisar que la
referencia siga visible al desplazarse a la derecha y que el corte siga
alineado con filas y columnas. Si todas las bases elegidas quedan del
mismo lado del precio, no debe aparecer un corte en el borde.
Al elegir Cierre, el centro automático sigue esa referencia. El caso
`bases-build` comprueba que Armado complete las VI al recibir los
contratos y conserve los cambios manuales. También se verifica que
Radar bloquee el pase de contratos con escalas de prima y ejercicio distintas.

El aviso de Entre bases usa el formato de Inflación implícita, con ícono y
borde de advertencia, título y una indicación debajo. En el paquete compilado,
`theme-controls` verificó el contraste del título, texto, borde e ícono en
claro y oscuro. El texto obtuvo 6,52:1 en claro y 6,53:1 en oscuro.

El 24/12/2026, Cocos Matriz 4.24.9 mostró las tres vistas para calls y puts de
GGAL con el selector nativo de tema y la pestaña Operaciones disponible. En ambos temas, el 23/12 el vertical
5400/5600 cerró en 111,53 para calls y 73,16 para puts. La vista leyó 24 ruedas del
subyacente y distinguió los huecos de las patas. El gráfico y la tabla quedaron
por encima del mini formulario. En ese corte, el Radar real mostró cierres
fechados por falta de puntas confirmadas. El fixture ejercitó la ruta con libro.

El grupo `panel-layout` comprueba el borde del panel común en **Ratios**,
**Curva y tabla** y **General** a 1320 × 560 px, con barras de desplazamiento
visibles y el mini formulario plegado y desplegado. El 28/12/2026 pasaron seis
comprobaciones en claro y seis en oscuro. En Cocos se midió la franja de
8,4 px antes del ajuste. El paquete anterior dejaba 9,6 px debajo y 12 px
al costado en el fixture. El candidato alineó ambos bordes con una tolerancia
de 1 px. El ajuste usa el área visible de la página para calcular los bordes
con los observadores de tamaño existentes.

El grupo `login-deep-links` pasó 17 comprobaciones en claro y 17 en oscuro
con el paquete compilado y el login simulado. Ejecutá
`npm run test:smoke -- --group=login-deep-links`. El caso comprueba el clic y
el foco en el campo de contraseña, la apertura de la herramienta cuando
Matriz termina de cargar y la retirada del panel y sus accesos si vuelve el
login. Cubre enlaces `?chuchotriz=general` y `#chuchotriz`. También verifica
que una reescritura del mismo gráfico conserve la herramienta pedida y el
estado del historial. Si Matriz copia el parámetro al navegar a otra pantalla,
se retira el parámetro al terminar la carga.

El 21 de diciembre de 2026 se repitió el recorrido con el paquete instalado
en ChuchoTriz Free y Matriz real. Después de cerrar sesión desde el menú
nativo, se abrió `/principal/favoritos?chuchotriz=general`. El campo de
contraseña aceptaba clics y el panel de ChuchoTriz estaba ausente. Al pulsar
**Ingresar**, Matriz cargó la vista principal y ChuchoTriz abrió **General**
en la misma URL. Se conservó la configuración local de la extensión.

El 21 de diciembre de 2026, `ratio-quantity` pasó 37 comprobaciones en claro y
37 en oscuro con datos simulados en el perfil Playwright compartido. Verifica
el ratio A/B con las fuentes seleccionadas, incluso sin cantidad, y su ausencia
cuando falta un precio. Comprobó el tamaño uniforme de los números, el resultado
sin borde ni parada de tabulación y el ajuste a 420 y 300 px. El contraste mínimo
de los valores fue 13,52:1 en claro y 14,63:1 en oscuro.

La botonera de la calculadora pasó 41 comprobaciones por tema en el mismo
fixture. Verifica la selección independiente de Bid, Last y Ask, el cambio de
ticker por teclado, el foco visible y el ajuste a 420 y 300 px sin desplazamiento
en el estado con resultado. El contraste mínimo de los botones fue 4,95:1 en
claro y 5,15:1 en oscuro.

La persistencia local se comprueba en ambos temas con `intraday` y
`ratio-quantity`. Elegí rangos distintos en dos gráficos, activá **Sólo brecha**
en uno y cambiá de dashboard. Al volver y al recargar, cada gráfico conserva su
selección. En la calculadora, elegí Bid para A y Ask para B y escribí en el campo
de B. Al volver y al recargar, conserva la cantidad ingresada y las fuentes de
precio, y vuelve a calcular con las cotizaciones actuales. Volver a elegir el
mismo instrumento conserva el cálculo. Cambiar de par lo reinicia. Una pestaña
abierta con el par anterior conserva su propia configuración. Quitar la calculadora elimina
sus ajustes locales. Ambas suites comprueban los avisos de lectura y escritura
cuando falla el almacenamiento y la recuperación en el siguiente intento.

En la primera validación del 21 de diciembre de 2026 con datos simulados en el
perfil Playwright compartido, `intraday` pasó 110 comprobaciones en claro y 110
en oscuro. `ratio-quantity` pasó 47 en claro y 47 en oscuro. Los resultados de
los casos añadidos en la revisión se registran en el [PR #231](https://github.com/ChuchoCoder/ChuchoTriz/pull/231).

La revisión agregó el tamaño mínimo de 360 × 180 px. La prueba reprodujo el
recorte del campo de cantidad en el primer candidato. Con el ajuste de espacio
y el ratio junto a los precios a ese ancho, pasaron 42 comprobaciones en claro
y 42 en oscuro con el paquete compilado.

El grupo `ratio-history` del 18 de diciembre de 2026 pasó 78 comprobaciones
en claro y 78 en oscuro con datos simulados. Comprueba los cuatro niveles
de desvío en el eje derecho, el detalle de las bandas móviles al recorrer
las ruedas con el teclado y que el tooltip deja las etiquetas visibles a
420 px. Valida el redondeo a enteros para MEP AL30, el máximo de dos
decimales para porcentajes, el resumen de un desvío positivo menor a la
precisión mostrada y que la descripción accesible de las bandas
estáticas se conserva al usar el teclado. El menor contraste de las etiquetas
en el Monitor fue de 6,04:1 en claro y 9,43:1 en oscuro.

Para el objetivo de ratio con la media mensual, `ratio-operations` pasó
67 comprobaciones en claro y 67 en oscuro con el paquete compilado y datos
simulados. El objetivo del ejemplo coincide con el valor de **1 mes** en
**Estáticas**. Se verificaron el cambio de lado, la edición de precios y
del objetivo, el borrado, los pares de distinta moneda y la falta de cierres.
`ratio-history` pasó 78 comprobaciones en cada tema con la media en el eje
derecho de ambos modos y en el tooltip de las bandas móviles a 420 px.

El grupo `ratio-history` pasó 79 comprobaciones en claro y 79 en oscuro con
el paquete compilado y cotizaciones simuladas. Una actualización de puntas
que repite el último precio de AL30 sin su hora conserva **Últ. valor** y
el punto **En curso** de MEP AL30, sin nuevas lecturas de cierres. La misma
prueba reprodujo la desaparición en el build base `7581c02`.

El 23 de diciembre de 2026, el perfil Playwright compartido con datos
simulados pasó 79 comprobaciones de `ratio-history` y 16 de
`ratio-deviation` en cada tema. Abrir el histórico desde **2σ** selecciona
**1 mes** o **3 meses** según la señal, conserva sus cierres y niveles y
permite inspeccionar sus fechas exactas. Volver a pulsar el período
seleccionado conserva el trazado y las bandas sin solicitar más cierres.
La revisión del código confirmó que el período se toma de la muestra al
abrir el gráfico y que las rutas de arranque y reposo mantienen las mismas
lecturas y suscripciones.

El grupo `intraday` del 18 de diciembre de 2026 pasó 108 comprobaciones en
claro y 108 en oscuro. En los popups de Ratio cubre las cinco ruedas, la rueda
anterior cuando Hoy está vacío, los rangos deshabilitados, el foco de teclado,
el ancho de 360 px y la selección al alternar Comparación y Brecha %.

El grupo `ratio-groups` recorre el Monitor de Ratios en ambos temas. Valida
los cuatro grupos iniciales y el borrado de uno de ellos tras recargar.
Comprueba **Todos** y **Sin grupo** con pares existentes, el grupo
preseleccionado al agregar, la edición y cancelación, la asignación en lote, el orden manual
filtrado y la persistencia. También verifica el inicio de la tabla al cambiar
de grupo, el conteo de movimientos efectivos y el destino de un predeterminado
restaurado. En dos pestañas valida la cancelación, la eliminación de grupos
vacíos y con pares, la mudanza a **Sin grupo** conservando el orden y la
referencia C, y el rechazo de una confirmación abierta sobre una revisión
anterior. A 420 px comprueba el desplazamiento de las pestañas y el acceso a
**Todos**.

El grupo `ratio-deviation` comprueba el filtro en el encabezado del Monitor
con datos simulados. Cubre ambos lados de ±1σ y ±2σ, su combinación con el
grupo activo, la selección de filas visibles, la cancelación de un arrastre
si una cotización retira su fila y el retorno del foco al filtro. También
cubre la ruedita, la persistencia de bandas y período, la columna oculta y
el acceso al encabezado desplazando la grilla a 420 px. Pasaron 13
comprobaciones en claro y 13 en oscuro en Chrome compartido el 22/12/2026.

El 22 de diciembre de 2026, `ratio-groups` pasó 32 comprobaciones en claro y
32 en oscuro en Chrome compartido con datos simulados. Los dos controles de
alertas quedaron a la derecha de **Agregar pares predeterminados** en escritorio
y entraron en la barra a 420 px. `intraday` pasó 113 comprobaciones por tema.
La primera corrida en claro falló al medir las etiquetas del gráfico de 5 días
y pasó al repetirla. El cambio solo reubica los controles y sus mensajes en la
interfaz. La revisión de código confirmó que conserva la carga inicial, las
suscripciones de mercado y el guardado de preferencias.

El 19 de diciembre de 2026, `ratio-groups` pasó 30 comprobaciones en claro y
30 en oscuro en Chrome compartido con datos simulados. Valida **Nuevo grupo** y
**Eliminar grupo** junto a las pestañas, la ausencia de **Eliminar grupo** en
**Todos** y **Sin grupo**, y **Agregar pares predeterminados** junto a
**Agregar ratio**. A 420 px verifica el ajuste, la navegación por teclado y
el retorno del foco al cancelar. El menor contraste de los iconos fue 5,75:1
en claro y 7,32:1 en oscuro. El contorno de foco de **Eliminar grupo** midió
5,20:1 en claro y 8,51:1 en oscuro.

La revisión de rendimiento cubrió el arranque, el reposo y la interacción.
La redistribución usa CSS y tres iconos estáticos, con los mismos manejadores
y ciclos de lectura del Monitor. El alcance visual se validó con el fixture
en escritorio y a 420 px.

Para la actualización del A 3500, `ratio-a3500` comprueba el histórico de Ratios
con el BCRA simulado. Incluye carga bajo demanda sin activación, caché,
reintento y las ruedas previas de las bandas móviles. `a3500-options` comprueba
que se puede abrir Opciones en ambos temas sin el control de autorización.
`bonos-cer` comprueba que el CER se consulta al abrir la curva y permite
reintentar cuando el índice de la fecha requerida falta.

El 23/12/2026 pasaron `a3500-options`, `ratio-a3500` y `bonos-cer` en claro
y oscuro con el paquete local 0.0.51. El worker empaquetado también obtuvo
datos del BCRA para el 03/12/2026 en un service worker de prueba en Chrome
con las APIs de extensión simuladas y solicitudes CORS reales.

En Chrome compartido de ChuchoTriz Free se instaló el paquete con CORS
compilado sobre `87f69e5`. Chrome mostró el mismo ID de extensión sin permiso
de host para el BCRA. Se confirmó el almacenamiento local tras recargar.
El worker instalado recibió HTTP 200 y `Access-Control-Allow-Origin: *`
para A 3500 y CER del 17/09/2025. Al repetir ambas consultas usó la caché,
con cero solicitudes adicionales. En Matriz Cocos, **Bonos CER** descargó
el índice del 11/12/2026 y mostró 14/14 bonos con TIR. En el histórico
**MEP AL30 vs DLR/SPOT** se observaron 58 cierres coincidentes y la fuente
**A 3500 · BCRA** en el detalle de un cierre.

Smoke, regression y cada `--group` ejecutan los casos en ambos temas por
defecto. El claro y el oscuro usan orígenes loopback distintos con su propia
paleta de Matriz. Configuración detecta el tema a partir de ese fondo, como
en una sesión real. El ejecutor también fija la preferencia de color del navegador
para cada pestaña de prueba.

Para cualquier cambio de interfaz, elegí un caso que llegue al estado
modificado o agregalo al grupo correspondiente. Registrá los grupos nuevos en
`tools/qa/test-plan.mjs` para que se ejecuten en los dos temas. Comprobá en ambos temas la
legibilidad de texto, iconos y líneas de gráfico, el foco por teclado y los
estados seleccionados, vacíos o de error que cambien. Cuando el cambio afecte
la geometría, comprobá también que etiquetas y controles entren en su espacio.
El reporte debe incluir el resultado de claro y oscuro. Si una comprobación
queda bloqueada, anotá el motivo y el estado pendiente de ese tema.

El 19 de diciembre de 2026, la mudanza de **Copias en Chrome** a **General**
pasó en claro y oscuro con datos simulados. Por tema, aprobaron 113 casos de
`theme-controls`, 33 de `tool-loading` y 30 de `ratio-groups`. Se comprobó el
acceso por teclado, la ausencia de las copias en Cantidades rápidas y Ratios,
la copia de un registro anterior, el rechazo al cambiar la cuenta activa y la
restauración de los pares, el orden y los grupos. Cancelar la preparación
conserva el almacenamiento local y deja Chrome Sync sin cargar.

La corrección visual de **Copias en Chrome** pasó 135 casos de
`theme-controls` y 33 de `tool-loading` por tema. El fixture simula estilos
del sitio que antes volvían ilegibles el título y los botones. El texto de
las acciones en reposo midió 14,79:1 en claro y 13,62:1 en oscuro.
Se comprobó el contraste de las flechas, el foco, el estado deshabilitado,
la confirmación y el ajuste con ambos bloques abiertos a 420 px.

La copia de **operaciones abiertas de Ratios** pasó 150 verificaciones de
`theme-controls` y 33 de `tool-loading` en claro, y las mismas 183 en oscuro.
El caso TH-44 recuperó una operación con cierre parcial, conservó las
operaciones locales y rechazó una confirmación con el registro actualizado
por otra pestaña. También verificó una segunda recuperación sin duplicados.
El error midió 6,35:1 en claro y 7,11:1 en oscuro. Se usó el paquete Free
en el fixture local con Chrome Sync simulado.

Los grupos `theme-controls` y `theme-widgets` miden el contraste de elementos
visibles del bundle frente a su fondo efectivo. Los mínimos son 4,5:1 para
texto normal y 3:1 para líneas de datos. [Contraste de texto](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [Contraste no textual](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

Para reproducirlos por separado,
ejecutá `npm run test:smoke -- --group=theme-controls` o
`npm run test:smoke -- --group=theme-widgets`. Para inspección manual de un
fixture, arrancá su servidor con `CHUCHOTRIZ_PREVIEW_THEME=light` o `dark`.
La página de Opciones independiente se comprueba con ambas preferencias del
navegador y hoy usa una paleta oscura propia. Los tests del gráfico nativo
comprueban los comandos sobre una API simulada. Revisá el gráfico renderizado
en Matriz cuando el cambio afecte su aspecto.

La validación del 17 de diciembre de 2026 pasó el foco de teclado y el contraste
de la fuente de griegas en los dos temas. En claro, el selector midió 13,28:1 y
la celda sin dato, 14,24:1. En oscuro, midieron 14,55:1 y 12,12:1 respectivamente.
La repetición de la revisión pasó `columns` y `theme-controls` en ambos temas
y confirmó el foco durante un guardado demorado y después de confirmar Matriz.
Al integrar `main` en `9166463`, pasaron `columns`, `theme-controls` y
`tool-loading` en claro y oscuro, con 282 comprobaciones en el fixture.

## Rendimiento

Con el fixture del Monitor, `e7fe005` y el cambio abrieron el Histórico sin
lecturas nativas adicionales cuando el Monitor ya tenía cobertura. Al avanzar
el reloj a las 00:00 de Argentina con el gráfico abierto, `e7fe005` hizo cero
lecturas y dejó el gráfico en la rueda anterior. El cambio hizo dos lecturas
de la ventana de cierres, una por pata del par abierto, hasta el día previo.
Los ticks de la rueda nueva reutilizaron los cierres cargados. El cambio usa
el sondeo existente del Monitor y su pausa al ocultar la pestaña. Los conteos
son del fixture con datos simulados. Si falta el cierre anterior y la primera
operación encuentra vigente la caché, el Monitor relee una sola vez las patas
del gráfico abierto. Si el cierre sigue pendiente, el gráfico acepta las
actualizaciones posteriores del Monitor y reutiliza su cobertura. Las pruebas
verifican el reintento de una lectura cancelada al ocultar la pestaña y que
un error transitorio reintenta solo la pata afectada.

Para Futuros e Inflación implícita, se comparó `71ca0ee` con el cambio usando
los fixtures de ambas curvas en Chrome compartido. La carga inicial mantuvo
cero consultas antes de abrir cada vista. Futuros hizo tres lecturas diarias
iniciales en ambas versiones. Inflación hizo ocho lecturas diarias de su
ventana y una carga de fuentes macro en ambas versiones. Las cuatro lecturas
de Letras previas a entrar en Inflación pertenecen a la pantalla que la abre.
La actualización de precios agrega una consulta local de mercado cada 5 s de
rueda visible y solo las suscripciones de las especies seleccionadas. Los
cambios intradiarios y el paso a cierre reutilizan el histórico y las fuentes
macro. Son conteos del fixture con datos simulados.

La revisión midió el sondeo en Chrome oscuro, con CPU limitada a 4×, un
catálogo de 10.240 especies, 18 contratos listados y cuatro pares de
inflación. Se compararon `71ca0ee` y `5e9b2ce` en dos ventanas de 5,5 s por
estado. En actividad, el fixture cambió los precios cada 500 ms.

| Vista y estado | Hilo principal base → cambio (ms) | JavaScript base → cambio (ms) |
| --- | ---: | ---: |
| Futuros, precio estable | 10,24–67,64 → 26,77–36,77 | 3,06–4,12 → 6,99–12,64 |
| Futuros, precio cambiante | 18,51–25,35 → 51,90–74,66 | 2,16–6,10 → 16,43–19,47 |
| Inflación, precio estable | 13,03–37,64 → 37,25–50,03 | 2,10–4,98 → 10,55–13,34 |
| Inflación, precio cambiante | 20,75–29,48 → 19,79–70,67 | 2,02–4,29 → 2,71–28,81 |

En la muestra con cambios, el máximo medido fue 74,66 ms del hilo principal
en una ventana de 5,5 s. Inflación tuvo una ventana sin una actualización
por la alineación del temporizador. Ambas vistas conservaron el número total
de lecturas iniciales del fixture grande, 23 series diarias en Futuros y 27
en Inflación, incluida la vista previa de Letras. Durante la medición no hubo
relecturas diarias ni macro. Solo se midió una apertura por vista y versión.
La lectura de Inflación recorre el catálogo una vez y valida únicamente los
IDs seleccionados. Una prueba del lector controla la deduplicación de DLR/SPOT
en ambos órdenes de apertura.

El 30/12/2026 se comparó la calculadora de `ac92f87` con la edición directa
de `179b3e2`, en dos pasadas alternadas por versión. Se usó Chrome compartido
en oscuro a 1440 × 900, sin limitar CPU, con una calculadora y dos instrumentos
simulados. La actualización mide desde la consulta hasta constatar el ratio,
el nominal y el tamaño de la grilla en el DOM, con seis cambios por pasada.

| Medición | Base | Edición directa |
| --- | ---: | ---: |
| Navegación hasta mostrar el acceso | 116–132 ms | 112–120 ms |
| Clic en el acceso hasta mostrar el primer campo | 860–878 ms | 832–869 ms |
| Tiempo del hilo principal en 3 s de reposo | 6–9 ms | 7–12 ms |
| Consultas en cada ventana de 3 s | 2 | 2 |
| Consulta hasta el DOM, mediana y rango | 3,0 ms (1,2–4,2) | 2,7 ms (1,2–5,1) |

Los rangos se solapan en reposo y actualización. La cadencia de cotizaciones
se mantuvo alrededor de 1,5 s. La medición excluye la red del broker y la
pintura final. Los ajustes posteriores se ejecutan al escribir una cantidad
o al buscar y navegar por el autocompletado. Conservan la ruta medida de
actualización de precios y la frecuencia de consulta.

La selección de la cantidad base en la apertura de Ratios reutiliza los
precios de entrada y los factores que ya tiene el formulario. La revisión de
código constató hasta un cálculo de contrapartida por render en modo automático,
cero en modo fijo y las mismas lecturas, suscripciones y rutas de carga al
arrancar o en reposo. El cambio agrega controles locales a la apertura.

El 30/12/2026 se reprodujo en claro y oscuro la pérdida de hora y escala al
cambiar el precio de AL30 con un adelanto de 1.042 ms. Para medir el costo
del ajuste se comparó el lector de `650bed1` con el corregido usando el
fixture de Node de `ratio-operations-reader`. Se alternaron 25 tandas de
10 lecturas de 100 instrumentos tras 5 de calentamiento, con precios nuevos
y 10 horas adelantadas 696 ms por lote. La mediana por lectura pasó de
1,24 a 1,36 ms. La prueba abarca el lector y la copia de la respuesta,
excluye el renderizado y la red. Se mantienen el intervalo de consulta y
las suscripciones. La comprobación del día se agrega solo al recibir una
hora adelantada dentro del margen permitido.

El 30/12/2026 se comparó el Monitor de `9562663` con la escala y el orden
por desvío absoluto en Chrome compartido, oscuro, 1440 × 1000, sin limitar
CPU. Se usaron builds de producción en loopback con los órdenes iniciales
de cada versión. Se alternó cuál se medía primero en dos pasadas por tamaño.
Cada par tenía dos instrumentos sintéticos exclusivos, con histórico y hora
de hoy. La apertura mide desde el clic en Ratios hasta ver todos los
indicadores. El reposo mide tiempo de tareas del hilo principal durante
2,5 s con precios fijos. Para cada actualización se modificaron todas las
patas A antes de la consulta. Se midió desde la primera solicitud del lote
hasta comprobar los nuevos precios por ID en la grilla y leer su ancho.
Se verificó el orden absoluto en la versión nueva.

| Pares | Versión | Apertura (s) | Reposo (ms) | Mediana actualización (ms) | Rango (ms) |
| --- | --- | --- | --- | --- | --- |
| 12 | Base | 1,47 / 1,61 | 38 / 60 | 16,8 | 7,2–24,7 |
| 12 | Escala | 1,50 / 1,53 | 59 / 56 | 18,3 | 12,5–22,5 |
| 100 | Base | 9,48 / 7,78 | 474 / 414 | 93,4 | 61,1–132,7 |
| 100 | Escala | 7,89 / 8,03 | 453 / 397 | 86,2 | 62,5–138,3 |

Se midieron seis actualizaciones por pasada, doce por celda de la comparación.
Hubo 24 o 200 lecturas históricas iniciales respectivamente y cero adicionales
en reposo y durante los cambios. Las filas midieron 44 px en ambas versiones.
Los intervalos se solapan. La prueba no establece una mejora general de
velocidad ni incluye latencia del broker o pintura final de la pantalla.

La liquidación manual pasa de cero escrituras a una escritura local por edición.
La regresión en ambos temas midió una escritura al ingresarla y una lectura
conjunta de ajustes al reabrir Curva y tabla. La revisión del arranque y del reposo
confirmó que se conserva la carga diferida y la frecuencia de actualización de
mercado. Al recuperar la fecha guardada, CER vuelve a consultar el índice por la
misma ruta que usa al ingresar la fecha manualmente.
Letras usa esa misma escritura y recalcula la TEM con las cotizaciones en
memoria. La revisión del código confirmó que el campo no interviene en las
dependencias ni en la frecuencia de las lecturas de mercado e históricos.
El cruce confirmado del 30/12/2026 es una fecha incluida en el código. La
revisión confirmó que se resuelve al calcular la liquidación, mediante la misma
consulta CER y los mismos lotes históricos que se usan para las demás ruedas
confirmadas.
Las notificaciones de cambios manuales recuperan el valor vigente para las
pestañas abiertas. Las escrituras de fechas se procesan en orden y leen el
valor persistido antes de intentar guardarlo. La liquidación se guarda sin
esperar el resultado de esa lectura.
Al editar una fijación CER manual se valida la revisión vigente antes y después
de escribir. La reapertura conserva sólo la fijación de la liquidación activa,
sin agregar lecturas al lote de ajustes. La prueba de limpieza pasa de 31
registros de fijación en el fixture a uno después de la primera reapertura.
Una fijación borrada conserva la marca de esa edición dentro del registro activo
hasta que se corrige la liquidación.

El tamaño de las pestañas del Simulador se define en CSS. La revisión de
arranque, reposo y cambio de vista confirmó que el ajuste no agrega lecturas
de datos ni trabajo periódico. La prueba `layout` mide las dimensiones al
cambiar de pestaña.

En el Monitor de Ratios se comparó la apertura desde la fila en 489e636 y
la corrección de las bandas. En el fixture oscuro de 1440 × 1000, con dos
series de tres meses estáticos y caché del Monitor, hubo dos lecturas nativas
del par al inicio, cero durante 1,3 s en reposo y cero adicionales durante
11 aperturas en ambas versiones. La mediana desde el clic hasta observar
los cinco niveles, comprobando cada dos cuadros, fue 42,1 ms antes y 40,1 ms
después. Una corrida por versión no permite afirmar una mejora de velocidad.
Si todavía no hay precios fechados de hoy, al abrir la fila se puede consultar
la muestra sólo para ese par. No se agregó sondeo periódico.

Para la primera apertura sin caché se quitaron las horas de las cotizaciones
del fixture y se abrió BMA/GGAL en **Móviles · 1 mes**. En oscuro a 1440 × 1000,
antes de abrir no hubo lecturas del par. Al abrir se pasó de cuatro llamadas
nativas en a699b16 a dos, una por instrumento, al esperar la muestra antes de
pedir el histórico. En ambas corridas hubo 20 cierres visibles, con media
−0,68 % y σ de 1,88 p.p. La prueba de reconexión también verifica que, si se
corrige un cierre, al reabrir se actualicen tanto la media como el último precio.

Con 100 pares simulados y 200 instrumentos se seleccionó el último par durante
el primer lote. Antes quedaba al final de la cola (lote 67). Ahora entran
ambas patas en el segundo lote sin cancelar el primero. Si falla ese segundo
lote, el gráfico puede pedir el histórico aunque el tercero siga pendiente.
Se midió el orden de las lecturas con promesas controladas, sin estimar tiempos
de red. Al cambiar de estáticas a móviles sólo se consultan cierres previos.

Para el selector de fuente se compararon la versión instalada y el módulo
de prueba en Matriz de Cocos, en claro, con ocho Puts y 56 cruces.
En una corrida por versión, la mediana de 14 cambios de par desde el clic
hasta el segundo cuadro pasó de 36 a 33,5 ms. En 3,25 s sin interacción
hubo cuatro y seis lecturas por lotes respectivamente y cero mutaciones
en la grilla en ambos casos. La ventana incluye dos o tres ciclos de
1,5 s según el momento de inicio. Se conserva la carga diferida, los
instrumentos y la frecuencia de lectura. Cambiar de fuente reutiliza los
cierres y la última operación de cada pata ya incluida en la lectura.

Con los importes firmados se repitió una corrida en claro con CPU a 4×,
10 bases y 90 celdas. Antes y después hubo cuatro lecturas de puntas
en 3,25 s, sin escrituras en reposo ni nuevas consultas de cierres.
La apertura pasó de 1710 a 1687 ms y la mediana de siete cambios de par
de 49 a 67 ms. Una única corrida no permite atribuir la diferencia al formato.

Para el Radar en ambos sentidos se alternaron dos corridas por versión
con las preferencias locales, Chrome compartido en claro a 1440 × 670,
CPU a 4× y 37 bases simuladas por tipo. Con diez bases visibles se pasó
de 45 a 90 botones. La mediana de 14 cambios de par por versión fue de
59,5 y 58 ms respectivamente. La apertura hasta ver precios pasó de
1319–1615 a 2046–2403 ms. En 3,25 s de reposo visible, el tiempo de tareas
pasó de 125–151 a 166–246 ms. La muestra es acotada. Se conservan las
once lecturas iniciales de cierres y los mismos instrumentos de mercado
para ambos sentidos, sin escrituras de preferencias en reposo.

Para el guardado local de Entre bases se comparó `608f81c` con el cambio
en Chrome compartido, tema claro, CPU a 4× y 37 bases por tipo. En dos
corridas por versión con preferencias iniciales vacías, el Radar abrió en
2026–2218 ms antes y 1546–2669 ms después. La variabilidad impide concluir
una diferencia de velocidad. La nueva versión leyó las preferencias una
vez al entrar y escribió una vez por cambio de par o base. Durante 3,25 s
en reposo visible no hubo escrituras ni lecturas de cierres adicionales.
En ambas versiones se observaron cuatro lotes de puntas en Radar y ocho
en Curva durante esas ventanas. La prueba usa un mercado simulado.

Histórico y la curva de cierres consultaban solo el catálogo al abrir o
volver a la pestaña. La fila de hoy y la curva de últimas operaciones usan
el sondeo visible de puntas de Matriz cada 1,5 s. La curva lee las bases
del tipo elegido en lotes de hasta doce más el subyacente. Histórico
consulta las patas de los pares elegidos. La curva de una rueda cerrada conserva la
lectura de catálogo sin sondeo. El fixture cuenta los instrumentos por
snapshot y verifica que los cambios de hoy no relean la serie diaria.

Se alternaron tres repeticiones por versión en Chrome compartido, en claro,
con CPU a 4×, caché HTTP desactivada y la misma cadena simulada de 42 ruedas.
Se usaron ventanas de 3,2 s. En interacción se cambió el par en Histórico
o el strike activo en Curva. Para Curva se comparó la vista de cierres de
`9d63797` con la de últimas operaciones del candidato.

| Escenario | JavaScript base | JavaScript candidato | Hilo principal base | Hilo principal candidato |
| --- | ---: | ---: | ---: | ---: |
| Histórico en reposo | 2,2 (1,9–3,4) | 73,9 (46,4–125,9) | 12,6 (11,4–18,5) | 97,7 (70,0–161,7) |
| Histórico en interacción | 146,1 (138,4–154,9) | 200,6 (125,5–230,1) | 307,6 (236,3–347,1) | 408,5 (254,0–434,0) |
| Curva en reposo | 1,4 (1,0–2,2) | 45,3 (21,9–64,9) | 10,2 (9,8–26,5) | 60,2 (33,0–79,7) |
| Curva en interacción | 45,2 (27,4–45,8) | 105,1 (82,4–144,7) | 111,6 (91,8–125,3) | 188,7 (128,5–234,2) |

Valores en ms, mediana (rango). La base hizo cero snapshots por ventana y
el candidato hizo uno o dos, con siete instrumentos por snapshot. En las
ventanas medidas hubo cero consultas diarias adicionales en las dos
versiones. Histórico reutiliza las filas y series de cierres entre ticks.

Para la apertura del histórico desde un indicador con **Móviles**, se alternaron
tres corridas de `e2db3af` y tres del candidato en Chrome compartido, con CPU a
4×, caché HTTP desactivada, tema oscuro y cotizaciones simuladas. Ambos hicieron
cero lecturas de cierres antes de abrir Ratios y diez al entrar al Monitor.
Abrir el chip de un mes de MEP AL30 reutilizó los cierres del Monitor. En ambos
paquetes hubo cero lecturas nativas adicionales al abrir el gráfico y durante
600 ms con un cambio de precio. Si el rango previo excede la cobertura en caché,
el lector consulta únicamente los intervalos faltantes. La prueba del lector
verifica que combina los cierres en orden, conserva la página nativa más reciente
en fechas superpuestas incluso cuando está vacía y vuelve a consultar los
intervalos vencidos sin recuperar cierres anteriores.

Para **Entre bases → Volumen**, se comparó la primera versión funcional
con la optimizada en el mismo Chrome compartido, con Matriz a 2048 × 1010,
37 bases y 20 ruedas. La carga diferida lee lotes de hasta seis opciones
y un único subyacente compartido. En una apertura desde Radar, con parte de
la caché caliente, los 13 lotes tardaron 5,7 s. El tiempo depende de Matriz.
Durante 1,65 s sin interacción no hubo mutaciones en el panel. Ni en reposo
ni durante las 40 acciones se pidieron más históricos, catálogos o libros.

Las vistas visitadas conservan sus tablas fuera del cálculo de diseño mientras
están ocultas. Medianas de diez clics sintéticos por acción hasta forzar el
cálculo de diseño, sin medir pintura. La carga del equipo varió y hubo picos
de hasta 725 ms en la versión optimizada. Son referencias locales.

| Acción | Inicial | Optimizada |
| --- | ---: | ---: |
| Perfil | 90 ms | 73 ms |
| Mapa | 165 ms | 103 ms |
| Espejo | 96 ms | 82 ms |
| Otra base en Perfil | 89 ms | 67 ms |

En la nueva prueba tras corregir el contraste, las medianas en el mismo
orden fueron 63, 85, 70 y 69 ms. Para alternar entre dos vencimientos se
separó la caché de opciones (160 series, hasta 60 días por serie) de la de
Ratios (120). En el fixture de 126 series la vuelta al primero no generó
lecturas nativas nuevas. En Matriz se midió desde la selección hasta el
perfil visible. Volver al primero tomó 7,9 s antes y 3,0 y 2,9 s después.
Son muestras independientes bajo carga variable. La primera apertura en
frío desde Armado llegó a 18,2 s, con progreso durante la espera.

Para **Entre bases** se comparó `444eeaa` con el candidato revisado en Chrome compartido
con CPU 4×, caché desactivada y la misma cadena simulada. Se alternaron tres
corridas. Ninguno leyó opciones con el Simulador cerrado. El candidato cargó
el módulo de Entre bases al abrir su pestaña y realizó una consulta de
histórico por selección, sin repetición en la muestra de reposo de 1,9 s.

| Medición | Base, mediana (rango) | Candidato, mediana (rango) |
| --- | ---: | ---: |
| Clic en Simulador hasta primera cotización de Armado | 1.397 ms (1.215–1.546) | 1.474 ms (1.432–1.724) |
| JavaScript durante 2 s de reposo en Armado | 89 ms (64–240) | 261 ms (41–276) |
| Hilo principal durante 2 s de reposo en Armado | 145 ms (87–313) | 340 ms (108–373) |
| Lecturas de cotizaciones durante el reposo en Armado | 0 (0–1) | 1 (0–1) |
| Clic en Entre bases hasta el primer cierre | — | 740 ms (547–763) |

Los rangos de Armado se superponen. La comparación de tiempos es inconclusa.

Para el cambio visual del aviso de Entre bases alcanza la revisión de código.
El marcado estático se muestra únicamente al abrir la pestaña fuera de Cocos.
La regresión `option-bases` comprueba que el módulo sigue sin cargarse en ese caso.

Al volver a la pestaña de Chrome, Entre bases pide cierres si cambió la fecha
de mercado. La prueba de `useBasisHistory` comprueba una lectura en el día
nuevo y ninguna al volver el mismo día. La lista de ruedas se recalcula
cuando llegan los cierres, sin agregar lecturas al abrir o dejar la vista en reposo.

El Radar y la curva de libro usan `md`. La prueba del lector recorre 256
instrumentos por esa ruta y luego abre la misma cantidad en Armado. Tras
explorar Entre bases hay cero suscripciones `book` nuevas. Armado conserva
las 256 suscripciones de profundidad y reutiliza el `md` del subyacente.
Histórico y la curva de cierres actualizan el catálogo al abrir, volver a la
pestaña o actualizar cierres, sin sondeo periódico ni lecturas de puntas.
Una modificación de contratos ajenos a la selección conserva sus cierres.
`option-bases` verifica la actualización de cierres y el recambio de una base
retirada aun con el socket desconectado, y comprueba que los observadores del
gráfico se desconectan al volver a Armado.

Partiendo de una conexión nueva en el fixture, la curva de Puts del paquete
base `e2db3af` suscribió seis Puts y seis Calls en ambos temas. La corrección
suscribió seis Puts y cero Calls en esa vista. Con la cadena completa, cada
snapshot respeta el máximo de trece instrumentos, con cero
suscripciones de profundidad. El Radar conserva su lectura de ambos tipos.
La normalización de cierres se realiza al recibir cada respuesta.

1. Identificá qué trabajo cambia al cargar Matriz, con la herramienta cerrada, al usarla y al dejarla abierta. Revisá observadores del DOM, timers, suscripciones, lecturas, renders y memoria según las rutas tocadas. Comprobá quién inicia cada recurso, cuándo se pausa o libera y cómo recupera datos vigentes al reabrir, navegar o volver a la pestaña.
2. Si el cambio toca una ruta de arranque o interacción frecuente, agrega trabajo recurrente o altera una lectura, compará builds del commit base y del candidato con el mismo fixture, secuencia y tamaño de datos. Usá el perfil compartido con CPU limitada (4× como punto de partida). Incluí reposo y uso activo cuando apliquen. Reproducí varias pestañas si el costo puede multiplicarse por pestaña.
3. Elegí una métrica que capture el riesgo. Para trabajo recurrente, contá solicitudes, suscripciones, callbacks o renders y medí tiempo de JavaScript y del hilo principal por separado. Para una interacción, medí desde la entrada hasta la actualización visible. Para carga inicial o memoria, registrá respectivamente el volumen y la latencia de arranque o las muestras tras abrir y cerrar la herramienta. Repetí las corridas y registrá mediana y variación.
4. Verificá que el ahorro conserve el comportamiento del recorrido afectado, incluida la frescura de datos al reanudar y la respuesta del ticket si comparte la página. Anotá en el PR los commits, escenario, CPU, resultados y límites del fixture. Si una métrica empeora, investigá la causa o documentá la decisión con los datos. Si la comparación resulta inconclusa, registrala así.

Para la continuidad de **Bonos USD** se comparó `8bbf579` con el candidato previo a la revisión
en Chrome compartido, CPU 4×, caché HTTP desactivada y 60 bonos simulados en
pesos. Se midieron cuatro corridas de base y tres del candidato final. Ambos
hacían cero lecturas con la vista cerrada, una al abrir y dos adicionales
durante un ciclo en reposo y otro con una operación nueva. Ambos suscribían
61 especies, incluida la pata USD del MEP.

| Medición | Base, mediana (rango) | Candidato, mediana (rango) |
| --- | ---: | ---: |
| Clic hasta el primer gráfico | 1.329 ms (1.147–1.693) | 1.325 ms (1.073–1.356) |
| JavaScript durante el ciclo en reposo | 104 ms (61–112) | 95 ms (85–99) |
| Hilo principal durante el ciclo en reposo | 202 ms (140–223) | 189 ms (166–274) |
| JavaScript durante el ciclo con cambio de precio | 90 ms (63–139) | 92 ms (43–96) |
| Hilo principal durante el ciclo con cambio de precio | 225 ms (155–849) | 175 ms (101–199) |
| Respuesta de mercado hasta el nuevo precio en pantalla | 71 ms (49–121) | 76 ms (30–79) |

Los rangos se superponen en el fixture y la comparación de tiempos quedó
inconclusa.

Para el acceso al BCRA por CORS se comparó la base `87f69e5` con el
paquete candidato 0.0.51 en Chrome compartido, con CPU 4×, tema oscuro y
caché HTTP desactivada. Se alternaron tres corridas por paquete con el mismo
widget y A 3500 simulado. La base se probó con el permiso ya concedido.
La mediana hasta mostrar el botón del widget fue de 430 a 454 ms
(353–681 y 362–494 ms). Del clic en el histórico hasta completar la carga
del A 3500 fue de 401 a 468 ms (345–668 y 256–589 ms). Los rangos se
superponen. Ambos paquetes hicieron cero consultas al arrancar y en 500 ms
de reposo con el widget abierto, una al abrir el histórico y cero adicionales
en 500 ms con el histórico abierto. En Opciones y Bonos CER, la revisión de
código confirmó que se retiraron las suscripciones de activación. Al
reaplicar el cambio se verificaron los mismos módulos compilados.

Para el filtro de desvío se alternaron tres corridas por build de `8f4000d`
y `7a8825e`, con nueve pares simulados, tema oscuro, CPU a 4× y caché del
navegador deshabilitada. Con el Monitor cerrado, ambos hicieron cero lecturas
de histórico y cotizaciones en 1 s. Al abrirlo, ambos hicieron cinco pedidos
de histórico y diez lecturas nativas. La mediana hasta ver el primer chip fue
2.752 ms en base y 2.878 ms en el candidato, con rangos superpuestos de
2.319–2.853 y 2.537–2.976 ms. En 3 s con cuatro cambios de cotización ambos
hicieron cero lecturas de histórico y dos o tres de cotizaciones. Las medianas
de JavaScript fueron 638 y 646 ms, y las del hilo principal, 881 y 841 ms.
El filtro se aplicó en 249 ms de mediana, con tres mediciones de 236–288 ms y
cero pedidos adicionales de histórico. Una ventana más amplia reutiliza las
series disponibles y solo amplía la lectura si queda fuera del rango en caché.

Para los ajustes de **Curva y tabla** se comparó la curva CER de `c00c40c` con el candidato
en Chrome compartido, con datos simulados, tema oscuro, CPU 4× y caché HTTP
desactivada. En tres corridas alternadas por build, las medianas base y
candidata fueron 1.388 y 1.278 ms hasta el primer preset del ticket,
236 y 239 ms desde el clic hasta mostrar los controles de la curva,
y 26 y 22 ms desde destildar **Comparar** hasta que el selector quedó
deshabilitado. Los rangos respectivos fueron 1.355–1.456 y 1.218–1.391 ms,
212–238 y 215–253 ms, y 23–28 y 14–30 ms. La superposición de rangos deja
inconclusa la comparación de tiempos.

Ambos builds hicieron cinco consultas de cierres al abrir CER con el catálogo
completo y cero consultas de cierres adicionales en un reposo de 5,3 s. El
candidato enumeró las claves locales y leyó los ajustes guardados en un lote
al abrir. Escribió una vez por acción guardada, con cero lecturas adicionales
de preferencias en reposo. El fixture simula el almacenamiento local en el
hilo de la página.

Para los valores iniciales de **Registrar cierre** se alternaron cuatro
corridas por paquete con una operación abierta y referencia C en el mismo
fixture oscuro, CPU a 4× y caché deshabilitada. La apertura hasta ver el
precio pasó de una mediana de 1.248,5 a 1.198 ms (1.153–1.252 y 1.141–1.232).
En 3,65 s con cambios de cotización simulados, cada paquete hizo dos
lecturas de cotizaciones y cuatro de contexto. Las medianas de JavaScript
fueron 305,5 y 309,5 ms, y las del hilo principal, 471,5 y 546 ms. Los
rangos se superpusieron y la muestra es inconclusa para tiempo de CPU.

Para el orden inicial del Monitor se alternaron tres corridas por paquete
con 22 pares ficticios, tema oscuro, CPU a 4× y caché deshabilitada en el perfil
compartido. Las medianas base y candidata fueron 471 y 494 ms hasta el ticket,
1.681 y 1.798 ms hasta ver la variación de los 22 pares, y 575 y 527 ms hasta
mostrar un orden ascendente elegido. Los rangos se superpusieron en los tres casos.
Con el panel cerrado hubo cero lecturas en ambos paquetes. En 3,65 s con el
Monitor visible, ambos hicieron dos lecturas medianas de cotizaciones
(1–2 en la base y 2 en el candidato). Las medianas de JavaScript fueron
685 y 860 ms (371–774 y 640–903), y las del hilo principal, 900 y 1.156 ms
(590–1.127 y 863–1.243). La base conserva las filas en orden manual,
mientras que el orden inicial nuevo puede reubicarlas al cambiar la
variación. El candidato reutiliza el cálculo que muestra cada fila para
ordenarla. La muestra no aísla cuánto del tiempo corresponde al reordenamiento.

Para los ajustes locales de widgets se comparó `ed5e464` con el candidato en el
fixture oscuro, con un gráfico y una calculadora, Chrome compartido, CPU 4×,
caché HTTP desactivada y tres pasadas alternadas por build. La mediana desde
navegación hasta que ambos controles estuvieron disponibles pasó de 687 a 577 ms
(574–1.410 y 550–864 ms). Desde la acción hasta el cambio en el DOM, la mediana
del rango pasó de 9,7 a 11,8 ms y la de la cantidad de 5,6 a 6,9 ms. Los rangos
fueron 4,1–15,0 y 4,4–27,1 ms para el gráfico, y 2,5–8,8 y 4,5–10,8 ms para
la calculadora. El fixture ejecuta el guardado simulado en el hilo de la página.

En ventanas de reposo de 2,4 s con los widgets visibles, ambos builds hicieron
tres lecturas de mercado medianas. Las medianas de JavaScript fueron 26,2 y
34,0 ms y las del hilo principal, 55,5 y 52,4 ms. Los rangos se superpusieron y
la muestra fue inconclusa sobre el costo de CPU. La configuración agrega una
lectura al montar cada widget y una escritura por interacción con un control
guardado, sin sumar lecturas a los ciclos de cotización.

Para los enlaces directos y el login se comparó `ac0efcc` con la primera
corrección `d80bf0a` en Chrome compartido, con el fixture local, CPU 4× y caché HTTP
desactivada. En seis pasadas por paquete, la mediana hasta el acceso lateral
pasó de 986 a 944 ms (871–1.251 y 431–1.158 ms), y hasta el primer preset
de 949,5 a 911,5 ms (852–1.213 y 395–1.106 ms). Del clic en el ticket a la
primera apertura de Cantidades rápidas pasó de 445 a 401,5 ms (399–483 y
373–443 ms). Los rangos se superponen en las tres mediciones. El JavaScript
decodificado hasta el arranque pasó de 379.199 a 379.605 bytes. En una
ventana de reposo de 1,2 s por paquete, con el panel cerrado, se midieron
cero solicitudes adicionales y 2 y 0 ms de JavaScript, respectivamente.
La detección del login usa el observador de estructura existente.

Para el ratio actual de la calculadora, se comparó `ac0efcc` con el candidato
antes del ajuste final de la etiqueta de compra. Se alternaron tres pasadas
por build en el fixture oscuro con ALUA/TXAR, CPU 4× y caché desactivada. El
tiempo hasta obtener la cantidad tras cargar el dashboard y completar el campo
pasó de 679 ms (503–804) a 780 ms (745–1.907). En ventanas de 4,65 s con el widget
visible y cotizaciones simuladas, ambos builds hicieron tres lecturas medianas
(3 en la base, 2–3 en el candidato). Las medianas de JavaScript fueron 53,83 y
54,92 ms y las del hilo principal fueron 141,52 y 136,43 ms. Los rangos se
superpusieron y varió la cantidad de ticks entre pasadas. La muestra es
inconclusa sobre latencia y tiempo de CPU. `ratio-quantity` comprobó que al
ocultar la calculadora cesan las lecturas y que al mostrarla recupera precios
vigentes. El ratio reutiliza la cotización que ya recibe el widget.

Para la botonera se comparó el build con los desplegables contra el build con
botones. Se alternaron tres pasadas por build en el fixture oscuro con ALUA/TXAR
y CPU 4×. En ventanas de 3,35 s con cotizaciones simuladas, ambos hicieron dos
lecturas por pasada. Las medianas de JavaScript fueron 25,67 y 25,65 ms y las del
hilo principal 123,27 y 124,07 ms. En 18 cambios por control y build, la mediana
hasta actualizar el DOM pasó de 6,6 a 8,5 ms para la fuente y de 7,8 a 9,6 ms para
el ticker, con rangos superpuestos. El arranque y el reposo con el widget oculto
conservan los mismos disparadores de carga y sondeo.

Para **Copias en Chrome**, se comparó `923e842` con el cambio en el mismo fixture
oscuro, con CPU 4× y caché desactivada. En seis arranques por build, los bytes
de JavaScript hasta que el ticket estuvo listo pasaron de 378.300 a 378.246.
Las medianas del mismo paso fueron 1.346,5 y 1.265,5 ms, con rangos superpuestos.
En tres primeras aperturas por build, las medianas fueron 28 y 37 ms para
**General** (24–30 y 25–45), 515 y 551 ms para **Cantidades rápidas**
(481–525 y 426–579), y 640 y 495 ms para **Ratios** (599–729 y 494–593).
La muestra de aperturas es reducida. `tool-loading` confirmó que el ticket,
Cantidades rápidas y Ratios conservan la carga diferida de las copias. General
carga la interfaz al entrar y espera una acción del usuario para pedir el
contexto de Matriz o cargar Chrome Sync. El lector que prepara la copia se
libera al confirmar, cancelar o salir de General.

El ajuste posterior de contraste agrega estilos y trazos estáticos. Frente
al paquete anterior, el CSS compartido creció 206 bytes comprimidos y el
JavaScript compartido 64 bytes. `tool-loading` conservó los resultados de
carga diferida. La revisión de código cubrió el arranque, el reposo y la
interacción de los botones de copia.

La copia de operaciones abiertas agrega un control en el módulo diferido de
**General**. La revisión de código confirmó que el lector de Matriz y la
lectura del registro local solo se activan al preparar la acción. El acceso
a Chrome Sync empieza al confirmar, sin sondeo. En ambos temas,
`tool-loading` verificó que abrir los bloques queda libre de esas lecturas
y que cancelar una preparación deja sin cargar el módulo de Sync y el
panel de Ratios.

Para las etiquetas de desvío del histórico diario se compararon seis aperturas
de MEP AL30 por build contra `e339e6f`, con el mismo fixture y CPU limitada a
4×. Con las correcciones de la revisión, del clic al trazado de las bandas
la mediana pasó de 88 a 81 ms (46–178 y 45–167 ms). En 120 movimientos
de teclado por build con bandas móviles, la mediana hasta actualizar la
fecha pasó de 3,60 a 4,75 ms (1,8–12,9 y 1,2–14,7 ms). La dispersión
de ambas mediciones no permite atribuir una diferencia al cambio. En el
widget, una ventana de reposo de 2,25 s por estado y build registró cero
lecturas de histórico adicionales con el gráfico abierto o cerrado.

El redondeo por magnitud se comparó contra `df3a06f` con el mismo fixture y
CPU limitada a 4×. En seis aperturas por build, la mediana hasta el trazado
de las bandas pasó de 161 a 90 ms (79–194 y 70–169 ms). En 120 movimientos
de teclado por build, la mediana hasta actualizar la fecha pasó de 5,1 a
4,7 ms. Las mediciones se solapan. El gráfico del widget registró cero
lecturas de histórico en 2,25 s con el gráfico abierto y luego cerrado.

Para el objetivo de ratio mensual se comparó `a1084ae` con el candidato en
Chrome compartido, con MEP AL30 simulado, CPU limitada a 4× y caché HTTP
desactivada. Se hicieron tres aperturas por build sin abrir el histórico
mensual y tres después de abrirlo. Sin histórico precargado, la mediana
hasta mostrar el formulario pasó de 80 a 75 ms (70–84 y 8–81 ms). Hasta
completar el objetivo pasó de 80 a 214 ms (70–84 y 31–248 ms), con dos
lecturas nativas adicionales, una por pata. Con el histórico precargado,
el objetivo pasó de 68 a 248 ms (60–75 y 169–280 ms) y el lector reutilizó
ambas series, con cero lecturas nativas adicionales. En una ventana de
reposo de 1,25 s con el formulario abierto hubo cero lecturas de histórico
en ambos builds. La lectura nueva se inicia desde la apertura de un ratio A/B.

Para la hora del último valor se comparó `7581c02` con el candidato en Chrome
vía Playwright MCP, con CPU limitada a 4×, caché HTTP desactivada y 12 pares
simulados en un catálogo de 10.000 instrumentos con hora de última operación.
En dos pasadas por build, alternando el orden, cada pasada tuvo cuatro rondas
y 48 tópicos de suscripción. La mediana de la lectura de cotizaciones pasó de
9,8 a 11,9 ms (4,9–15,5 y 4,5–19,3 ms). El JavaScript por pasada abarcó
1.194–1.257 y 1.101–1.271 ms, y el hilo principal 2.681–2.701 y 2.691–2.783 ms.
Los rangos se solapan. La revisión de código comprobó que guardar la hora sucede en la
lectura existente y que el arranque con el Monitor cerrado conserva la
carga diferida del lector.

Para reproducir el costo en reposo de Ratios y del ticket, levantá `tools/preview-free.mjs` con el build de cada revisión en puertos loopback distintos. En `browser_run_code_unsafe` del MCP compartido, envolvé el contenido de `tools/qa/measure-ratios-idle.playwright.js` como `async page => (<contenido>)(page, { before, after })`, usando las dos URLs completas de `/fixture?scenario=regression` como valores de `before` y `after`. El script cuenta trabajo de la extensión y mide el hilo principal con 12 widgets simulados.

Para medir la carga inicial de las herramientas, usá el mismo envoltorio con `tools/qa/measure-tools-startup.playwright.js`. El script alterna ambos builds en una sola pestaña con caché desactivada y registra por separado el primer preset habilitado y el acceso a Configuración. Mide los recursos de arranque y hace tres primeras aperturas de cada herramienta por build. Cada apertura parte de una navegación nueva y se mide en la página, desde el clic hasta que aparecen los datos o el primer control habilitado. El fixture sirve el paquete por HTTP en loopback y usa datos simulados.

Para medir solo el ticket y la primera apertura del editor desde el ticket, pasá además `only: "presets"`. Esa variante toma seis muestras de arranque y seis de primera apertura por build, con CPU limitada a 4×.

El grupo `tool-loading` comprueba en los dos temas que el ticket y su acceso a Cantidades rápidas quedan disponibles antes de pedir las herramientas. Cubre la primera visita al editor y al simulador, el borrador al cambiar de pestaña y el uso del ticket después de un fallo de descarga. También verifica que los controles de copia queden fuera del arranque y que Chrome Sync se cargue al confirmar una acción de copia.

El grupo `widget-startup` mide cuándo aparecen los widgets guardados de Ratios y Dólar intradiario si el tablero tarda en iniciar o si su configuración llega después de su ID. También comprueba que el reintento rápido venza, que un espacio guardado recortado no mantenga la lectura activa y que las lecturas se detengan al ocultar los widgets o pasar a un tablero sin ellos.

El grupo `intraday-quotes` cuenta las lecturas de cotización de cuatro gráficos idénticos. Comprueba que compartan una lectura por ronda y que mostrar un gráfico no adelante una ronda existente. Si se ocultan todos, el lector deja de consultar y la reapertura usa una cotización vigente aunque la respuesta anterior siga pendiente. También comprueba que todos los gráficos restaurados reciban la primera cotización de su grupo y que cambiar un par conserve los datos de los demás. En ambos temas reproduce un corte de MEP AL30 y verifica que el mismo gráfico recupere el intervalo con una lectura histórica acotada por pata. Las pruebas del componente cubren también el último intervalo cerrado con una sola pata visible, el histórico que llega tarde y las consultas espaciadas a huecos separados.

El 18 de diciembre de 2026, seis aperturas del popup BMA/GGAL por build en
Chrome compartido, con CPU limitada a 4× y series simuladas, dieron una mediana
de 268 ms (211–291) en la base `528a3ea` y 222 ms (205–321) en el candidato.
Se midió desde el clic hasta el gráfico con el histórico cargado. La comparación
de latencia es inconclusa por la dispersión. El rango de lectura pasó de 7 a 11
días calendario, de unas 3.578 a 6.698 barras en ese escenario. En ambos builds
la apertura hizo un pedido de histórico con una lectura por pata. En una muestra
por build hubo una consulta de cotización adicional en los 2,45 s posteriores
a la carga y ninguna en los 2,45 s posteriores al cierre. Cambiar el rango
reutiliza el histórico, como verifica el grupo `intraday`.

### P/L de hoy

Prioridad de las ejecuciones de la rueda (21/12/2026). En el perfil compartido
con CPU 4×, se comparó el modelo de `7581c02` con el candidato en 11 corridas
por versión, con 120 líneas y 14.400 ejecuciones simuladas. Las medianas de
clasificación pasaron de 9,3 a 10,8 ms (4,6–17 y 5,6–22,4 ms). Con la valuación,
pasaron de 13,3 a 16,5 ms (8,1–23,6 y 8,2–29 ms). Los rangos se superponen.
La medición corresponde al cálculo en memoria. La regresión del paquete
comprueba que la herramienta cerrada no consulta la cuenta y que la llegada de
una cotización revalúa el pendiente sin volver a leer ejecuciones ni tenencias.

Activación al abrir el gráfico (21/12/2026). En el perfil compartido, CPU
4× y caché desactivada, se midieron tres navegaciones por versión en el
mismo gráfico simulado de BMA CI. Desde la navegación hasta el resultado,
la mediana con `c0cd366` y un clic simulado inmediato fue de 2.075 ms
(1.867–2.119). Con activación automática fue de 1.808 ms (1.229–1.893).
Los rangos se superponen. El ensayo simula la autorización de la pestaña
y no mide la red de Matriz ni el tiempo de reacción del usuario. En ambos
casos hubo cero lecturas del reporte al aparecer la barra y una al mostrar
el resultado, sin repetición en los siguientes 4,25 s. La apertura automática
comprueba la vinculación al gráfico cada segundo durante el arranque,
sin iniciar el lector de ejecuciones durante la espera. Después usa el mismo
ciclo que la apertura manual.

Con la base actualizada a `95322f2`, se demoró el gráfico simulado durante
3,3 s desde la primera comprobación, en tres corridas por versión a CPU 4×
sin caché. La base con clic inmediato hizo dos comprobaciones y una lectura
del reporte durante la espera. El candidato hizo tres comprobaciones y
ninguna lectura hasta identificar el instrumento. Ambos terminaron con una
lectura. Las medianas durante la espera pasaron de 8,5 a 11,2 ms de JavaScript
(6–9,9 y 8,7–22,5) y de 26,7 a 30,8 ms del hilo principal (22,6–28,8 y
28,5–49,2). La comprobación adicional reduce la espera entre intentos
durante el arranque y se detiene al confirmar el gráfico, al ocultarlo o
al vencer el plazo. La mediana hasta el resultado fue 5.556 ms en la base
y 5.029 ms en el candidato. Estos tiempos incluyen la demora simulada.

Accesos al gráfico (21/12/2026). Con CPU 4×, caché desactivada y tres
aperturas por build en el perfil compartido, el tiempo desde el clic hasta
la grilla en oscuro pasó de 476,6 ms de mediana en `ac0efcc` (460,7–504,5)
a 458,6 ms con los enlaces (441,1–470,2). Fixture de tres tickers y cuatro
instrumentos. Los rangos se superponen. En ambos casos hubo cero consultas de
ejecuciones y saldos antes de abrir el panel y una de cada tipo al abrirlo.
Los enlaces son parte de la grilla y no agregan temporizadores ni suscripciones.

Comparación contra `db51006` con CPU 4× y el mismo fixture de dos especies y
35 ejecuciones, en tres corridas por build y una pestaña. La mediana desde el
clic hasta la grilla fue de 210,1 a 176,0 ms, con rangos de 205,4 a 260,0 ms y
de 163,3 a 210,3 ms respectivamente.

Durante 2,2 s con P/L cerrado, ambos builds hicieron cero lecturas de
ejecuciones o posiciones y cero suscripciones de P/L. Las medianas globales de
JavaScript y del hilo principal fueron de 152,59 a 146,10 ms y de 279,79 a
249,87 ms. Con P/L abierto y cotizaciones estables, durante 4,2 s, las medianas
fueron de 8,25 a 19,58 ms de JavaScript y de 73,20 a 95,94 ms de hilo principal.
Cada build leyó ejecuciones y posiciones una vez. El candidato suscribió dos
líneas de mercado en un lote y agregó una verificación inicial para tomar las
cotizaciones. Las siguientes lecturas de precios usan el ciclo de verificación
de contexto existente.

### Fuente de griegas en la cadena

Comparación inicial del 17 de diciembre de 2026 entre los builds de `d2c5985`
y `4e4b0a2`, con CPU 4× en el perfil compartido. El fixture tenía 100 series, con
las mismas columnas en los tres modos. Se alternaron tres corridas por modo.
Las ventanas activas duraron entre 3,45 y 3,81 s.

| Build y fuente | JavaScript, mediana (rango) en ms | Hilo principal, mediana (rango) en ms | Lecturas de mercado en Armado |
| --- | ---: | ---: | ---: |
| Base | 1.551 (1.275–1.820) | 1.774 (1.437–1.949) | 5–6 |
| Candidato, Teórico BSM | 1.692 (1.279–1.804) | 1.966 (1.419–1.975) | 5–6 |
| Candidato, Matriz | 1.348 (1.229–1.786) | 1.512 (1.359–1.932) | 5–7 |

Todas las corridas registraron cero lecturas de catálogo y mercado con
Análisis abierto después de salir de Armado. En el candidato, solo la fuente
Matriz pidió los tres campos extra en las lecturas existentes. El módulo
diferido del simulador pasó de 52,12 a 52,59 kB gzip. La variación entre corridas
y entre ventanas de sondeo hace inconclusa la diferencia de CPU. El fixture
mide el trabajo de la extensión con datos simulados.

La revisión posterior comparó `4e4b0a2` con `c7888d8` en el mismo perfil con
CPU 4× y 100 series simuladas. En tres corridas por build y configuración,
Cotizaciones conservó cinco lotes por ronda. Con las tres griegas ocultas,
los lotes que pedían campos nativos bajaron de cinco a cero. Con las columnas
visibles se dejaron de transportar 50 objetos vacíos por ronda. Las medianas
de JavaScript con columnas visibles fueron 1.246 y 1.232 ms, y con las columnas
ocultas, 1.229 y 924 ms. Los rangos se solapan.

En el build integrado de `9166463`, una lectura de 14 series y el subyacente
pidió las griegas con Theta visible en Cotizaciones. Conservó los mismos
15 instrumentos sin pedir las griegas al ocultar las tres columnas o al abrir
Posición actual. Volvió a pedirlas al regresar a Cotizaciones con Theta visible.

### Préstamo de valores en Ratios

Validación del 7 de diciembre de 2026 sobre el bundle candidato y el perfil compartido con fixture local.

| Tema | Resultado |
| --- | --- |
| Claro | 3 casos aprobados. Activación por teclado, contraste, fecha inválida para 24 h, persistencia, cambio de tasa y precio base, y cierres parcial y total. |
| Oscuro | 3 casos aprobados con el mismo recorrido. |

- Reposo contra `1f460ac`, con CPU 4× y 12 widgets simulados. Medianas de tres corridas por build, 2.250 → 2.261 ms de trabajo del hilo principal y 351 → 338 ms de JavaScript. En ambos builds se contaron 109 búsquedas del ticket, sin lecturas de Ratios ni escaneos de widgets durante la ventana medida.
- El archivo de entrada mantuvo su tamaño de 14,59 kB gzip. El módulo diferido de Ratios pasó de 38,23 a 39,80 kB gzip.
- Cálculo aislado en Node con 50 operaciones y 20 cierres parciales por operación, con préstamo activo en el candidato. Medianas de siete corridas, 0,79 → 6,30 ms en la primera evaluación del registro y 0,108 → 0,404 ms por evaluación posterior. Las evaluaciones posteriores reutilizan las fechas de cierre.
- La medición de la grilla activa en el navegador quedó inconclusa porque no se pudo cargar el registro sintético de 50 operaciones en el tiempo de espera. El caso de ambos temas sí recorrió el guardado, la recarga y los cierres desde la interfaz.

El 17 de diciembre de 2026, `ratio-loan` aprobó las cinco comprobaciones en cada tema con el bundle candidato y el fixture local. El importe negativo en rojo tuvo un contraste de 6,36:1 en claro y 7,21:1 en oscuro. El plazo y el importe entraron en la tarjeta a 420 px en ambos temas. El plazo se mantuvo en 3 días tras el cierre parcial y mostró 2 días tras el cierre total retroactivo.

Con CPU limitada a 4×, alternar el detalle de dos operaciones sintéticas con préstamo dio una mediana de 33,3 ms en `db51006` y 28,0 ms en el candidato, desde el clic hasta la actualización del DOM. Las medianas de tres tandas de 20 alternancias abarcaron 16,4–33,5 ms y 25,0–31,1 ms, respectivamente. Los rangos se solapan. La revisión de arranque y reposo confirmó que el detalle agrega un cálculo local de días y reutiliza las lecturas y actualizaciones de Ratios. El módulo diferido pasó de 41,74 a 41,83 kB gzip.

El 21 de diciembre de 2026, el caso de préstamo automático aprobó seis comprobaciones en claro y seis en oscuro con datos sintéticos. Una apertura del viernes mostró directamente el préstamo al 2% TNA desde el lunes y lo descontó del P&L. Se comprobó la edición por teclado, la persistencia después de recargar, la eliminación de la estimación y el costo de los cierres retroactivos.

El build después de la revisión aprobó siete comprobaciones en claro y siete en oscuro. Incluyó la apertura de una operación guardada fuera del calendario, con fecha por confirmar y sin intereses hasta que el usuario la indique. La prueba unitaria de reapertura verificó que revertir un cierre reactiva el cálculo automático y conserva el ajuste manual cuando lo hay.

Para el préstamo automático, se comparó `ed5e464` con el candidato en Chrome compartido, CPU 4× y caché HTTP desactivada. Con tres muestras por build, la mediana hasta el enlace Configuración fue de 450 a 418 ms (rangos 416–906 y 385–909 ms). El trabajo del hilo principal en ventanas de 2 s con Ratios cerrado fue de 35,7 a 29,2 ms (18,4–66,7 y 27,2–88,8 ms). Abrir el registro de 50 operaciones desde el Monitor tomó 1.263 y 1.288 ms (1.116–1.379 y 933–1.485 ms). En 16 alternancias de detalle, la actualización del DOM tomó 269 y 218 ms de mediana (93–394 y 142–411 ms). Los rangos se solapan en las cuatro mediciones.

En el cálculo aislado de 50 operaciones con 20 cierres parciales cada una, el primer cálculo de P&L pasó de 0,08 a 3,93 ms de mediana en nueve corridas. Las reevaluaciones pasaron de 0,05 a 0,16 ms por registro. El costo adicional corresponde al cálculo local del préstamo, que reutiliza las fechas de cierre. La estimación usa el calendario incluido en la extensión. Fuera de su cobertura, el formulario pide confirmar la fecha de inicio para aplicar el préstamo. [Calendario de BYMA](https://www.byma.com.ar/mercado/calendario-bursatil)

## Cobertura automática y comprobaciones humanas

| Casos de la guía | Grupo de navegador | Cobertura reproducible |
| --- | --- | --- |
| SM-01–SM-01f | `opening` | Apertura y cierre, enlaces directos en ambos modos, historial, ruta y parámetros de Matriz, y regreso del foco al acceso correspondiente. Incluye reescrituras repetidas del gráfico. |
| SM-02, SM-03, SM-02-shortcut, RG-01 | `presets` | RAW válido/inválido, guardado/recarga, modo Sumar por preset, expansión con parcial fijo o aleatorio, limpieza de parciales visibles y ocultos con Mostrar todo, último preset, Limpiar, reemplazo de formulario y foco tras cotización. El engranaje abre la configuración que usa el ticket, conserva el borrador y devuelve el foco al cerrar. |
| AC-01–AC-08 | `autocomplete` | Default apagado, presets manuales, elección exacta por ticker/plazos, persistencia, ajuste global ausente y clave antigua ignorada, preferencias por instrumento conservadas al guardar presets, eventos externos, errores/reintentos, guardados demorados, remount, teclado y geometría a 1024/1440/1920. |
| SM-11, SM-11-labels, SM-11-column, SM-11-menu, SM-11-long-labels, SM-11-autocomplete, SM-11-empty | `mini-layout` | Los presets usan las filas disponibles a la izquierda de las acciones, sin scroll en el mini formulario. Los que no entran y los de etiqueta larga se leen completos en el menú. El menú alinea su borde izquierdo con el botón «…» y usa el derecho cuando falta espacio. Sigue al botón al redimensionar. Autocompletar ocupa su propia fila arriba cuando los controles no entran juntos y hay altura disponible. Si cambia la distribución, se mantienen el foco y el estado de guardado de Autocompletar. Verifica la altura nativa y la posición estable de las acciones al cambiar de instrumento y con el ticket vacío. |
| TP-01–TP-13 | `ticket-position` | Tenencia y proyecciones CI/24 h, contraste de compra y venta, cruz alineada y ojo dentro de Cantidad sin tapar el número ni desplazar las flechas de Monto. Foco por teclado, cantidad conservada, suspensión de consultas y persistencia tras recargar. Consulta pendiente, error, demora, garantía, garantía sin verificar y tenencia cero. Carga disponible con un cálculo del día de más de cinco minutos y su hora en el tooltip. |
| TP-14 | `ticket-position` | En **General**, contraste de **Mostrar proyección de tenencia** y de la tabla reducida. Apagado de las columnas proyectadas, tenencia y botón Usar disponibles, cantidad conservada, persistencia al recargar y reactivación. |
| TP-15 | `ticket-position` | Pausa cuando la pestaña queda oculta, lectura del instrumento vigente al volver y cantidad conservada. |
| TP-16 | `ticket-position` | Retiro de los controles de tenencia al perder la identidad del Mini Order Form y montaje al recuperarla, con la cantidad conservada. |
| SM-04 | `quotes` | Calls/puts, selección y deselección, último operado como respaldo, prima ausente y bloqueo de precarga sin punta. |
| SM-04-drag | `quotes` | Arrastre nativo en ambos sentidos, nueva prima y VI, origen cruzado, Escape y rechazo de destinos ocupados, sin punta o de otro tipo o lado. |
| SM-04-reconnect | `quotes` | Profundidad oculta tras dos reconexiones y recuperación con una secuencia nueva. |
| SM-05 | `columns` | Ocultar/mostrar/reordenar, persistencia, encabezados simétricos y columnas fijas. Extrínseco Bid/Ask: selección e intercambio, calls/puts ATM/ITM/OTM, puntas independientes, ceros/negativos, VI ausente, precio/tamaño inválidos y desconexión/recuperación. |
| SM-05-greeks | `columns`, `theme-controls` | Fuente teórica predeterminada, activación por teclado, persistencia, actualización nativa, cero con signo y faltantes por campo. Con tasa manual elegida al inicio, comprueba las tres griegas al volver a Teórico BSM, además del resultado de Análisis, el foco durante el guardado y el contraste. |
| SM-06 | `tooltip` | VI y griegas, ausencia de VI, Escape y clic exterior. |
| SM-07, RG-08 | `analysis` | Vistas compartidas, 25 escenarios, vencimiento, zoom/Ajustar y cambio entre tasa automática/manual. Los tests de caución también cubren vencimiento y ausencia de referencia. |
| SM-08 | `position` | Importación, primas desconocidas y conservación de ajustes al alternar vistas. |
| SM-09, SM-09-formats, SM-09-format-storage | `operations` | Lectura y copia de ejecuciones ficticias; las cuatro combinaciones independientes de fecha/números se comprueban en ambas grillas, el vencimiento del encabezado y el texto copiado de Calls/Puts/ambos. Conservación de la preferencia anterior y persistencia tras recargar. |
| SM-10 | `preload` | Precarga ASK/BID con cantidad elegida y precio editado por pata; ticket ficticio limpiado. |
| RG-02, RG-03, RG-09 | `baseline` | 24 variantes y 10 comprobaciones de cantidades, strikes, precios, gráficos, VI y desconexión/libro cruzado. |
| RG-02 | `limits` | Coincidencia de patas entre previsualización/armado y límites de cantidad/strikes. |
| RG-03 | `editing` | VI por pata modifica el teórico y conserva prima, cantidad y resultado al vencimiento; quitar pata. |
| RG-04 | `oracle` | Resultados independientes de call manual comprada/vendida a precios 90/100/110. |
| RG-05 | `accounting` | Primas, gastos, realizado, nominales/costo, recarga y persistencia; totales y exclusión/inclusión de posición. |
| RG-06 | `scope` | Cambios de cantidad/sentido, separación entre cuentas y entre vencimientos. |
| RG-07 | `roll` | Rolado comprado/vendido, contratos financiables, gastos y falta de liquidez. |
| SM-08, SM-09 | `reader-errors` | Reportes vacíos/fallidos, errores sin datos privados, cambio de cuenta y recuperación. |
| RG-10 | `layout` | Geometría a 1024/1920, scroll, controles, teclado y devolución de foco. |
| TH-01–TH-09, TH-15 | `theme-controls` | Contraste de presets en reposo y al pasar el mouse, mini formulario, Configuración, editor de presets, simulador, ejecuciones y Opciones independiente. Ratios comienza con su navegación y muestra un solo título en el panel independiente y en la página de Opciones. Se comprueba el contraste de los títulos y del paso Monitor seleccionado. |
| TH-10–TH-14, TH-16–TH-24 | `theme-widgets` | Contraste del widget Ratios y del Book intradiario, icono del encabezado, ubicación del gráfico, ancho reducido y redimensionamiento del widget. |
| TH-25–TH-30 | `theme-controls` | Contraste de la preferencia, su error, los iconos de la barra y la pestaña Cantidades rápidas en Configuración. Apertura de cada herramienta, devolución del foco, persistencia y regreso al menú agrupado. |
| TH-31 | `theme-controls` | Engranaje de columnas a la izquierda de Par A/B, contraste del icono y del menú, y contraste de Agregar ratio y su diálogo. |
| TH-32 | `theme-controls` | Contraste de los iconos de navegación de Ratios en reposo y seleccionados, activación por teclado y ajuste con las etiquetas a 420 px. |
| TH-33 | `theme-widgets` | Texto exacto y capitalización de los tres rótulos de Ratios del menú Nuevo widget. |
| TH-34 | `theme-controls` | Ajuste general de Cantidades rápidas en la pestaña **General**, contigua a **Cantidades rápidas**. Contraste, teclado, error de guardado, ticket sin controles ni Autocompletar al apagar, persistencia y recuperación de las preferencias por instrumento. |
| TH-35 | `theme-controls` | Papelera junto al ticker seleccionado en Cantidades rápidas. Contraste normal y al pasar el puntero, etiqueta accesible, foco de teclado y descarte de la eliminación. |
| TH-36 | `theme-controls` | Paleta y contraste de cada trazo en el menú y la barra lateral. Incluye el Butterfly activo al abrir Operaciones desde el simulador, la pestaña Operaciones seleccionada y las acciones de copiar y actualizar del reporte. |
| TH-37 | `theme-controls` | Contraste de los iconos al seleccionar Cotizaciones, Posición actual y Análisis, cerrar el selector de estrategias y editar o confirmar un preset. |
| TH-38 | `theme-widgets` | Contraste de los iconos de agregar, editar, invertir y cerrar en Ratios, del engranaje de columnas en reposo y al pasar el puntero, y del cierre del aviso del gráfico. |
| TH-39 | `a3500-options` | Opciones abre en claro y oscuro sin el control de autorización del BCRA. |
| TH-40–TH-43 | `theme-controls` | Controles de copia de Chrome, apertura por teclado, aviso cuando falta una copia, cancelación, recuperación del formato de fecha y restauración del orden manual, grupos y pertenencia de los pares del Monitor. Chrome Sync está simulado en el fixture. |
| TH-44 | `theme-controls` | Copia de operaciones abiertas con cierre parcial, conservación de registros locales, error ante una revisión concurrente, recuperación repetida y contraste de los controles y mensajes. |
| TH-45 | `theme-controls` | Contraste del aviso si falla el guardado del orden del Monitor y recuperación del orden anterior. |
| Cadena de opciones | `options-grid` | Densidad, geometría y scroll mientras cargan las cotizaciones. |
| Ratios | `ratio-operations`, `ratios-widget`, `ratio-quantity`, `ratio-history`, `ratio-chart`, `ratio-futures`, `intraday` | Recorridos dedicados en ambos temas. `ratio-quantity` cubre los dos sentidos, la elección de precios por pata, factores, lotes, desconexión, foco y contraste. `ratio-operations` verifica los niveles de encabezado en la apertura, el detalle, el cierre, el historial y el diálogo de eliminación. Comprueba la ubicación de las acciones de apertura con y sin C y las acciones de edición a 420, 1024 y 1440 px con moneda común o monedas distintas. También cubre el contraste del foco por teclado, el guardado y la cancelación. El histórico cubre el Monitor y el botón **1D** del widget, la fuente A 3500, los huecos, la selección, los rangos, las bandas y la recuperación sin datos. |
| Préstamo de valores en Ratios | `ratio-loan` | En ambos temas, comprobar el 2% TNA automático desde el siguiente día hábil, abrir la edición con teclado, validar la fecha de inicio, cambiar la TNA y el precio base, y recargar después de quitar la estimación. Registrar cierres parcial y total retroactivos y comprobar los días, el importe negativo y su contraste. |
| Registro de Ratios | `ratio-register` | En dos pestañas, un cierre confirmado prevalece sobre una lectura inicial demorada y un aviso encolado anterior. Al cambiar de cuenta con una lectura pendiente y volver, cada vista conserva su registro vigente. |

Quedan como comprobaciones humanas de integración, no como pasos repetidos sobre
la fixture:

1. **Instalación y Matriz real:** verificar la versión/ID cargados y recorrer
   apertura, un preset, foco de cotización y una precarga sin confirmar. Esto
   detecta cambios en el DOM de Matriz que la fixture no puede anticipar.
2. **Datos reales:** con sesión/2FA cuando corresponda y durante rueda, contrastar
   instrumento, plazo, puntas/VI/tasa, tenencia y ejecuciones contra Matriz. No
   editar primas personales para fabricar pruebas ni confirmar órdenes.
3. **Inspección visual:** legibilidad, recortes, tooltips y gráficos en claro y
   oscuro con el zoom de Windows y densidad de datos reales utilizados. La geometría automática
   no reemplaza ese juicio visual ni una revisión con lector de pantalla.

Repetir la integración cuando el PR afecte los adaptadores, la instalación o esos
flujos. Para cambios internos cubiertos, adjuntar el reporte automático y explicar
si no corresponde repetir integración. Los casos detallados debajo siguen siendo
el procedimiento de referencia y permiten contrastar manualmente un fallo.

Ejecutar el smoke antes de cada PR que cambie comportamiento y la regresión
completa antes de publicar una versión. Repetir los casos afectados sobre el
commit final si cambia el código después de probar. Una pasada no garantiza
ausencia de errores: registrar también los casos bloqueados y no ejecutados.

## Preparación y seguridad

1. Registrar commit, versión, fecha y zona horaria, navegador, entorno y estado
   del mercado en una copia de [la plantilla](qa/run-template.md).
2. Ejecutar `npm ci --ignore-scripts --no-audit`, `npm run security:check`,
   `npm test`, `npm run package:free` y `npm audit --audit-level=moderate`.
3. Extraer `releases/chuchotriz-free-<versión>.zip` en una carpeta estable.
   En `chrome://extensions`, cargarla sin empaquetar o actualizar el contenido
   de la instalación existente y pulsar Recargar. Respaldar antes esa carpeta;
   conservar su ruta e ID conserva la asociación con las preferencias locales.
   Verificar versión, una sola instancia habilitada y recargar Matriz.
4. Usar el perfil compartido ChuchoTriz y comprobar que la sesión esté iniciada.
   No exportar cookies, tokens, cuentas, saldos ni posiciones a los reportes.
   Guardar capturas privadas fuera de Git o enmascararlas antes de revisarlas.
5. Tomar nota de preferencias a modificar y restaurarlas al terminar. No limpiar
   ni sobrescribir primas/costos personales para fabricar datos de prueba:
   usar la fixture para casos de posición editables y cambios de cuenta sintéticos.
6. **No enviar, modificar ni cancelar órdenes reales.** Cargar Op. solo debe
   completar el formulario. No pulsar Comprar/Vender/Confirmar del ticket nativo
   ni sus atajos. Limpiar la precarga al terminar. La ejecución real requiere
   otra validación y confirmación humana explícita.

Estados: **PASS**, **FAIL**, **BLOCKED** (falta un requisito), **NOT RUN**.
Anotar entorno y evidencia por caso; un PASS sintético no acredita integración
con broker. Un caso sin posiciones o cotizaciones no cuenta como aprobado.

## Smoke (15–25 minutos)

| ID | Pasos | Resultado esperado |
| --- | --- | --- |
| SM-01 | Comprobar versión e ID en Extensiones, recargar Matriz y abrir/cerrar ChuchoTriz dos veces. Revisar errores de extensión y consola. | Una instancia; panel abre y cierra sin error atribuible a ChuchoTriz. |
| SM-02 | En Cantidades rápidas revisar un preset existente. Volver a Matriz, seleccionar ese instrumento/plazo y pulsar un preset; cambiar instrumento y volver. Pulsar Limpiar. | Cantidad correcta para el instrumento; no mezcla presets; Limpiar no reaplica la selección anterior. No se envían órdenes. |
| SM-02-shortcut | Seleccionar un instrumento en el ticket, también uno que use una configuración compartida como AL30 con AL. Abrir el engranaje junto a Autocompletar, editar un preset, guardar y cerrar. Restaurar el preset original del mismo modo. | Abre la configuración que produce los botones del ticket. Al cerrar, el ticket muestra los botones guardados y conserva la cantidad que estaba ingresada. |
| SM-03 | Hacer clic en una cotización nativa y comprobar foco en Cantidad. Abrir/cerrar el panel lateral o navegar y volver al ticket. | Presets y foco funcionan sobre el formulario vigente, sin duplicados ni escritura sobre el formulario anterior. |
| SM-04 | Abrir simulador; elegir subyacente/vencimiento. Seleccionar ASK de call y BID de put; volver a pulsar una punta. Probar una punta sin precio. | Compra/venta y cantidades firmadas correctas; segundo clic quita la pata. Sin punta usa último o exige prima manual; nunca inventa cero. |
| SM-04-drag | Seleccionar un ASK o BID y arrastrarlo al strike central o a la misma punta de otra fila. Repetir en el otro sentido y cancelar un intento con Escape. | El destino válido se resalta. La pata conserva tipo, lado y cantidad y usa la prima y VI disponibles del destino. Al cancelar se conserva la pata de origen. |
| SM-05 | Config. de cadena: ocultar una columna, reordenarla y cambiar otra desde el encabezado. Cerrar y reabrir; restaurar preferencias. | Calls/puts reflejan el cambio, BID/ASK/VI/Strike siguen fijos y la selección persiste. |
| SM-05-greeks | En Análisis → Supuestos de valuación, elegir una tasa manual y registrar su valor. Volver a Armado en la misma pestaña. Elegir un vencimiento futuro, habilitar Gamma, Theta y Vega y probar Teórico BSM → Matriz → Teórico BSM. Probar ambos temas y volver a configurar la tasa manual si se recarga para comprobar la persistencia de la fuente. | La cadena toma las tres griegas de la fuente elegida, muestra un guion por cada valor nativo ausente y distingue el cero. Las tres griegas teóricas vuelven a mostrarse con datos válidos de spot, VI y plazo. Análisis y el detalle teórico de VI conservan sus supuestos. |
| SM-06 | Abrir VI por clic; cerrar por Escape y por clic exterior. Probar una serie con y otra sin VI. | Tooltip identifica serie y datos disponibles; ausencia de VI no produce métricas ficticias ni impide cerrar. |
| SM-07 | Con una pata válida alternar Armado/Análisis. Cambiar precio, VI y fecha; usar zoom y Ajustar. | Patas conservadas, resultados finitos cuando corresponde, máximo ilimitado explícito y gráficos consistentes. Sin datos, aviso claro. |
| SM-08 | Abrir Posición actual y consultar Info. Alternar Cotizaciones y el check de incluir posición. | Estado de lectura claro; no mezcla ajustes con primas históricas; una posición vacía/fallo se distingue de una importación exitosa. |
| SM-09 | Abrir Simulador de opciones, agregar una pata y entrar en Operaciones después de Análisis. Volver a Armado y entrar otra vez en Operaciones. Revisar en claro y oscuro los controles de la barra, Actualizar desde Matriz y la copia. Usar una fecha de operación distinta del vencimiento. | El acceso lateral al simulador reúne las tres pestañas y el borrador conserva la pata. Cada entrada carga el reporte vigente y activa Agrupar por strike. Carga, vacío y error son explícitos. La copia incluye fecha de operación visible, cantidad, strike y precio. No pegar operaciones reales en Git. |
| SM-10 | Con opción ARS/24 h y prima válida, usar Cargar Op. desde una pata editada y luego desde la barra de cantidad de una punta seleccionada en la cadena (mantener el puntero sobre ella). Revisar ticket sin confirmarlo; Limpiar. | Instrumento, cantidad y precio coinciden; desde la cadena usa ASK compra/BID venta. Si falta precio, no precarga desde esa punta. Ninguna orden enviada. |

## Regresión ampliada

Usar datos ficticios para las ediciones destructivas del borrador y los cambios
de cantidad/sentido de posiciones. Para integración, repetir además las lecturas
con datos reales disponibles, sin publicar detalles de la cuenta.

| ID | Pasos | Resultado esperado |
| --- | --- | --- |
| RG-01 | Configurar presets y probar guardado, editor RAW válido/inválido y recarga. Con el panel contraído, pulsar Mostrar todo, un preset parcial y Mostrar todo de nuevo. Repetir contrayendo el panel antes del último clic. Restaurar configuración original. | Los presets válidos persisten. El parcial abre el panel y completa el campo. Mostrar todo conserva el estado del panel y quita el parcial del borrador. |
| RG-02 | Recorrer las ocho familias y sus variantes en Estrategia; Armar, subir/bajar cantidades y strikes, clic simple/doble y límites. | Previsualización y armado coinciden; proporciones y sentido se conservan; dobles clics suman diez unidades; límites no invierten posición. |
| RG-03 | Comparar Natural/Mid/Opuesto; editar cantidad/precio/VI; quitar patas y limpiar ajustes. | Primas y crédito/débito coherentes con puntas y gastos; no se pisa una prima editada con un refresco. |
| RG-04 | Ingresar manualmente una call: spot/strike 100, prima 8, cantidad +1, factor 100, gastos 0. Evaluar al vencimiento a 90/100/110; invertir a −1. | Compra: −800/−800/+200; venta: +800/+800/−200. Ganancia/pérdida ilimitada identificada según lado. |
| RG-05 | En fixture cargar posición, completar primas, gastos y realizado; incluir/excluir posición; añadir nominales y costo. Recargar tenencia y reabrir. | Totales incorporan exactamente los conceptos seleccionados; primas/costos persisten en el contexto correcto; ajustes se conservan al recargar tenencia. |
| RG-06 | Con fixture cambiar cantidad importada, luego signo, cuenta y cadena. | Cantidad cambiada exige revisar prima; signo cambiado la vacía; cuenta/cadena no hereda datos de otra. Los tests de repositorio cubren estos cambios sintéticos. |
| RG-07 | Rolar una posición comprada y una vendida; variar gastos, probar punta/tamaño faltantes y cargar propuesta. | Mismo tipo/vencimiento; compra usa BID cierre/ASK apertura y venta ASK cierre/BID apertura; respeta liquidez y cantidad financiable. Agrega dos ajustes e incluye posición, sin operar. |
| RG-08 | En Análisis revisar tasa de caución y supuestos; probar tasa manual y datos ausentes. | Fuente/plazo/fecha disponibles; usa caución BYMA ARS elegible; ausencia no se disfraza de lectura actual; tasa manual se aplica. |
| RG-09 | En fixture probar libro cruzado, VI ausente, desconexión y recuperación. | Avisos claros; sin NaN; no usa puntas inválidas; recuperación sin duplicar paneles/patas. |
| RG-10 | Probar ancho 1024 y 1920, panel lateral, scroll horizontal/vertical, teclado, Escape y foco al cerrar diálogos. | Controles accesibles, cadena/overlays alineados, sin superposición que impida operar la interfaz. |

## Recorrido sintético reproducible

Después de compilar, en una terminal PowerShell desde el checkout:

```powershell
$env:CHUCHOTRIZ_PREVIEW_PORT = '60472'
node tools/preview-free.mjs
```

Abrir `http://127.0.0.1:60472/fixture?scenario=regression` en el mismo perfil.
La fixture usa datos ficticios y el bundle de `dist`, sin conexión a broker.
Si el puerto está ocupado, elegir otro libre. Para repetir desde cero, borrar
solo el almacenamiento de ese origen local o usar un puerto nuevo; no borrar
el almacenamiento de Matriz ni el de la extensión.

El recorrido asistido ya disponible es
`tools/validate-options-simulator.playwright.js`: pasar su función al argumento
`code` de `playwright.browser_run_code_unsafe` (o su ruta absoluta a `filename`
si el checkout está dentro de las raíces admitidas por el servidor MCP).
Requiere la pestaña local seleccionada y rechaza páginas de broker. Registrar
los checks devueltos y si se usaron clics de Playwright o eventos DOM. Si falla
un selector, investigar si cambió la UI antes de atribuir un defecto al producto.
No afirmar que este recorrido cubre todos los casos anteriores: completar los
faltantes manualmente o marcarlos pendientes. Detener solo el servidor local al
terminar; mantener abierto el navegador compartido.

## Registro y criterio para PR/release

Copiar [qa/run-template.md](qa/run-template.md) a `docs/qa/<versión>-<fecha>.md`,
registrar resultados y agregar el archivo revisado a `free-files.json`.
Vincular el reporte en el PR. No adjuntar logs de Matriz sin revisar privacidad.
Los logs técnicos locales pueden guardarse en `test-results/` (ignorado por Git).

- Un FAIL reproducible atribuible al cambio bloquea su aprobación hasta corregir
  y repetir los casos afectados.
- BLOCKED/NOT RUN deben decir qué falta y cuándo se repetirán; no equivalen a PASS.
- Para una release, ejecutar todos los casos aplicables o explicitar la cobertura
  pendiente en el reporte y notas. Validar datos de mercado durante rueda cuando
  fuera de horario no sea posible; no presentar el smoke como certificación bursátil.
