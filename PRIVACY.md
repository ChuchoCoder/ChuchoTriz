# Privacidad de ChuchoTriz

Esta declaración describe la extensión ChuchoTriz.

ChuchoTriz lee el instrumento, precio y cantidad del Mini Order Form de Matriz
para mostrar presets y completar las cantidades cuando el usuario lo habilita.
Al pulsar la acción de carga del simulador, copia el instrumento, la cantidad y
el precio de la operación elegida al Mini Order Form.
Al elegir un nivel del book al preparar una apertura en **Ratios**, carga el
instrumento, el precio y la cantidad de esa pata. El usuario revisa el
formulario y confirma cualquier orden desde Matriz.

Cuando el ticket tiene un instrumento y un plazo compatibles, ChuchoTriz
consulta el reporte nativo de la cuenta seleccionada para mostrar el saldo y
los nominales que quedarían después de comprar o vender. El botón **Usar**
actualiza esa consulta y completa Cantidad. La cuenta, el reporte y el saldo
calculado se usan dentro de la página de Matriz, en memoria. Si ocultás la franja,
ChuchoTriz pausa las consultas y guarda esa preferencia en `chrome.storage.local`.

Los presets, la preferencia de autocompletar de cada instrumento y los ajustes
de **General** se guardan en `chrome.storage.local`, dentro del perfil de Chrome.
El último preset elegido por instrumento se mantiene en memoria durante la
sesión de la página.

El simulador de opciones lee el catálogo y las cotizaciones de mercado de Matriz
para mostrar calls, puts, VI y otras métricas. Al abrir el simulador o al pulsar
**Cargar posición** o **Recargar tenencia**, consulta el reporte de la cuenta
activa. El lector devuelve los
identificadores y cantidades de las opciones de la cadena elegida, los nominales
del subyacente seleccionado, las fechas de lectura y reporte y referencias opacas
para verificar el contexto y separar el guardado.
El identificador de cuenta se usa dentro de Matriz y no se copia al simulador.
Se deriva una clave opaca con una semilla aleatoria de este perfil y sitio para
separar el guardado entre cuentas. Las primas históricas, VI por pata, gastos y
realizado se guardan automáticamente en `chrome.storage.local`, junto con los
identificadores y cantidades necesarios para detectar cambios. También se guarda
el costo promedio por nominal ingresado para la tenencia informada por Matriz,
asociado a la cuenta, el subyacente y la moneda. Estos datos financieros quedan
en el perfil de Chrome. Si cambia una cantidad, el simulador pide revisar la
prima o ingresar de nuevo el costo promedio, según corresponda.
El simulador no envía operaciones. La selección de subyacente y vencimiento se guarda
localmente por sitio de Matriz. Los ajustes propuestos, sus supuestos y las
cantidades de nominales ajustadas manualmente se mantienen en memoria durante
la sesión de la página de Matriz, junto con el costo asignado a esas cantidades.
El guardado de estrategias está retirado
de la interfaz; el simulador no lee ni sobrescribe datos guardados por versiones
anteriores.

La pestaña **Operaciones** del **Simulador de opciones** consulta el reporte de ejecuciones de la
cuenta activa automáticamente cada vez que se entra en la pestaña y al pulsar
**Actualizar desde Matriz**. El identificador de cuenta
y los eventos originales quedan dentro de Matriz. La pestaña conserva en memoria
los datos de las ejecuciones de opciones mientras está abierta. Las acciones
de copia colocan la fecha de la operación, la cantidad con signo, el strike
y el precio en el portapapeles. Las preferencias independientes de formato
de fecha y números se guardan en `chrome.storage.local` dentro del perfil de Chrome.

**P/L de hoy** consulta las ejecuciones de la rueda de la cuenta activa,
la tenencia necesaria para reconstruir saldos iniciales de BYMA y las
cotizaciones de Matriz para valuar las posiciones abiertas. Los reportes
originales y el identificador de la cuenta quedan dentro de Matriz. El
detalle que devuelve el lector, los resultados y los ajustes manuales de
la vista se mantienen en memoria mientras está abierta.

Al pulsar el ícono de gráfico en **P/L de hoy**, la pestaña nueva activa
**P&L del día** para ese instrumento y plazo. La extensión vincula la apertura
con la pestaña y el destino en memoria. La autorización vale una sola vez
y vence a los 30 segundos. Al recibir otra solicitud se descartan las vencidas.
La URL no contiene datos de la cuenta ni activa el panel al compartirse.
En esa pestaña, la extensión ajusta una vez el intervalo y el encuadre y
reemplaza los indicadores heredados por volumen. No guarda el diseño ni
elimina dibujos personales. En los demás gráficos, el control se activa
manualmente y mantiene la vista elegida.

En el gráfico de un instrumento, **P&L del día** consulta al activarse el
reporte de ejecuciones de la cuenta seleccionada. Usa las ejecuciones del
instrumento y el último precio de la rueda. No consulta la tenencia inicial.
Los importes se muestran en la barra del gráfico. La línea de PPC y las
flechas son dibujos temporales de TradingView excluidos del guardado. El
panel se pausa al ocultar la pestaña y libera los datos y dibujos al cerrarlo.

