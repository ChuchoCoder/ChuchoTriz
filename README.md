<p align="center">
  <img src="public/logo128.png" alt="Logo de ChuchoTriz" width="80" height="80">
</p>

# ChuchoTriz

**Tus cantidades por instrumento, a un clic en Matriz.**

Extensión de Chrome que agrega botones de cantidades rápidas al Mini Order Form
de Matriz. Configurá tus presets, elegí cuánto mostrar y reutilizalos al cambiar
de instrumento.

**El simulador puede precargar instrumento, cantidad y precio en el Mini Order
Form. La revisión y confirmación de órdenes se realizan desde Matriz.**

[Instalar](#instalar) · [Cómo se usa](#cómo-se-usa) ·
[Configurar presets](#configurar-presets) · [Desarrollo](#desarrollo-y-verificación) ·
[Privacidad](PRIVACY.md)

![Mini panel de demostración con presets de AL30: cantidad total y cantidad a mostrar](docs/images/01-mini-panel-al30.png)

*Capturas de la versión 0.0.13 en un entorno de demostración, con datos
simulados y sin conexión a un broker. La apariencia de Matriz puede variar.*

## Qué podés hacer

| Función | Para qué sirve |
| --- | --- |
| **Presets por instrumento** | Tener cantidades distintas para cada ticker y aplicarlas con un clic. |
| **Cantidad a mostrar** | Mostrar todo, fijar una cantidad visible o usar una regla aleatoria como `R5`. |
| **Autocompletar opcional** | Completar una cantidad vacía con el último preset de reemplazo elegido o el primero configurado. |
| **Editor visual** | Buscar, agregar y quitar instrumentos; editar y reordenar presets con vista previa de los botones. |
| **Modo RAW** | Editar todos los instrumentos como texto, con una línea por ticker. |
| **Preferencias locales** | Guardar la configuración en el perfil de Chrome y actualizarla entre vistas. |
| **Simulador de opciones** | Armar patas desde una cadena con calls/puts, VI, Theta teórico y Extrínseco; simular resultados y consultar la pérdida máxima al vencimiento. |
| **Widget de ratios** | Comparar últimos precios de dos instrumentos, con varios pares, variación diaria y guardado en el dashboard de Matriz. |
| **Operaciones de ratios** | Monitorear pares, registrar aperturas/cierres manuales con DDMM por instrumento y seguir P&L neto y objetivos de ratio desde Configuración → Ratios. |

En **Nuevo widget → Panel de ratios - ChuchoTriz**, elegí numerador y denominador con
su moneda y plazo. Podés agregar, editar, invertir y quitar pares, mover el panel
y cambiar su tamaño. Ver [uso y cálculo de ratios](docs/ratios.md).

El **Simulador de opciones** está disponible en una pestaña dentro de Configuración.
Conserva la cadena de Premium, con calls a la izquierda y puts a la derecha.
Seleccioná BID/ASK para incorporar patas simuladas, ajustá cantidades con signo y precio total, y
explorá el gráfico con distintos precios, fechas y VI. No envía órdenes al mercado.
Ver [uso, fuentes y supuestos del simulador](docs/options-simulator.md).

En **Configuración → Operaciones de opciones**, las ejecuciones disponibles en el
reporte de la cuenta activa se cargan automáticamente cada vez que entrás a la
pestaña. También podés recargarlas con **Actualizar desde Matriz**.
Las operaciones se muestran por subyacente y vencimiento, con Calls a la
izquierda y Puts a la derecha en pantallas anchas. **Agrupar por strike** está
activado por defecto y calcula
el precio promedio ponderado por serie y mantiene compras y ventas separadas.
Cada grupo permite copiar Calls, Puts o ambos con las columnas tabuladas
Fecha de la operación, Cantidad, Strike y Precio para pegar en una planilla.
Elegí **Formato de números** y **Formato de fecha** por separado según tu
planilla. Por ejemplo, podés combinar números argentinos con fechas mes/día/año.
La fecha de operación en la grilla y el vencimiento del encabezado siguen el
formato de fecha; la copia usa la fecha de operación que muestra cada fila y los
números con su preferencia independiente. Ambos selectores muestran ejemplos
y se guardan en el perfil de Chrome. La preferencia regional anterior se conserva
para ambos campos hasta que elijas un formato propio para cada uno.
Las funciones se habilitan según los datos y métodos disponibles en Matriz,
sin bloqueos por número de versión. Esto también aplica a ratios, gráficos,
cadena de opciones, caución e importación de posiciones.

Compatible con `https://*.xoms.com.ar/*` y `https://remarkets.matriz.com.ar/*`.

## Curva y tabla

En Matriz, abrí **Curva y tabla** desde el menú de ChuchoTriz. En
**Configurar instrumentos** podés editar los ocho instrumentos iniciales,
quitarlos o incluir otros capitalizables en pesos. Para un instrumento nuevo,
Matriz aporta el vencimiento cuando está disponible. Podés ajustarlo y cargar
el rescate.
La comparación abre habilitada con el promedio de los últimos 14 días corridos.
Podés cambiar la fecha **Desde** para promediar hasta la última rueda cerrada,
elegir una rueda histórica o destildar **Comparar** para ver solo la actual.
Cada TEM histórica usa el cierre y la liquidación de su rueda.
La tabla conserva cada especie incluida y detalla los datos que falten.
El histórico usa el campo de cierre de la barra diaria de Matriz para la
especie a 24 h. La hora se muestra cuando el origen informa el momento
del último operado.

Ingresá el rescate en ARS por VN 1, 100 o 1000. La tasa usa precio y
rescate convertidos a ARS por VN 100. El calendario de BYMA cubre 2026.
Cuando la liquidación de una rueda queda fuera de esa cobertura, la TEM
de esa rueda queda pendiente. [Calendario de BYMA](https://www.byma.com.ar/mercado/calendario-bursatil)

## Instalar

### Desde un ZIP de GitHub

1. Descargá el ZIP de una [release](https://github.com/ChuchoCoder/ChuchoTriz/releases)
   y descomprimilo en una carpeta permanente.
2. Abrí `chrome://extensions` y habilitá **Modo de desarrollador**.
3. Elegí **Cargar extensión sin empaquetar** y seleccioná la carpeta que contiene
   `manifest.json`.
4. Abrí o recargá Matriz. Pulsá el icono de ChuchoTriz en su barra izquierda para
   abrir **Configuración**.

Las releases anteriores pueden contener una versión anterior de la interfaz.
También podés [compilar esta rama](#desarrollo-y-verificación) y cargar la carpeta
`dist`.

Para actualizar una instalación de desarrollo, reemplazá el contenido de su
carpeta, pulsá **Recargar** en Chrome y recargá Matriz. Conservar la misma carpeta
mantiene su identidad y configuración de desarrollo.

## Cómo se usa

1. **Configurá** uno o más presets para tus instrumentos y pulsá **Guardar cambios**.
2. **Seleccioná un instrumento y un precio** en el Mini Order Form de Matriz.
3. **Aplicá un preset** con sus botones, o usá Autocompletar si está habilitado y
   el campo Cantidad está vacío.
4. **Revisá el formulario** y confirmá la operación desde Matriz cuando corresponda.

```mermaid
flowchart TD
    A["Configurá presets por instrumento"] --> B["Guardá los cambios en Chrome"]
    B --> C["Seleccioná instrumento y precio en Matriz"]
    C --> D["Aplicá un preset con un clic"]
    C --> E["Autocompletar habilitado y Cantidad vacía"]
    D --> F["ChuchoTriz completa Cantidad y Cantidad a mostrar"]
    E --> F
    F --> G["Revisá y confirmá desde Matriz"]
```

Al activar **Autocompletar** para un instrumento, se usa el último preset
elegido que reemplaza el total o, si todavía no elegiste uno, el primero de ese
tipo en la lista.
**Limpiar** olvida esa última elección para el instrumento durante la sesión.
Apagar las cantidades rápidas olvida la última elección de todos los instrumentos.

El formulario se expande automáticamente al aplicar un preset con cantidad
visible fija o aleatoria, incluso mediante Autocompletar. **Mostrar todo**
completa Cantidad y quita cualquier parcial anterior del borrador. El panel
conserva su estado y, si está abierto, **Cantidad a mostrar** queda vacía.

En **Configuración → General**, desmarcá **Habilitar cantidades rápidas**
para quitar del ticket los botones y Autocompletar en todos los instrumentos.
El ajuste se aplica sin recargar y conserva tus presets y preferencias por instrumento.

En **Cantidades rápidas**, elegí **Sumar** en los presets que
quieras agregar al total. Por ejemplo, pulsar **10k** y luego **+1k** deja 11k.
El botón con `+` se aplica por clic y conserva la cantidad a mostrar que ya tenga el ticket.

## Posición en el ticket

Al seleccionar un instrumento de BYMA en CI o 24 h, la franja sobre el ticket
muestra la tenencia de la cuenta elegida en ambos plazos. Al editar **Cantidad**,
proyecta los saldos si se ejecutara la compra o la venta. Una orden en CI afecta
ambos saldos y una orden a 24 h afecta el saldo de 24 h. Las especies en pesos,
dólar MEP y cable se suman cuando el catálogo permite asociarlas, como AL30,
AL30D y AL30C.

Desmarcá **Mostrar proyección de tenencia** en **Configuración → General** para
ocultar las columnas **Si comprás** y **Si vendés**. La tenencia actual y el botón
**Usar** siguen disponibles. La proyección viene activada por defecto.

**Usar** muestra cuántos nominales cargaría en **Cantidad**, actualiza la consulta
y completa el campo según el último cálculo de Matriz para ese plazo.
En CI usa el saldo liquidado y descuenta el saldo
negativo pendiente a 24 h. En 24 h suma ambos plazos. La orden se confirma desde
los controles habituales de Matriz. El botón requiere información de garantía
verificada y un cálculo del día según la fecha de Buenos Aires. La fecha y hora
del cálculo se pueden consultar sobre la tabla.

La **×** de la esquina superior derecha oculta la franja y pausa las consultas.
El ojo junto a **Cantidad** vuelve a mostrarla y consulta el saldo del ticket.
ChuchoTriz recuerda la elección en el perfil de Chrome.

## Configurar presets

Abrí **Configuración** desde el icono de ChuchoTriz en la barra izquierda de
Matriz. La extensión no agrega un popup de configuración a la barra superior
de Chrome.

En **General**, activá **Mostrar herramientas en la barra izquierda** para abrir
**Ratios**, **Curva y tabla**, **Simulador de opciones** y **Operaciones de opciones**
con sus propios botones. El icono de ChuchoTriz abre **Configuración** con las
pestañas **Cantidades rápidas** y **General**, desde donde podés volver al menú agrupado. La preferencia
se guarda automáticamente y se conserva al recargar Matriz.

Podés copiar cada enlace de la barra izquierda o del menú agrupado y abrirlo en otra pestaña. La
URL de Matriz conserva su pantalla y agrega `chuchotriz=configuracion`, `chuchotriz=general`,
`chuchotriz=ratios`, `chuchotriz=simulador` o `chuchotriz=operaciones`.
También podés cambiar de herramienta con Atrás y Adelante del navegador.

### Editor visual

**Autocompletar al seleccionar** viene desactivado por defecto. El checkbox
**Autocompletar** del mini panel guarda una elección para el ticker seleccionado,
compartida entre sus plazos y conservada al recargar Matriz. Cada ticker tiene su
propia elección, aunque comparta presets por prefijo con otro instrumento.
El checkbox del Mini Order Form es el único control de autocompletado. Cada
instrumento comienza apagado hasta que lo habilites; las preferencias por
instrumento guardadas anteriormente se conservan. El ajuste global de versiones
anteriores deja de aplicarse.
Cambiar el checkbox no modifica el ticket cargado: se aplica en las próximas
selecciones con Cantidad vacía. Los botones de presets siguen disponibles cuando
el autocompletado está desactivado.

Buscá o agregá un instrumento en la lista alfabética de la izquierda. Cada fila
de la derecha representa un preset; la vista previa muestra cómo quedarán sus
botones en Matriz.

![Editor visual de ChuchoTriz con instrumentos, presets de AL30 y vista previa de botones](docs/images/01-presets-por-instrumento.png)

- Hacé clic en una celda o en el lápiz para editar **Cantidad** y **Modo**.
- Usá las flechas de reordenamiento para cambiar la prioridad de los presets:
  el primero que reemplaza el total se usa para autocompletar cuando no hay una elección anterior.
  El reordenamiento también puede hacerse con teclado.
- Terminá la edición de una fila con **✓** o con **Enter** en un campo.
- Pulsá **Guardar cambios** para guardar todos los presets. **Descartar cambios**
  permite volver a la configuración guardada.

La extensión valida las cantidades y permite recuperar el borrador ante errores
al guardar. Si otra vista actualiza las preferencias mientras editás, avisa del
conflicto con los cambios pendientes.

### Copia de configuración entre equipos

En **Cantidades rápidas → Copia de preferencias en Chrome** podés guardar
presets, Autocompletar por instrumento, la visibilidad de la franja de tenencia,
los accesos de la barra izquierda y los formatos de números y fechas. Para
trasladarlos, abrí esa sección en el otro equipo y elegí **Recuperar de Chrome**.
El apagado general de Cantidades rápidas y la proyección de la franja son
ajustes de cada instalación.
Verificá en `chrome://extensions` que ambas instalaciones tengan el mismo ID y
que Chrome esté sincronizando con la misma cuenta de Google. Confirmar el guardado
crea la copia en el navegador de origen. La llegada al otro equipo puede demorar.
Hacé el guardado desde un equipo a la vez para evitar que dos copias compitan por
espacio en Chrome Sync. Si Recuperar avisa que hay copias distintas, guardá
desde el equipo que tiene la configuración que querés conservar.

En **Ratios → Monitor → Copia de pares del Monitor en Chrome**, las mismas
acciones permiten trasladar los pares, las referencias y el orden manual de las filas
entre instalaciones con el mismo sitio y cuenta activa de Matriz. Esta copia
abarca la lista del Monitor. El registro de aperturas y cierres sigue disponible
en el perfil que lo guardó.

### Modos de preset


| Modo | Ejemplo en RAW | Resultado |
| --- | --- | --- |
| **Mostrar todo** | `100` o `100/0` | Cantidad total de 100, sin cantidad parcial. |
| **Fija** | `100/20` | Cantidad total de 100 y cantidad a mostrar de 20. |
| **Aleatoria** | `100000/R5` | Cantidad total de 100.000 y cantidad a mostrar entre 20.000 y 20.600. |
| **Sumar** | `+1000` | Agrega 1.000 unidades al total del ticket y conserva la cantidad a mostrar. |

<details>
<summary>Ver la edición de una cantidad aleatoria</summary>

![Fila en edición con cantidad 100000, modo Aleatoria y divisor 5](docs/images/02-cantidad-a-mostrar.png)

Cantidad, modo y valor o divisor comparten la misma línea en pantallas amplias.
En Aleatoria también se muestra el rango posible.

</details>

Con Cantidad `100000` y A mostrar `R5`, el botón es `100k/R5`. Cada aplicación
sortea un entero entre `20000` y `20600`, ambos incluidos: cantidad dividida por
5, más hasta un 3%. Los límites se redondean hacia abajo, con un mínimo de una
unidad y sin superar la cantidad total.

El autocompletado también realiza un nuevo sorteo, incluso al reutilizar el
último preset elegido. Cambiar manualmente Cantidad conserva el valor sorteado
hasta volver a aplicar el preset; Matriz valida la relación entre ambas
cantidades. La configuración guarda la regla, no el resultado.

### Modo RAW

El selector **Visual / RAW** permite cambiar de editor conservando el borrador.
RAW usa una línea por instrumento y cantidades enteras sin separadores:

```text
AL30 100000/R5 50000/5000 100 +1000
GD30 200000/R4 50000/25000
```

La primera línea configura los botones `100k/R5`, `50k/5k`, `100` y `+1k` para AL30.

<details>
<summary>Ver el editor RAW</summary>

![Editor RAW con una línea de presets por instrumento y la opción Autocompletar](docs/images/03-editor-raw.png)

</details>

El orden de los presets de cada instrumento se conserva al guardar. Chrome puede
reordenar las líneas de instrumentos. Los errores
indican su número de línea y deben corregirse antes de guardar o volver al
modo visual. **Guardar cambios**, **Restablecer valores** y **Descartar cambios**
funcionan también en RAW.

## Desarrollo y verificación

Usá Node.js 24 LTS y npm, como en CI.

```sh
npm ci --ignore-scripts --no-audit
npm run security:check
npm test
npm run package:free
```

Esta rama genera la versión **0.0.46** y el paquete
`releases/chuchotriz-free-0.0.46.zip`. Podés cargar `dist` directamente desde
Chrome para probar la extensión.

| Comando | Qué hace |
| --- | --- |
| `npm test` | Ejecuta las pruebas de la extensión y de las guardas de distribución. |
| `npm run security:check` | Ejecuta los controles de política y lint de seguridad y sus pruebas. |
| `npm run check:free` | Comprueba la lista de archivos permitidos y el alcance de la extensión. |
| `npm run build` | Ejecuta TypeScript, compila y valida los archivos fuente y el contenido de `dist`. |
| `npm run watch` | Recompila durante el desarrollo; validá con `package:free` antes de distribuir. |
| `npm run package:free` | Compila, valida y genera el ZIP de distribución. |

CI ejecuta las pruebas, valida la extensión, genera el ZIP y comprueba las
dependencias. Los nuevos archivos requieren una revisión explícita y su
incorporación en `free-files.json`.

## Datos y distribución

Las preferencias se almacenan localmente en `chrome.storage.local`, dentro del
perfil de Chrome. Se conservan `InstrumentPresets` y las preferencias
`AutocompleteInstrument:<ticker>`. La antigua clave global `Autocomplete` se
ignora; el último preset elegido se mantiene en memoria durante la sesión.

La extensión usa Manifest V3, pide solamente el permiso `storage` y no incorpora
servidores propios, analítica ni pagos. No bloquea las solicitudes de telemetría
de Matriz.

- [Privacidad](PRIVACY.md).
- [Mantenimiento y distribución](docs/distribution.md).
- [Reportar problemas o proponer mejoras](https://github.com/ChuchoCoder/ChuchoTriz/issues).

## Validación antes de un PR

Ejecutá `npm run test:pr` desde el checkout del cambio, con el perfil compartido
ChuchoTriz abierto. Incluye seguridad, tests, paquete, auditoría y regresión de
navegador sobre datos ficticios. Para una pasada corta: `npm run test:smoke`.
Los reportes JSON/Markdown quedan en `test-results/qa-*/`; un fallo devuelve error.

La [guía de smoke y regresión](docs/manual-regression.md) explica requisitos,
cobertura automática y las comprobaciones que requieren Matriz real o inspección
humana. Para estas últimas usá la [plantilla de ejecución](docs/qa/run-template.md).
