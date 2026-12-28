# Seguridad de ChuchoTriz

Responsable: @chuchocoder. No publicar credenciales, tokens ni datos de cuentas en
issues públicos. Usar el canal privado habitual con el propietario.

## Controles

- CI valida todos los PRs, incluidos borradores y actualizaciones automáticas,
  pushes a main, merge groups y ejecuciones manuales. Security también corre diariamente.
- Dependabot propone actualizaciones semanales de npm en la raíz y GitHub Actions.
  No se configura auto-merge ni otros responsables humanos. Las actualizaciones de
  versiones no habilitan por sí solas las alertas o correcciones de seguridad.
- npm audit rechaza vulnerabilidades moderadas o superiores, incluidas las herramientas
  de desarrollo. Los fallos de instalación, red o escaneo fallan el check.
- Las dependencias externas directas tienen versiones exactas; el lockfile v3 debe coincidir,
  usar HTTPS del registro oficial y declarar integridad SHA-512 para cada paquete.
  La única excepción es `vendor/picomatch`, copia local privada y endurecida del
  original 4.0.7 para las herramientas de desarrollo. El enlace y el override están
  restringidos a esa ruta; sus archivos se validan por SHA-256 antes de usar las
  herramientas. Los demás enlaces y paquetes Git/file siguen rechazados.
  No se distribuye en la extensión y trata como literales las repeticiones de
  extglob no acotadas de CVE-2026-112366. [Revisión y retirada](docs/security-picomatch.md).
- .npmrc deshabilita lifecycle scripts, guarda versiones exactas y exige el engine.
  CI usa npm ci --ignore-scripts --no-audit y no comparte caché npm. Los comandos
  explícitos de build y tests siguen ejecutando código del proyecto y sus dependencias.
- El override exacto de minimatch 11.0.12 incluye las correcciones de GHSA-g3hv-75wg-m249,
  GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4 y GHSA-3924-r96c-gp9w en las
  dependencias transitivas de ESLint y typescript-eslint.
  Retirarlo cuando esas herramientas resuelvan una versión corregida sin override;
  validar instalación, lint, tests y auditoría al actualizarlo.
- El override de css-what 8.1.0 está limitado a css-select, usado por la
  cadena de empaquetado de @crxjs/vite-plugin. Cubre GHSA-4x64-245j-54h4,
  GHSA-2xp8-p559-r942 y GHSA-9j36-46c5-8qff. Retirarlo cuando esa cadena
  resuelva una versión corregida y volver a verificar el paquete Free.
- ESLint analiza JS/JSX/MJS/CJS/TS/TSX de src y public. Rechaza usos directos de eval,
  Function, callbacks dinámicos de temporizadores, imports remotos/dinámicos y sinks
  de HTML inseguro. Los fixtures *.test.* están excluidos y no se distribuyen.
- scripts/check-free.mjs valida el manifest y el paquete: solo admite
  storage, los dominios de Matriz y recursos explícitos. El único worker MV3,
  no expuesto como recurso web, consulta mediante CORS URLs fijas de las series
  5 (A 3500), 27 (IPC) y 30 (CER) de `https://api.bcra.gob.ar`. La vista de inflación
  consulta también la vigencia futura del CER ya publicado. Las solicitudes se
  hacen sin credenciales ni redirecciones. Los únicos permisos de host permitidos
  son opcionales y corresponden a `www.bcra.gob.ar` y `www.indec.gob.ar`, para fuentes
  públicas de inflación. El worker limita los mensajes de esa vista al documento
  principal del origen exacto de Matriz de Cocos. La vista requiere además una
  cuenta activa y mercado conectado según el lector de Matriz. Esta restricción
  es local y no verifica un plan comercial por separado.
  El mismo worker coordina las escrituras locales del editor y la recuperación
  de preferencias. Acepta mensajes de la propia extensión, valida los campos
  que se pueden escribir y no usa la red para esas escrituras.
  El resto del paquete no puede agregar otros permisos ni llamadas de red
  directas. El simulador usa dos lectores de página acotados.
  `options-market-reader.js` se limita al catálogo y las cotizaciones públicas
  nativas. `options-position-reader.js` consulta el reporte nativo de la cuenta
  activa al abrir el simulador o pulsar **Cargar posición** o **Recargar tenencia**. Devuelve los
  identificadores y cantidades de las opciones de la cadena seleccionada, los
  nominales del subyacente, las fechas, el estado de esa lectura y un token
  opaco de contexto y una clave de cuenta derivada mediante SHA-256 con semilla
  aleatoria local por sitio. El identificador de cuenta nunca se exporta ni guarda.
  La contabilidad de opciones se guarda localmente por esa clave, cadena y factor.
  El costo promedio de la tenencia del subyacente se guarda por cuenta, subyacente
  y moneda. Los ajustes de nominales y su costo quedan en el borrador. Las pruebas
  verifican cancelación, cambios de cuenta,
  serialización, datos incompletos y ausencia de cuerpos o errores privados.
  `options-executions-reader.js` consulta las ejecuciones de la cuenta activa
  automáticamente al entrar en **Simulador de opciones → Operaciones** y al pulsar
  **Actualizar desde Matriz**. Solo devuelve los campos necesarios
  para la vista y el token opaco de contexto. Si se cierra la pestaña, expira
  la lectura o cambia la cuenta, el lector descarta el resultado y deja
  de iniciar búsquedas de instrumentos.
  Desde **P/L de hoy**, el worker abre una pestaña del mismo origen en la ruta
  de gráfico del instrumento. Solo acepta la activación automática una vez,
  en la pestaña creada, para ese origen y ruta, durante 30 segundos. El aviso
  en memoria no contiene cuenta, posiciones ni ejecuciones. La barra espera
  que TradingView confirme el instrumento antes de iniciar la lectura automática.
  Al activar **P&L del día** en TradingView, ese lector limita la salida al
  instrumento del gráfico y omite el reporte de saldos iniciales. El lector
  `ppc-chart-reader.js` recibe el identificador del instrumento, PPC, tema,
  hora y lado de las ejecuciones. Consulta la serie y dibuja o retira sus
  propias marcas. Solo en la apertura autorizada desde P/L se inicializa
  el lector con el instrumento para ajustar la vista y reemplazar los
  estudios en esa instancia de TradingView. Los mensajes de actualización
  no habilitan esa acción. No guarda diseños ni consulta reportes de cuenta.
  Se revisan CSP, frames y exposición a otras extensiones.
  La ausencia de CSP conserva los valores predeterminados de Chrome MV3.
