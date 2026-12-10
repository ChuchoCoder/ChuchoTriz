# Carga de precios actuales de letras

Base `300fd41`. Se comprobó el build de producción en el fixture de Matriz con cotizaciones simuladas. Se ejecutaron los casos iniciales de `validate-capitalizables.playwright.js` en Chromium, sirviendo los archivos del fixture por intercepción local porque el servidor de loopback no respondió desde el navegador.

| Tema | Resultado | Contraste del texto | Contraste del indicador |
| --- | --- | ---: | ---: |
| Claro | Muestra el aviso junto al promedio histórico y lo quita al llegar cotizaciones, aunque falten otras especies. | 13,52:1 | 6,10:1 |
| Oscuro | Mismo comportamiento. | 14,63:1 | 6,58:1 |

Las pruebas de componente también cubren la primera lectura pendiente, un último operado de una rueda anterior, el estado sin datos cuando se agota la espera inicial y que el indicador no vuelva a aparecer ante un libro vacío después de un precio válido. `npm test` pasó.

Comparación de lecturas con CPU 4× y el mismo fixture oscuro: 0 antes de abrir, 2 hasta recibir precios y 0 nuevas durante 5,3 segundos tras cerrar, tanto en la base como en el candidato. No cambian el intervalo de sondeo ni las suscripciones. El indicador usa los resultados de las primeras lecturas y no programa trabajo adicional. No se instaló ni se probó en una sesión real de Matriz.

## Primera lectura con catálogo vacío

En Matriz, la primera lectura con instrumentos seleccionados devolvió un catálogo vacío. El aviso desapareció con la cobertura en 0/8. La siguiente lectura encontró el primer precio y la tercera completó la cobertura. La vista conserva el aviso durante la espera inicial cuando Matriz todavía no devuelve registros para las especies elegidas. El aviso se retira con el primer precio de la rueda, al terminar las tres lecturas iniciales o ante un error explícito en todas las especies devueltas. La regresión de componente cubre un catálogo parcial sin coincidencias y un precio que llega en la segunda lectura.

La regresión de Curva y tabla aprobó 115 comprobaciones en claro y 115 en oscuro. En ambos temas, el aviso siguió visible con el primer catálogo vacío y desapareció con los primeros precios. También pasó `npm test`.

Comparé `a7eaf00` con el candidato en el mismo fixture oscuro con Chromium al 4×. Tras abrir, ambas versiones hicieron una lectura con catálogo vacío, una con catálogo y libros vacíos y una con precios. En los 5,2 segundos posteriores a cerrar la curva hubo cero lecturas nuevas en ambas. El candidato mostró el aviso durante las dos primeras lecturas.

## Cobertura parcial durante la espera inicial

Con la primera cotización disponible, la curva podía quedar en 1/8 sin aviso mientras Matriz completaba la cobertura. Los precios parciales ahora se grafican junto a «Buscando precios actuales en Matriz…». El aviso termina con los precios vigentes de todas las especies seleccionadas, al completar las tres lecturas iniciales o cuando todas las respuestas disponibles son errores explícitos.

La regresión cubre en claro y oscuro la convivencia entre los puntos actuales y el aviso con cobertura parcial, su retiro al completar la cobertura y su retiro cuando se agota la espera. El cambio evalúa la cobertura en las lecturas existentes y no cambia su frecuencia.