El widget **Ratios** lee el catálogo de instrumentos, sus últimos precios,
referencias diarias y fechas de operación desde Matriz. Al agregar, editar,
redimensionar o quitar el panel, usa el guardado nativo del dashboard: los pares
elegidos (identificadores, símbolos, mercado, moneda y plazo), posición y tamaño
quedan en el servidor de Matriz asociado a ese dashboard. No consulta reportes
de cuenta ni envía operaciones. Esos registros del dashboard no se eliminan al
desinstalar ChuchoTriz; cerrá el panel desde su título si querés retirarlos.

El widget **Dólar intradiario** también guarda en ese dashboard los instrumentos
A, B y la Referencia C opcional, con su divisor. La **Calculadora de ratios**
guarda su par en el dashboard y lee las cotizaciones y unidades de ambos
instrumentos. El widget y los gráficos intradiarios de las filas de Ratios y
de los books consultan los datos de mercado de Matriz y mantienen las series
en memoria.

**Mapa de la rueda** usa el catálogo y los datos de mercado de los paneles de
Matriz. Mantiene el mapa y su detalle en memoria mientras se usa. **Curva y
tabla** consulta cotizaciones, referencias y cierres de Matriz según la vista.
Las configuraciones de instrumentos, flujos, pares de referencia y referencias
cambiarias cargadas por el usuario se guardan en `chrome.storage.local`.

El histórico de Ratios con referencia A 3500 y la curva de Bonos CER
consultan series públicas del BCRA cuando necesitan datos. La consulta contiene
la serie, el rango de fechas y el límite de resultados. Se envía sin credenciales
ni datos de instrumentos, cuentas u operaciones. Los valores descargados
quedan en `chrome.storage.local` dentro del perfil.

La vista **Inflación implícita** se habilita en el origen de Matriz de Cocos
con una cuenta activa. Consulta cierres negociados de Matriz y descarga series,
calendarios y archivos públicos de BCRA e INDEC. Los permisos para esos sitios
son opcionales. Sus consultas incluyen fechas y series públicas, sin datos de
la cuenta, posiciones u operaciones. La caché de esas fuentes usa
`chrome.storage.session` y se descarta al cerrar la sesión del navegador.

La extensión no incorpora cuentas de usuario ni pagos. No lee contraseñas,
cookies ni tokens de autenticación. Las comunicaciones de Matriz con su broker
son independientes de esta extensión.

Las versiones de ChuchoTriz Free que ofrecen **Compartir estadísticas de uso**
solicitan una decisión explícita antes de empezar a medir. La casilla del aviso
aparece marcada como propuesta. El envío se habilita al pulsar **Aceptar** con
la casilla marcada. La decisión se guarda en `chrome.storage.local` y se puede
cambiar en **Configuración → General**. Volver a habilitar el envío requiere
confirmar otra vez el aviso. Al desactivar el envío, se descartan
los eventos pendientes y se cancelan los envíos en curso que todavía pueden
interrumpirse.

Se envían lotes de nombres de acciones de Ratios, Simulador de opciones y
P/L de hoy, el resultado de la carga de P/L de hoy en categorías predefinidas
y la versión de la extensión. Los lotes no incluyen identificadores de cuenta
o instalación, instrumentos, órdenes, posiciones, precios, URLs ni textos de
error de Matriz. Un servidor de ChuchoTriz alojado en Cloudflare Workers recibe
los lotes y los reenvía a Google Analytics 4 para medir y mejorar esas
herramientas. Cada lote usa un identificador aleatorio nuevo para la API
de Google Analytics. El servidor
recibe la IP de la conexión para limitar la frecuencia de solicitudes. La IP
no se reenvía como dato del evento. La función permanece inactiva en paquetes
sin servidor configurado.

Las acciones **Guardar en Chrome** y **Recuperar de Chrome** son voluntarias.
La copia de preferencias incluye presets, Autocompletar por instrumento,
visibilidad de la franja de tenencia, accesos de la barra izquierda y formatos
de números y fechas. La copia del Monitor incluye pares, referencias,
el orden manual y los nombres y asignaciones de los grupos. Chrome almacena
estas copias mediante Chrome Sync. Si está habilitado,
Google puede sincronizarlas entre instalaciones con la misma cuenta de Chrome
y el mismo ID de extensión. La copia del Monitor usa una semilla específica de
Chrome Sync para reconocer el sitio y la cuenta activa mediante una clave opaca.
El identificador de cuenta no se guarda en la copia. Los registros manuales
de aperturas y cierres, las posiciones y los saldos quedan fuera de ambas copias.
El usuario administra la sincronización y sus datos desde la configuración de Chrome.

La pestaña **Ratios** de Configuración lee el catálogo, el tipo de instrumento,
las unidades de cotización y las puntas/últimos precios desde Matriz. El monitor
y los registros manuales de apertura/cierre se guardan en `chrome.storage.local`,
separados por cuenta y sitio mediante una semilla local y una clave opaca.
Incluyen los pares y sus grupos, además de instrumentos, cantidades, precios,
fechas, comisión, DDMM, factores, objetivo de ratio, datos ingresados para
estimar préstamos y cierres. Los registros permanecen en ese perfil de Chrome.
Al desinstalar la extensión se pierde este registro local.

Desde Configuración se pueden modificar o quitar instrumentos, desactivar
Autocompletar y restablecer los valores predeterminados. Al desinstalar la
extensión, Chrome elimina su almacenamiento local.

Consultas: [issues de ChuchoTriz](https://github.com/ChuchoCoder/ChuchoTriz/issues).
