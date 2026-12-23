<p align="center">
  <img src="public/logo128.png" alt="Logo de ChuchoTriz" width="80" height="80">
</p>

# ChuchoTriz Free

Extensión de Chrome para analizar la rueda, seguir operaciones y preparar el
ticket dentro de Matriz. Abrí **ChuchoTriz** en la barra izquierda de Matriz
para acceder a las herramientas.

[Instalar](#instalar) · [Herramientas](#herramientas) ·
[Cómo se usa](#cómo-se-usa) · [Desarrollo](#desarrollo-y-verificación) ·
[Privacidad](PRIVACY.md)

## Herramientas

| En el menú de ChuchoTriz | Qué podés hacer |
| --- | --- |
| **Ratios** | Compará pares, organizalos en grupos y consultá gráficos intradiarios e históricos. Registrá aperturas y cierres manuales, seguí objetivos y estimá el P&L neto con gastos y costo de préstamo para la pata short. [Guía de Ratios](docs/ratios.md) |
| **Curva y tabla** | Compará la TEM de letras y capitalizables en pesos, la TNA de futuros de dólar y la TIR y duración de bonos USD. [Detalle por instrumento](#curva-y-tabla) |
| **Simulador de opciones** | Usá la cadena de Matriz para armar estrategias con calls y puts, importar posiciones y simular escenarios de precio, fecha y volatilidad. Consultá el gráfico de resultados y la pérdida máxima al vencimiento. [Guía del simulador](docs/options-simulator.md) |
| **Operaciones de opciones** | Consultá las ejecuciones de la cuenta activa, agrupá por strike y copiá Calls, Puts o ambos a una planilla. [Columnas y formatos](#operaciones-de-opciones) |
| **P&L del día en TradingView** | Desde **P/L de hoy**, el gráfico abre con **P&L del día** activo, velas de 5 minutos desde la rueda anterior y solo volumen. En otros gráficos, pulsá ese control para ver ↑ Long o ↓ Short, nominales, PPC móvil y P&L bruto abierto y cerrado. [Alcance y validación](docs/manual-regression.md#ppc-en-el-gráfico-de-matriz) |
| **P/L de hoy** | Seguí el resultado realizado y pendiente de la rueda por moneda, con detalle por instrumento y ejecución. Revisá los saldos iniciales reconstruidos, las partidas por conciliar y los costos estimados. [Detalle de la vista](docs/manual-regression.md#validación-de-pl-de-hoy) · [Derechos de mercado](docs/pnl-derechos-mercado.md#aplicación-en-chuchotriz-free) |
| **Mapa de la rueda** | Explorá los paneles de BYMA, A3 y FCI por tipo de instrumento y moneda o plaza. El área representa el monto efectivo negociado y el color, la variación diaria del precio cuando está disponible. [Datos y detalle del mapa](docs/manual-regression.md#mapa-de-la-rueda) |
| **Cantidades rápidas** | Configurá presets por instrumento, elegí la cantidad a mostrar y activá el autocompletado por ticker. El Mini Order Form también muestra la tenencia y los saldos estimados al comprar o vender. [Guía del ticket y los presets](docs/ticket.md) |

En un dashboard de Matriz, desde **Nuevo widget**, también podés agregar el
[Panel de ratios](docs/ratios.md#widget-del-dashboard), el
[gráfico intradiario de ratio](docs/ratios.md#dólar-intradiario-y-gráfico-contra-referencia-c)
y la [calculadora de ratios](docs/ratios.md#calculadora-de-ratios). Desde los
books compatibles de Matriz podés abrir una vista rápida del gráfico
intradiario del instrumento.

### Curva y tabla

- **Letras y capitalizables** compara la TEM de la rueda con una rueda
  histórica o con el promedio del período elegido. Podés editar vencimientos,
  rescates y el conjunto de instrumentos. [Datos y calendario](docs/manual-regression.md#curva-y-tabla-de-capitalizables)
- **Futuros de dólar** compara la TNA de los cierres de DLR con una rueda o un
  promedio histórico. Usa el A 3500 de cada rueda o la referencia disponible
  según el modo seleccionado. [Fuentes y carga de referencias](docs/manual-regression.md#curva-de-futuros-de-dólar)
- **Bonos USD** muestra TIR, duración y flujos de pago. Podés elegir la moneda
  de cotización, configurar la referencia MEP y editar el catálogo de bonos.
  [Valuación y configuración](docs/manual-regression.md#curva-y-detalle-de-bonos-usd)

### Operaciones de opciones

La pestaña carga las ejecuciones de la cuenta activa al entrar y al pulsar
**Actualizar desde Matriz**. Las organiza por subyacente y vencimiento.
**Agrupar por strike** viene activado y calcula el precio promedio ponderado
por serie, con compras y ventas separadas.

La copia usa columnas tabuladas en el orden **Fecha de la operación**,
**Cantidad**, **Strike** y **Precio**. En Matriz, el vencimiento figura en el
encabezado de cada grupo. Podés configurar el formato de fecha y el de números por
separado para que coincidan con tu planilla. La preferencia regional anterior
se usa en ambos campos hasta que elijas un formato propio para cada uno.

## Instalar

1. Descargá el archivo `chuchotriz-free-<versión>.zip` de [Releases](https://github.com/ChuchoCoder/ChuchoTriz/releases)
   y descomprimilo en una carpeta permanente.
2. Abrí `chrome://extensions` y habilitá **Modo de desarrollador**.
3. Elegí **Cargar extensión sin empaquetar** y seleccioná la carpeta que contiene
   `manifest.json`.
4. Abrí o recargá Matriz y pulsá el icono de ChuchoTriz en la barra izquierda.

Para actualizar una instalación sin empaquetar, reemplazá los archivos en la
misma carpeta, pulsá **Recargar** en Chrome y recargá Matriz. Conservar la carpeta
mantiene la identidad de la extensión y su configuración. También podés
[compilar el checkout](#desarrollo-y-verificación) y cargar `dist`.

## Cómo se usa

El icono de ChuchoTriz abre el menú agrupado. En **General**, activá
**Mostrar herramientas en la barra izquierda** si preferís abrir cada
herramienta con su propio botón. Con esa opción, el icono principal abre
**Configuración**, con las pestañas **Cantidades rápidas** y **General**.
Podés copiar los enlaces de las herramientas y abrirlos en otra pestaña de
Matriz, o volver con Atrás y Adelante del navegador.

Los presets, la acción **Usar** de tenencia, **Cargar Op.** del simulador y la
selección de un nivel del book al armar una apertura de Ratios pueden completar
campos del Mini Order Form. Revisá el ticket y confirmá la orden desde Matriz.

La extensión funciona en `https://*.xoms.com.ar/*`,
`https://remarkets.matriz.com.ar/*` y `https://matriz.maxcapital.matrizoms.com.ar/*`.
La disponibilidad de cada herramienta
depende de los datos y métodos que ofrezca Matriz en la sesión.

Para trasladar la configuración entre equipos, usá la copia de
[preferencias en Chrome](docs/ticket.md#copia-de-preferencias-en-chrome) y
la [copia del Monitor de Ratios](docs/ratios.md#copia-del-monitor-en-chrome).

## Desarrollo y verificación

Usá Node.js 24 LTS (24.15 o posterior en esa rama), como en CI.

```sh
npm ci --ignore-scripts --no-audit
npm run security:check
npm test
npm run package:free
```

El empaquetado genera `dist` y `releases/chuchotriz-free-<versión>.zip`.
La versión del checkout figura en [package.json](package.json). Podés cargar
`dist` directamente en Chrome. Los archivos nuevos requieren revisión e
incorporación en [free-files.json](free-files.json).

Antes de un PR, ejecutá `npm run test:pr` con el perfil compartido de
ChuchoTriz. Incluye seguridad, tests, empaquetado, auditoría y regresión de
navegador con datos ficticios. Para una pasada corta usá `npm run test:smoke`.
Los reportes quedan en `test-results/qa-*/`. Consultá los requisitos y las
comprobaciones con la extensión instalada en la
[guía de regresión](docs/manual-regression.md).

## Datos y distribución

Las preferencias y los registros manuales de Ratios se guardan en el perfil
de Chrome. Los widgets usan el guardado del dashboard de Matriz. El histórico de
Ratios con referencia A 3500 y la curva de Bonos CER consultan las series
públicas del BCRA bajo demanda, sin pedir permisos adicionales.

- [Privacidad y tratamiento de datos](PRIVACY.md)
- [Mantenimiento y distribución](docs/distribution.md)
- [Reportar un problema o proponer una mejora](https://github.com/ChuchoCoder/ChuchoTriz/issues)
