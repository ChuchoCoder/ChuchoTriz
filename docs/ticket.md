# Mini Order Form de Matriz

## Cantidades rápidas

Abrí **ChuchoTriz → Cantidades rápidas**, configurá los presets y pulsá
**Guardar cambios**. También podés abrir el editor para el ticker seleccionado
desde el engranaje del ticket.

Seleccioná un instrumento y un precio en el Mini Order Form para ver sus
presets. Si falta espacio, abrí **…** para ver los controles y presets
restantes. Aplicá una cantidad, revisá el ticket y confirmá la operación desde
Matriz.

![Mini panel de demostración con presets de AL30](images/01-mini-panel-al30.png)

*Las capturas de esta guía corresponden a la versión 0.0.13 con datos simulados.
La distribución de los controles en Matriz puede variar.*

### Autocompletar

El control **Autocompletar** del ticket se activa por ticker y comparte la
preferencia entre sus plazos. Cada ticker empieza con el control apagado,
incluso si comparte presets por prefijo con otro instrumento. La elección se
conserva al recargar Matriz.

Al entrar al ticket con un instrumento y un precio seleccionados y
**Cantidad** vacía, se usa el último preset elegido que reemplazó el total.
Si todavía no elegiste uno, se usa el primero de ese tipo. Cambiar el control
afecta las próximas selecciones. **Limpiar** olvida el último preset del
ticker durante la sesión.

En **General → Habilitar cantidades rápidas** podés apagar los botones y el
autocompletado para todos los instrumentos sin recargar Matriz. Se olvidan las
últimas elecciones de la sesión y se conservan los presets y preferencias
guardados por ticker.

### Editor visual

Buscá o agregá un instrumento en la lista. Cada fila del editor representa un
preset. La vista previa muestra cómo quedarán los botones.

![Editor visual con presets de AL30 y vista previa](images/01-presets-por-instrumento.png)

- Hacé clic en una celda o en el lápiz para editar **Cantidad** y **Modo**.
- Usá las flechas de reordenamiento para cambiar la prioridad. También podés
  reordenar con el teclado.
- Terminá la edición de cada fila con **✓** o **Enter**.
- Pulsá **Guardar cambios** para aplicar todos los presets o **Descartar
  cambios** para volver a la configuración guardada.

La extensión valida las cantidades y permite recuperar el borrador ante
errores al guardar. Si otra vista guarda preferencias mientras editás, avisa
del conflicto con tus cambios pendientes.

### Modos de preset

| Modo | Ejemplo en RAW | Resultado |
| --- | --- | --- |
| **Mostrar todo** | `100` o `100/0` | Carga un total de 100 y limpia cualquier cantidad parcial del borrador. |
| **Fija** | `100/20` | Carga un total de 100 con 20 unidades visibles. |
| **Aleatoria** | `100000/R5` | Carga un total de 100.000 con 20.000 a 20.600 unidades visibles. |
| **Sumar** | `+1000` | Agrega 1.000 unidades al total y conserva la cantidad visible del ticket. |

Los modos **Fija** y **Aleatoria** expanden el formulario al aplicarse,
también mediante autocompletado. **Mostrar todo** conserva el estado del
panel y, si está abierto, deja vacío **Cantidad a mostrar**.

En el modo **Aleatoria**, ChuchoTriz divide la cantidad total por el divisor
y sortea un entero entre el resultado y ese valor más un 3%, con los límites
redondeados hacia abajo, un mínimo de una unidad y un máximo igual al total.
Cada aplicación vuelve a sortear. Si editás **Cantidad** manualmente, el ticket
conserva el valor sorteado y Matriz valida la relación entre ambas cantidades.

**Sumar** se aplica por clic. Por ejemplo, pulsar **10k** y luego **+1k**
deja 11.000 unidades, con la cantidad a mostrar que ya tenía el ticket.

<details>
<summary>Ver la edición de una cantidad aleatoria</summary>

![Preset aleatorio con cantidad 100.000 y divisor 5](images/02-cantidad-a-mostrar.png)

</details>

### Modo RAW

El selector **Visual / RAW** permite cambiar de editor conservando el borrador.
RAW usa una línea por instrumento y cantidades enteras sin separadores.

```text
AL30 100000/R5 50000/5000 100 +1000
GD30 200000/R4 50000/25000
```

La primera línea configura los botones **100k/R5**, **50k/5k**, **100** y
**+1k** para AL30. Se conserva el orden de los presets de cada instrumento.
Los errores indican el número de línea y deben corregirse antes de guardar o
volver al editor visual. **Guardar cambios**, **Restablecer valores** y
**Descartar cambios** también funcionan en RAW.

<details>
<summary>Ver el editor RAW</summary>

![Editor RAW con una línea de presets por instrumento](images/03-editor-raw.png)

</details>

### Copia de preferencias en Chrome

En **Configuración de ChuchoTriz → General → Copias en Chrome → Copia de preferencias en Chrome**, elegí
**Guardar en Chrome** y confirmá. La copia incluye los presets,
Autocompletar por ticker, la visibilidad de la franja de tenencia, los
accesos de la barra izquierda y los formatos de fecha y números.
El apagado general de Cantidades rápidas y la proyección de la franja son
ajustes de cada instalación.

Habilitá Chrome Sync con la misma cuenta de Google en el otro equipo y
verificá en `chrome://extensions` que ambas instalaciones tengan el mismo
ID. Cuando llegue la copia, elegí **Recuperar de Chrome** y confirmá para
aplicarla. Si Chrome muestra copias distintas, guardá desde el equipo
cuya configuración querés conservar.
El historial de reemplazos se acota a 64 generaciones. Una copia muy
antigua que reaparece puede requerir ese mismo guardado explícito.

## Posición en el ticket

Al seleccionar un instrumento de BYMA en CI o 24 h, la franja sobre el ticket
muestra la tenencia de la cuenta elegida en ambos plazos. Al editar **Cantidad**,
proyecta los saldos que quedarían después de comprar o vender. Una orden en CI
afecta ambos saldos y una orden a 24 h afecta el saldo de 24 h. Las especies
en pesos, dólar MEP y cable se suman cuando el catálogo permite asociarlas,
como AL30, AL30D y AL30C.

En **General**, desmarcá **Mostrar proyección de tenencia** para ocultar
**Si comprás** y **Si vendés**. La franja sigue mostrando la tenencia actual.
La proyección viene activada por defecto.

**Usar** muestra cuántos nominales cargaría en **Cantidad**, actualiza la
consulta y completa el campo según el último cálculo de Matriz para ese plazo.
En CI usa el saldo liquidado y descuenta el saldo negativo pendiente a 24 h.
En 24 h suma ambos plazos. El botón aparece con un cálculo vigente del día de
Buenos Aires, saldo positivo disponible para vender y garantía verificada
como libre. También requiere que **Cantidad** sea editable y que el saldo
respete el lote y los límites del instrumento. Podés consultar la fecha y
hora del cálculo sobre la tabla.

La **×** de la esquina superior derecha oculta la franja y pausa las
consultas. El ojo junto a **Cantidad** vuelve a mostrarla y consulta el saldo
del ticket. ChuchoTriz recuerda la elección en el perfil de Chrome.

[Volver al README](../README.md)