- free-files.json enumera cada archivo autorizado. Cada incorporación requiere
  revisión individual; las guardas inspeccionan también src/public ignorados y dist.
- Los workflows requieren Actions fijadas a SHA completo, checkout sin credenciales,
  token de lectura, runners efímeros y timeout. No se permiten triggers privilegiados
  ni expresiones de GitHub interpoladas directamente en shell.
- Gitleaks examina todo el historial alcanzable y zizmor los workflows en modo offline.
  scripts/security/tools.json fija versiones y SHA-256 de releases oficiales para
  Windows/Linux x64; los hashes se comprueban antes de extraer o ejecutar los binarios.
  Se requiere tar y acceso a GitHub. Dependabot no actualiza este JSON: cada actualización
  de herramientas requiere revisar versión, asset y digest oficiales en ambas plataformas.
  CI informa la regla y el commit sin imprimir valores ni rutas de archivos.
- El hook de pre-push revisa secretos, datos personales y adjuntos en los
  commits salientes. El chequeo obligatorio de CI revisa también el rango
  entrante. [Instalación y revisión de capturas](docs/contribuir-privacidad.md).

No se copian excepciones de Premium: cualquier hallazgo de este historial debe
revisarse por separado. Un secreto real requiere revocación/rotación e investigación;
borrarlo del archivo actual no lo elimina del historial. Una excepción futura debe
limitarse al fingerprint del falso positivo revisado, sin excluir archivos ni reglas.
El escaneo git local no incluye cambios sin commit; CI sí incluye el commit del PR.

## Verificación local

Node ^24.15.0 o >=26.0.0, según el requisito de jsdom 30; Node 25 no está
soportado. CI verifica únicamente Node 24, la versión de referencia para
desarrollo y compilación.

```powershell
npm ci --ignore-scripts --no-audit
npm run security:check
npm run security:tools
npm audit --audit-level=moderate
npm test
npm run package:free
node scripts/security/check-policy.mjs --dist
```

## Activación en GitHub

Repositorio objetivo: ChuchoCoder/ChuchoTriz. Usar siempre --repo explícito al
configurar con gh. Los archivos se activan al fusionarse en main; el PR permite
comprobar los checks antes de esa incorporación.

Configuración prevista y verificada por API durante la entrega:

- Dependabot alerts y security updates habilitados; sin auto-merge.
- Secret Scanning y Push Protection de GitHub habilitados.
- Actions exige SHA completo, token por defecto de lectura y no puede aprobar PRs.
- main exige PR, resolución de conversaciones y checks al día, sin force-push ni
  borrado, aplicando las reglas también al administrador:
  - Free validation (Node 24)
  - Dependency audit (.)
  - Extension security policy and source
  - Workflow analysis and secret scan
- CODEOWNERS contiene exclusivamente @chuchocoder para todo el repositorio.
  Se requieren cero aprobaciones y no se exige revisión de CODEOWNERS: GitHub
  impide que el autor apruebe su propio PR y existe un único propietario humano.
  Los checks siguen siendo obligatorios; no se configura un bypass general.

Este repositorio es público y puede proteger main con GitHub Free. Los ajustes
remotos se verifican por separado: estos archivos no habilitan por sí solos la
protección de rama, alertas ni la política global de Actions.

## Alcance

Estos controles reducen riesgos; no garantizan detectar malware, vulnerabilidades
desconocidas ni todas las formas de inyección. El lint no realiza análisis
interprocedural completo. Mantener revisión del diff, dependencias, permisos,
scripts y de las propias guardas. Los hashes fijan bytes o commits, no su confiabilidad.
La validación automática no sustituye comprobar la extensión cargada en Chrome
ni autoriza operaciones de trading. No se modifica el código operativo ni la UI.

Adaptado del PR #56 de ChuchoCoder/ChuchoTriz-premium, head
adb33af0243df309413af9a58b0ef6a7bc05f222, conservando el contrato estricto de Free.

## Referencias oficiales

- [Seguridad de Actions](https://docs.github.com/en/actions/reference/security/secure-use)
- [Protección de ramas](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
- [Aprobaciones de PRs](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews)
- [Dependabot](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference)
- [npm ci](https://docs.npmjs.com/cli/commands/npm-ci/)
- [Chrome CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy)
- [Gitleaks](https://github.com/gitleaks/gitleaks)
- [zizmor](https://docs.zizmor.sh/)
