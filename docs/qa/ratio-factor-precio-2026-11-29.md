# Factor de precio de Referencia C

Validación del 29/11/2026 en Buenos Aires con ChuchoTriz Free 0.0.37.
Se probó el código de `758761c` sobre `main` en `1eef3fe`.
El ZIP de 33 archivos tiene SHA-256 `1bc0c2f1b16e2c5656a554b091e45f2b4f9b3c1e5aad15cc2cfcde238b429091`.

## Navegador

Playwright usó el perfil compartido de ChuchoTriz, un origen local por tema
y datos de mercado simulados. Los casos combinaron puntero y teclado,
incluida la apertura a 420 px.

| Caso con fixture local | Tema | Resultado |
| --- | --- | --- |
| Monitor y operaciones de Ratios | Oscuro | PASS · 57 |
| Monitor y operaciones de Ratios | Claro | PASS · 57 |
| Histórico diario de Ratios | Oscuro | PASS · 33 |
| Histórico diario de Ratios | Claro | PASS · 33 |
| Widgets Ratios y Dólar intradiario | Oscuro | PASS · 58 |
| Widgets Ratios y Dólar intradiario | Claro | PASS · 58 |

En Operaciones se cambió el factor de D29E7 con la apertura en curso. La
brecha y el factor de precio del registro adoptaron el valor nuevo. El
precio ejecutado y el factor monetario conservaron sus valores de origen.
Se verificaron también D15E7, la recuperación de referencias antiguas y
el resultado monetario de un futuro con un factor histórico.

Matriz publicó factor `0,01` para D29E7 y D15E7 en contado inmediato y
24 h, y factor `1` para DLR/DIC26, en la lectura del catálogo del 28/11.
La validación del ZIP instalado en Matriz queda **NOT RUN**. Corresponde
repetirla en la validación de distribución con cotizaciones de rueda.

## Pruebas y rendimiento

`npm test` aprobó 669 pruebas Vitest, 115 de scripts y 7 del ejecutor de QA.
El empaquetado Free aprobó las comprobaciones de fuentes y del bundle.

La medición del lector de widgets usó un catálogo simulado de 10.060
instrumentos, 12 widgets y 36 referencias. Frente a `main`, la mediana
por lectura con widgets visibles pasó de 4,362 ms a 0,646 ms. Con los
widgets ocultos pasó de 0,060 ms a 0,053 ms. Se mantuvo un lote de
suscripciones. El lector de widgets en el candidato conserva el código
de esa medición.

Para el lector de Operaciones se compararon 100 instrumentos por petición
en el mismo catálogo simulado. En nueve rondas de 30 peticiones por build,
la mediana pasó de 2,501 ms en `main` a 2,375 ms en el candidato. Ambos
hicieron 27.900 lecturas de instrumento y dos lotes de suscripciones.
La consulta de factores antiguos obtuvo 100 de 600 IDs en 0,525 ms de
mediana por lectura. Se ejecuta con referencias pendientes y sólo con la
pestaña visible. Las pruebas cubren la pausa, la recuperación inmediata
al volver, las respuestas parciales y el cambio de cuenta. Son mediciones
del lector con datos simulados.
