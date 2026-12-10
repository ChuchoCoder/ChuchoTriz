# Carga de precios actuales de letras

Base `300fd41`. Se comprobó el build de producción en el fixture de Matriz con cotizaciones simuladas. Se ejecutaron los casos iniciales de `validate-capitalizables.playwright.js` en Chromium, sirviendo los archivos del fixture por intercepción local porque el servidor de loopback no respondió desde el navegador.

| Tema | Resultado | Contraste del texto | Contraste del indicador |
| --- | --- | ---: | ---: |
| Claro | Muestra el aviso junto al promedio histórico y lo quita al llegar cotizaciones, aunque falten otras especies. | 13,52:1 | 6,10:1 |
| Oscuro | Mismo comportamiento. | 14,63:1 | 6,58:1 |

Las pruebas de componente también cubren la primera lectura pendiente, un último operado de una rueda anterior, el estado sin datos cuando se agota la espera inicial y que el indicador no vuelva a aparecer ante un libro vacío después de un precio válido. `npm test` pasó.

Comparación de lecturas con CPU 4× y el mismo fixture oscuro: 0 antes de abrir, 2 hasta recibir precios y 0 nuevas durante 5,3 segundos tras cerrar, tanto en la base como en el candidato. No cambian el intervalo de sondeo ni las suscripciones. El indicador usa los resultados de las primeras lecturas y no programa trabajo adicional. No se instaló ni se probó en una sesión real de Matriz.
