# AFEX Plus — Automatización E2E (Playwright)

Suite E2E de AFEX Plus con `@playwright/test` como único runner (descubrimiento, ejecución, fixtures, reintentos, reportes y evidencias son nativos). Las Skills de IA solo analizan, generan y reparan tests; no ejecutan nada por su cuenta.

## Si eres una IA: qué leer y en qué orden
Lee **solo** esto, en este orden, y lo demás bajo demanda. Con eso puedes decidir qué ejecutar y ejecutarlo sin explorar el repo.
| # | Qué | Para qué |
|---|---|---|
| 1 | **`CLAUDE.md`** (archivo maestro) | Cómo abrir la conversación (qué flujos puedes hacer y qué pedir al usuario), qué ejecutar según lo que pidan, cómo armar un flujo nuevo, qué comandos crean giros reales y las reglas que no se negocian. Claude Code lo carga solo; en otra herramienta, léelo tú primero |
| 2 | **Esta guía**: «Puesta en marcha (primera vez)» y «plus-web en `BASE_URL`» | Solo si hay que instalar o configurar, o para saber qué plus-web hay en el puerto 3000 |
| 3 | **`.context/TAREAS.md`** | Qué tareas ya están automatizadas y cómo ejecutarlas. Se consulta **antes** de explorar o crear tests |
| 4 | **`npm run suite:find -- <términos>`** (o `-- --flujos`) | Qué tests existen y qué flujos cubren. **No abras los specs** |
| 5 | Si te dan una tarea con ID: **`tasks/<ID>/task.md`** → `PRUEBAS.md` (si la tarea lo tiene) → `execution.md` («Estado vigente» si existe) → `findings.md` | Objetivo, reglas y casos, última ejecución de cada caso y defectos abiertos. Es local y no va a git |
| 6 | Bajo demanda: **`.context/app-context.md`** («Cobertura de flujos», flujos y servicios), **`troubleshooting.md`** (si algo falla), **`lessons-learned.md`**, **`sql-reference.md`** (consultas de solo lectura) | Conocimiento de la app y de staging; una sola fuente de verdad, no lo copies a otros archivos |
| 7 | Para crear o reparar tests: **`.claude/skills/e2e-orchestrator/SKILL.md`** y, según el rol, `e2e-explorer`, `e2e-test-generator`, `e2e-test-healer`; el código sigue **`playwright-tester-pom`** | Si tu herramienta no carga skills, léelas como instrucciones |

**No leas:** los specs, los reportes HTML (`report.html`, `playwright-report/`), `evidence/` o `tasks/<ID>/evidence/` completos ni `node_modules`. Para saber por qué falló la última corrida usa `npm run results:summary`. Tampoco leas ni imprimas `.env` (tiene credenciales): la plantilla es `.env.example`.

**Antes de ejecutar nada, comprueba y pregunta al usuario:**
1. ¿El comando crea giros reales? (la tabla de `CLAUDE.md` lo dice). Si sí, **pide confirmación** en cada ejecución.
2. Los valores reales (`API_BEARER_TOKEN`, el usuario de AfexChangeWeb AG de plus-web, `CONNECT_*`) los entrega el usuario: no los inventes. **La caja la abre una persona y tú no puedes comprobarla**: pregunta si está abierta antes de cualquier test que recaude.
3. `npm run front:check -- --expect <rama>`: qué plus-web hay en el puerto 3000. Nunca lo levantes ni le cambies la rama.
4. No hagas commit ni push sin que te lo pidan, no borres evidencia de giros y no crees `.md` fuera de `.context/` y `tasks/<ID>/`.
5. Al terminar, `npm run check` y, si cerraste una tarea, actualiza su fila de `.context/TAREAS.md`.

## Puesta en marcha (primera vez)
Guía para dejar el proyecto funcionando desde cero y ejecutar las primeras pruebas. Hay **dos programas**: este repo (los tests) y **plus-web** (el front que se prueba; lo levanta quien prueba, este repo nunca lo hace). Los tests de giro (`@giro`) **crean giros reales en staging** y no se pueden borrar.

### 1. Este repositorio
```bash
git clone <url-del-repositorio>
cd afex-plus-playwright
npm ci
npx playwright install chromium
cp .env.example .env
```
- Hace falta Node 22, Git y una red desde la que se alcance staging (las APIs de AWS y el ACW de QA).
- Si la red de AFEX inspecciona TLS con su CA interna, «Transferencias» (SVT) se abre vacío y el navegador muestra `ERR_CERT_AUTHORITY_INVALID`: pon `IGNORE_HTTPS_ERRORS=1` en `.env` (cualquier valor lo enciende; déjalo vacío para apagarlo).
- `front:check` encuentra la carpeta de plus-web leyendo el proceso del puerto, y eso solo funciona en Linux. En macOS o Windows define `PLUS_WEB_DIR=/ruta/a/plus-web`.

### 2. Variables de este repo (`.env`, no va a git)
| Variable | Qué poner | Notas |
|---|---|---|
| `BASE_URL` | `http://localhost:3000/` | El plus-web a probar (ver paso 3). Si no responde, los tests de UI se **omiten** con «No se puede conectar a …» |
| `URL_REMITTANCE_API`, `URL_CLIENTS_API`, `URL_AFEX_SERVICES`, `URL_PRICING_API` | las de `.env.example` | Son de staging; no las cambies |
| `API_BEARER_TOKEN` | el bearer de la API de remesas (lo entrega el equipo) | Con él el código pide solo el access token. Nunca en `.env.example` ni en git. Sin él no corren los tests de la API de remesas |
| `API_USER_ID`, `API_USER_NAME` | usuario que firma el giro del test API «crear giro hasta PRE-GIRO» (`@giro`) | Sin `API_USER_ID` ese test se omite |
| `CONNECT_URL`, `CONNECT_USER`, `CONNECT_PASSWORD` | credenciales de Connect (QA) | Solo para `@connect`; sin ellas el test se omite |
| `HEADLESS` | `1` para correr sin ventana | `CI=1` también, pero además activa reintentos y trace |
| `SEED`, `TEST_AMOUNT`, `TEST_COUNTRY`, `STOP_AT_CREATE`, `SERVICE_CHECK`, `FAULT_CONFIRM_CUT` | opcionales | Datos repetibles, monto o país de los specs legacy, parar Terrapay en el `create`, desactivar la revisión del giro (`SERVICE_CHECK=0`) y simular un `confirm` cortado. Detalle en `.env.example` |
| `SLACK_WEBHOOK_URL`, `REPORT_PORT` | opcionales | Solo para `npm run notify` y `report:serve` |

Variables útiles al invocar: `TASK=<ID>` (evidencia y reporte en `tasks/<ID>/`) y `PLUS_WEB_DIR`.

### 3. plus-web (lo levantas tú)
```bash
cd ../plus-web
git checkout <rama de la tarea> && git pull   # AGR-13030: feature/AGR-13030-b
npm i
cp .env.example .env                          # solo la primera vez; completa las variables de abajo
npm run dev                                   # queda en http://localhost:3000/
```
plus-web es un servidor de desarrollo (Vite): sirve **lo que haya en su carpeta en ese momento**, con sus cambios sin commit. No cambies de rama mientras corren las pruebas y revisa siempre `npm run front:check` (ver «plus-web en `BASE_URL`»). Las variables `VITE_` se leen al arrancar: si las cambias, reinicia `npm run dev`.

**Variables del `.env` de plus-web que importan para las pruebas** (los valores reales los entrega el equipo; no los pegues en documentos ni en git):
| Variable | Valor | Para qué sirve |
|---|---|---|
| `VITE_USE_DUMMY_USER` | `true` | Salta el login con un usuario simulado y hace que plus-web use el usuario de ACW de las dos variables siguientes |
| `VITE_AFEXCHANGEWEB_USER_ID_PARAM` y `VITE_AFEXCHANGEWEB_USER_RUT_PARAM` | **ID y RUT del usuario de AfexChangeWeb AG** (el cajero de pruebas) | Con ellos plus-web pide el token de ACW (`set-token`) para recaudar (`collect`), buscar giros y ver su detalle. **La caja que hay que abrir (paso 4) es la de este usuario.** Sin ellas plus-web no puede pedir el token de ACW y no se puede recaudar |
| `VITE_AFEXCHANGEWEB_USER_SIMULATED` | `false` | Con `true` el pago de giros no llama a la API y solo muestra «Simulación de pago»: los tests no sirven |
| `VITE_AFEXCHANGEWEB_URL_SYNC`, `VITE_AFEXCHANGEWEB_USER_IP` | los de `.env.example` de plus-web (o los que indique el equipo) | URL del ACW del ambiente de QA y IP del puesto |
| `VITE_USE_BIOMETRICS`, `VITE_USE_BIOMETRICS_MOCK`, `VITE_USE_FINGERPRINT_MOCK` | `true` los tres | Biometría simulada: con ellas se validó la suite |
| `VITE_STUBS_ENABLED` | `false` | Sin mocks: el front llama a las APIs reales de staging |
| `VITE_USE_DYNAMO_ENVIRONMENT` | `false` | Valor con el que se validó la suite |
| `VITE_CAN_EDIT_TRANSFER` | `true` | Habilita «Editar» en el detalle del giro |
| `VITE_PRINTING_API_URL` y `VITE_PRINTING_API_KEY` | opcionales | Sin ellas «Imprimir» (reimpresión) termina en error: es la razón por la que CP048 no se automatiza |

Qué recaudaciones se hacen en AFEX+ y cuáles siguen en ACW lo deciden parámetros del ambiente (`afexchangeweb.USE_LEGACY_COLLECT_*`), que no están en ningún `.env`; por eso los giros en CLP con tarjeta se cobran en ACW y no se prueban aquí (C-N08).

### 4. Abrir la caja (obligatorio antes de recaudar)
- **Qué:** el usuario de AfexChangeWeb AG del paso 3 debe tener la **caja abierta** (y la jornada) en la sucursal de pruebas, y esa sucursal debe tener POS. Es una acción manual en AFEX+/ACW: este repo no la abre.
- **Cuándo:** al empezar cada jornada y cada vez que la sesión o la caja caduquen. Para cotizar (`@quote`, `npm run test:safe`) no hace falta.
- **Si está cerrada:** `collect` responde 400 `AAG_AUTH_ERROR` «Autenticación. Requiere apertura de Caja»; el front muestra «Es necesario abrir una caja para habilitar la recaudación» y el giro ya creado queda en **PRE-GIRO** sin recaudar (un giro real huérfano). Ábrela y repite el test.
- **A mitad de una corrida:** un 400 `AAG_AUTH_ERROR` «Afex+ Auth. isValid : false» significa que la sesión o la caja dejaron de ser válidas (pasó en CP006 el 2026-12-03): vuelve a abrirla y repite solo ese test.

### 5. Comprobar antes de ejecutar
1. `npm run check`: tipos, ESLint, listado de la suite y un tag por dimensión de flujo. Debe terminar sin errores.
2. `npm run front:check -- --expect <rama>`: qué plus-web hay en el puerto 3000 (rama, commit, cambios sin commit, si está al día). Sale con código 1 si no coincide.
3. Caja abierta (paso 4) y plus-web arriba en `BASE_URL`.

### 6. Primeras ejecuciones
```bash
npm run test:safe                                  # solo cotiza: no crea giros
npm run tags -- api "!giro"                        # lógica y API sin giros
HEADLESS=1 npm run tags -- pe-b01 --front <rama>   # UN giro real (Perú · BCP · efectivo): pide confirmación antes
npm run results:summary                            # por qué falló la última corrida (no abras los HTML)
npm run clean                                      # borra los desechables (test-results, playwright-report…)
```
Para un trabajo con ID (evidencia, notas y reporte propios): `npm run task -- init <ID>` y luego `npm run tags -- <tags> --task <ID>`. El ID admite letras, números, `-` y `_`.

### 7. Qué tener en cuenta al crear giros reales
- **Una confirmación por ejecución**, `workers: 1` y nunca en CI (el workflow de GitHub excluye `@giro`).
- **Horario hábil y con una persona presente:** AM01/AM02 (monto alto: alguien aprueba la tarea de Cumplimiento) y GetNet (CP038: se paga en la terminal).
- **Duplicados:** el sistema rechaza el mismo remitente + monto + fecha + beneficiario. Los montos salen aleatorios y repetibles (`SEED`); no repitas un caso con el mismo monto el mismo día.
- **Cliente y datos de prueba** están en `tests/data/` (por país y agente); no uses clientes reales.
- **Terrapay** está fuera de la regresión; con `STOP_AT_CREATE=1` cada test deja un PRE-GIRO real.
- **La evidencia es el único registro de los giros reales:** `evidence/` y `tasks/<ID>/evidence/` no se borran a mano; `npm run clean -- --evidence` solo con `--task <ID>` y tras `--dry-run`. `tasks/` y `.env` están fuera de git.
- **Vouchers y boletas:** el lote asíncrono de contabilidad no corre solo en QA y funciona con el giro en CAPTACION; las consultas SQL y las anulaciones en ACW o Afexpress las hace una persona (ver `.context/sql-reference.md`).
- **No cambies aserciones ni subas timeouts** para hacer pasar un test: un fallo del ambiente se reporta como tal.

### 8. Si algo falla
| Síntoma | Causa más probable | Qué hacer |
|---|---|---|
| Los tests de UI salen **omitidos** («No se puede conectar a …») | plus-web no corre en `BASE_URL` | Levantarlo (paso 3) y revisar `BASE_URL` |
| `collect` 400 «Requiere apertura de Caja» o «Afex+ Auth. isValid : false» | Caja cerrada o sesión vencida | Abrir la caja del usuario de ACW AG (paso 4) y repetir |
| La recaudación falla aunque la caja está abierta | `VITE_AFEXCHANGEWEB_USER_ID_PARAM` o `_RUT_PARAM` vacíos o de otro usuario, o `VITE_AFEXCHANGEWEB_USER_SIMULATED=true` | Corregir el `.env` de plus-web y reiniciar `npm run dev` |
| El front trae otra rama o le faltan cambios | Alguien cambió la carpeta de plus-web (se observó un `checkout` diario a `main`; causa sin confirmar) | `npm run front:check`; usar `--front <rama>` para no ejecutar con la versión equivocada |
| `confirm` cortado a ~29 s (`net::ERR_FAILED`, «Valide el giro en ACW») o `collect` 504 | Límite conocido de staging | El flujo se recupera solo (reintenta y busca el giro); no es un defecto del test |
| `confirm` 400 «No se pudo obtener el archivo caf» | Folios de boleta agotados en staging | Falla del ambiente (`infraestructura`): avisar al equipo; no tocar el test |
| `ERR_CERT_AUTHORITY_INVALID` o «Transferencias» vacío | Red con inspección TLS | `IGNORE_HTTPS_ERRORS=1` |
| Test de API omitido | Falta `API_BEARER_TOKEN` o `API_USER_ID` | Completarlos en `.env` |

Más problemas de staging en `.context/troubleshooting.md`; flujos y servicios en `.context/app-context.md` («Cobertura de flujos»); qué ejecutar según lo que pidan, en `CLAUDE.md`.

## Requisitos
- Node 22 · `npm ci` · `npx playwright install chromium`
- `.env` (ver `.env.example`): `BASE_URL`, `URL_REMITTANCE_API` y `API_BEARER_TOKEN` (bearer de la API de remesas: con él el código pide solo el access token; nunca va en `.env.example`, que se sube a git). El test API «crear giro hasta PRE-GIRO» (`@giro`) además necesita `API_USER_ID` (cabecera `x-afex-user-id`) y, opcional, `API_USER_NAME`; sin `API_USER_ID` se omite. La API de transfers ya no se usa.
- **plus-web levantado** en `BASE_URL` (por defecto `http://localhost:3000/`; no lo levanta este repo y si no responde los tests UI se omiten). Con qué versión corre y si trae los últimos cambios: ver «plus-web en BASE_URL».
- Los tests `@giro` **crean giros reales en staging**: cada uno deja un giro (su código queda en el reporte, anotación `giro`). No hay forma de borrarlos desde la UI.

## Comandos
| Comando | Qué hace |
|---|---|
| `npm test` | Suite completa (chromium + api). Crea giros |
| `npm run test:safe` | Solo `@quote`: cotiza, no crea giros |
| `npm run test:ui` · `npm run test:api` | Solo el proyecto chromium · solo el proyecto api (incluye el test API que crea un giro hasta PRE-GIRO) |
| `npm run test:quick` | Como `npm test` con reporter de línea (sin reporte HTML) |
| `npm run test:sepa-eur` | Validación EUR de SEPA (`@quote`, no crea giros) con 3 workers, Allure y aviso a Slack |
| `npm run test:giro` | Solo `@giro` |
| `npm run tags -- <tag> [<tag> …]` | Ejecuta por tags (ver «Ejecutar por tags»); `--list` solo lista |
| `npx playwright test --project=chromium --grep "@peru"` | Equivalente nativo para un solo tag o un título |
| `npm run suite:find -- peru efectivo` | Busca tests por términos (sin términos: resumen de la suite) |
| `npm run suite:find -- --flujos` | Mapa de flujos: destino · agente · envío · recaudación, con sus tests y casos. `--check` exige un tag por dimensión (lo corre `npm run check`) · `--json` |
| `npm run front:check` | Qué plus-web responde en `BASE_URL`: rama, commit, cambios sin commit y si está al día con su remoto. `-- --expect <rama>` lo exige · `-- --serves <archivo>:<texto>` comprueba por HTTP qué código entrega · `-- --offline` (ver «plus-web en BASE_URL») |
| `npm run results:summary` | Fallidos de la última corrida: una línea cada uno (causa, giro, evidencia); `-- --detalle` trae el error completo |
| `npm run logs` | Registro de ejecuciones (`logs/ejecuciones.jsonl`, local): una línea por corrida; `-- --last` · `-- <id>` detalle · `--failures` · `--giros` · `--inestables` · `--task <ID>` |
| `npm run suite:find -- --menu` | Qué se puede ejecutar hoy, una línea por destino (agentes, envío, recaudación, tests) |
| `npm run service:check -- --task <ID>` | Revisa en el servicio de remesas (solo lectura) los giros de la evidencia de la tarea: estado, `collectedACW` y campos que difieren de lo que vio el front; agrega la revisión al historial de cada `service-detail.json`. Opciones: `--run <corrida>` · `--giro <código>` · `--limit N` · `--no-write`. Código de salida 1 si hay diferencias (ver «Revisión en el servicio») |
| `npm run report:html` / `npm run report:agr-13030` | Reporte nativo / reporte consolidado de montos del ticket AGR-13030 (se genera en `tasks/AGR-13030/evidence/report.html`; el script ya fija `TASK=AGR-13030`). El reporte vigente queda en `tasks/AGR-13030/reportes/` |
| `npm run report:vouchers` | Análisis de los vouchers contables (V6) con los CSV de BD de `tasks/AGR-13030/evidence/manual/bd/` (`giros.csv`, `voucher.csv`) y la evidencia de la app: se genera en `tasks/AGR-13030/evidence/vouchers-analisis.html`; el vigente queda en `tasks/AGR-13030/reportes/`. Suma los giros hechos a mano con Connect (`manual/giros-connect.json` + los `*-connect.csv`) y deja su resultado para `report:agr-13030` |
| `npm run explore -- --grep "EC-GY"` | Vuelca el formulario de un destino nuevo (`form-discovery`, no crea giros). `flow-discovery` (p. ej. `--grep "CP025"`) avanza hasta la recaudación y **sí crea PRE-GIROS reales** en staging |
| `npm run task -- init <ID>` · `npm run tags -- <tags> --task <ID>` · `npm run task -- report <ID>` · `npm run task -- flow <ID> <nombre>` · `npm run task -- promote <ID> <nombre>` | Carpeta local de la tarea, ejecución asociada a ella y su reporte (ver «Tareas») |
| `npm run report:f7` | Informe de F7 (vouchers de giros con promocode) de las dos rondas: cada giro verificado contra las reglas de F7 con los CSV de BD de `tasks/AGR-13030-F7*/evidence/manual/bd/`; se genera en `tasks/AGR-13030-F7-R2/evidence/informe-f7.html`, y `vouchers-f7.html` con las líneas de cada voucher de ACW y de Giros |
| `npm run report:serve` | Sirve `allure-report/` en el puerto 4040 |
| `npm run test:notify` · `npm run test:full` · `npm run notify` | Corre chromium con `ALLURE=1` y notifica a Slack aunque haya fallos · lo mismo con todos los proyectos · solo genera Allure y notifica lo último |
| `npm run check` | Tipos + ESLint + listado de la suite + un tag por dimensión en cada flujo |
| `npm run typecheck` · `npm run lint` · `npm run lint:fix` | Solo tipos · ESLint (con y sin autocorrección) |
| `npm run clean` · `npm run clean -- --evidence --dry-run` | Borra desechables · poda `evidence/` (ver política) |
| `npm run clean -- --evidence --latest` | Deja solo la última ejecución de cada caso: borra corridas y reportes anteriores, poda `allure-results/` y reescribe `evidence/pins.json`; anota los giros borrados en `evidence/giros-creados-anteriores.csv` (agregar `--dry-run` para ver antes qué borra) |

Defaults: `workers: 1` (un test a la vez; `--workers=N` solo si se quiere paralelizar), timeout 240 s por test, `retries: 2` solo con `CI=1` (los describes `@giro` fijan `retries: 0`: un reintento crearía otro giro real). Sin ventana: `HEADLESS=1` (`CI=1` también lo activa, pero suma reintentos y trace). `IGNORE_HTTPS_ERRORS=1` (opcional, apagado por defecto) hace que el navegador del test acepte certificados no confiables: se necesita cuando la red de AFEX inspecciona TLS y SVT queda vacío (`ERR_CERT_AUTHORITY_INVALID`, ver `.context/troubleshooting.md`). Firefox y webkit existen como proyectos opcionales (`--project=firefox`). **Datos aleatorios reproducibles** (montos, nombres del beneficiario, ID de cartola): salen de una semilla única por invocación que queda en `scenario.json` (`seed`); `SEED=<valor> npm run tags -- …` repite la ejecución con los mismos datos (y `TEST_AMOUNT` fija el monto de todos). Un mismo lote no repite monto y beneficiario porque la semilla cambia en cada invocación.

## Ejecutar por tags
`npm run tags -- <tag> [<tag> …]` arma el `--grep` y lanza `playwright test` (runner nativo, sin intermediarios). Se ejecutan los tests que tengan **todos** los tags; `a,b` dentro de un tag significa «a o b»; `!tag` excluye; `--list` solo muestra qué correría; cualquier otra opción pasa a Playwright (`--headed`, `--workers=2`…). Agregar `giro` (crea giros reales) o `quote` (solo cotiza) deja claro qué se ejecuta.

**Cuatro dimensiones identifican un flujo** y cada test de giro lleva exactamente un tag de cada una (vocabulario único en `tests/data/flow-taxonomy.ts`; `npm run suite:find -- --flujos` las muestra y `--check` lo exige):

| Dimensión | Pregunta | Tags |
|---|---|---|
| Destino | ¿a qué país? | `peru` `ecuador` `bolivia` `colombia` `venezuela` `chile` y los de Europa (`espana` `alemania` `estonia`…); `europa` es la región, no cuenta como destino |
| Agente | ¿quién paga? | `bcp` `interbank` `yape` `afexpay` (Perú) · `guayaquil` `delgado` (Ecuador) · `ganadero` (Bolivia) · `bancow` (Colombia) · `cbpay` (Venezuela) · `casamatriz` (Chile) · `moneygram` (varios) · `terrapay` (Europa) |
| Envío | ¿cómo recibe el beneficiario? | `efectivo` `deposito` `wallet` |
| Recaudación | ¿cómo paga el cliente en caja? | `rec-efectivo` `rec-tbk-credito` `rec-tbk-debito` `rec-getnet` `rec-transferencia` (el prefijo `rec-` evita chocar con `efectivo` del envío) |

Otros tags (no son dimensión):

| Otros | Tags |
|---|---|
| Tipo | `giro` (crea giro real, también el test API de crear giro hasta PRE-GIRO) `quote` `cotizador` `error-path` `api` `remittance-api` `service-check` |
| Promocode | `promo-descuento1` `promo-descuento5` `promo-costo01` `promo-giroclub2` |
| Ticket / caso | `agr-13030` · un escenario: `cp001` … `cp072` |
| Regresión | `regression` (hoy sin escenarios marcados; la regresión de AGR-13030 se ejecuta con `agr-13030`): la fijas tú por escenario (`regression: true` en `tests/data/<país>.data.ts`) o con `{ tag: "@regression" }` en un test; no depende de la tarea. Ej.: `npm run tags -- regression peru` |

| Quiero ejecutar | Comando |
|---|---|
| Giros a Perú con BCP | `npm run tags -- peru bcp giro` |
| Un flujo exacto (destino · agente · envío · recaudación) | `npm run tags -- peru bcp efectivo rec-tbk-debito` (CP037) |
| Todo lo que se cobra con GetNet o con transferencia | `npm run tags -- rec-getnet` · `npm run tags -- rec-transferencia` |
| Todo lo que se envía por wallet | `npm run tags -- wallet` |
| Giros a Perú con Interbank | `npm run tags -- peru interbank` |
| Perú con BCP **o** Interbank (coma = «o») | `npm run tags -- peru bcp,interbank` |
| Giros a Europa con Terrapay | `npm run tags -- europa terrapay` |
| Giros a Perú con Terrapay | `npm run tags -- peru terrapay` (hoy 0 tests: Terrapay solo está automatizado para Europa; al agregar el flujo con esos tags, el mismo comando lo ejecuta) |
| Ecuador con Delgado Travel | `npm run tags -- ecuador delgado` |
| Venezuela por wallet | `npm run tags -- venezuela wallet` |
| Un promocode en todos los países | `npm run tags -- promo-descuento5` |
| Uno o varios escenarios del cotizador | `npm run tags -- cp042` · `npm run tags -- cp001,cp042` |
| Todo el cotizador de un país | `npm run tags -- bolivia cotizador` |
| Perú sin Yape | `npm run tags -- peru giro "!yape"` |
| Solo ver qué correría | agregar `--list`: `npm run tags -- peru bcp --list` |

El formato nativo equivalente de «Perú con BCP» es `npx playwright test --project=chromium --grep "(?=.*@peru(?:\s|$))(?=.*@bcp(?:\s|$))"`. Tags disponibles y cantidad de tests: `npm run suite:find`.

## Tareas (`tasks/<ID>/`)
Cada tarea (AGR-13030…) tiene una carpeta local **ignorada por git**: `task.md` (objetivo y criterios) · `execution.md` (comandos y resultados por corrida) · `findings.md` (hallazgos verificados) · `evidence/` · `report/index.html`.

| Quiero | Comando |
|---|---|
| Crear la carpeta | `npm run task -- init AGR-13030 "Giros a Perú"` (no pisa lo que ya existe) |
| Ejecutar la tarea | `npm run tags -- peru bcp --task AGR-13030` (o `TASK=AGR-13030 npx playwright test …`). La evidencia queda en `tasks/AGR-13030/evidence/`; al terminar deja `report/index.html` (+ `results-<corrida>.json`) y una fila en `execution.md` |
| Rehacer el reporte | `npm run task -- report AGR-13030` (última corrida de la tarea) · `--results tasks/AGR-13030/report/results-<corrida>.json` (una archivada) |
| Podar su evidencia | `npm run clean -- --evidence --task AGR-13030 --dry-run` (mismas protecciones de giros reales) |
| Crear un flujo propio de la tarea | `npm run task -- flow AGR-13030 mi-flujo --tipo giro` (o `quote`, que solo cotiza): borrador en `tasks/AGR-13030/specs/` con `TODO` por completar; se ejecuta con `npm run tags -- mi-flujo --task AGR-13030` |
| Pasarlo a la suite | `npm run task -- promote AGR-13030 mi-flujo` verifica sin mover nada; con `--apply` lo mueve a `tests/` (solo con confirmación del usuario) |

**Un flujo propio nace como borrador local y solo entra a la suite si el usuario lo confirma.** `promote` exige: ningún `TODO`, nombres libres en `tests/`, **2 corridas verdes consecutivas de cada test** en el registro de ejecuciones (`--min-pasadas N`) y, al aplicar, `npm run check` limpio (tipos, ESLint y las 4 dimensiones de tags); si el check falla, deja todo como estaba. Los criterios para que un test no sea inestable están en `.claude/skills/playwright-tester-pom/SKILL.md`, regla 14.

El reporte muestra tarea, fecha, ambiente, flujos, PASS/FAIL/SKIP, tiempos, esperado (anotación `esperado` de los escenarios), obtenido, error y las capturas del paso donde falló. **Atención:** `tasks/` no está en git y `tasks/<ID>/evidence/` es el único registro de los giros reales de esa tarea: no se borra a mano, y `clean` solo la toca con `--task <ID>`. Las corridas sin `--task` escriben en `evidence/`, como antes. Los tests y POMs no se copian a la tarea: solo se ejecutan desde `tests/`.

## Flujos automatizados
| Spec | Flujo y escenarios | Tags | Giro real |
|---|---|---|---|
| `peru.spec.ts` | BCP efectivo (USD) y Yape wallet (PEN) con monto sorteado + Afex Pay depósito y wallet con datos reales, todos por datos (`PE-B01`, `PE-Y01`, `PE-A01`, `PE-W01…PE-W03`) · 22 escenarios del cotizador (BCP, Interbank; incluye efectivo mixto USD + CLP CP035 y TBK crédito/débito CP036/CP037) | `@peru @giro` (+ `@cotizador @agr-13030`) | sí |
| `venezuela.spec.ts` | Cbpay depósito y wallet × (enviar con tarifa, sin tarifa, recibir VEF, promocode), por datos (`VE-D01…VE-W04`, monto sorteado con semilla) · 3 escenarios del cotizador | `@venezuela @cbpay @giro` | sí |
| `ecuador.spec.ts` | Cotizador y cadena de montos: 10 escenarios (Banco de Guayaquil, Delgado Travel) | `@ecuador @cotizador @agr-13030 @giro` | sí |
| `bolivia.spec.ts` | Cotizador y cadena de montos: 2 escenarios (Banco Ganadero) | `@bolivia @cotizador @agr-13030 @giro` | sí |
| `colombia.spec.ts` | Cotizador y cadena de montos: 3 escenarios (Banco W) | `@colombia @cotizador @agr-13030 @giro` | sí |
| `alto-monto.spec.ts` | 3.500 USD a Colombia y Bolivia con MoneyGram: si el `create` exige Cumplimiento, **espera a que una persona apruebe la tarea**; si no lo exige, lo anota y sigue (hasta 20 min; el código sale como `[CUMPLIMIENTO] …`) | `@alto-monto @cumplimiento @moneygram @giro` (sin `@agr-13030`) | sí |
| `getnet.spec.ts` | Recaudación con GetNet (CP038): llega hasta «Recaudar» y **espera a que una persona pague en la terminal** (hasta 15 min; el aviso sale como `[GETNET] … PAGUE AHORA …`) | `@getnet @terminal @peru @giro` (sin `@agr-13030`) | sí |
| `transferencia.spec.ts` | Transferencia bancaria (CP040, C-F08): recauda, queda PRE-GIRO con los datos bancarios y **acepta la transferencia en «Transferencias» (SVT)**; todo automático | `@transferencia @svt @peru @agr-13030 @giro` | sí |
| `terrapay-europe.spec.ts` | Terrapay SEPA: 11 países × (enviar USD, recibir EUR) + Estonia empresa/persona | `@europa @terrapay @giro` | sí |
| `sepa-eur-validation.spec.ts` | El selector «Monto a Recibir» permite EUR (21 países) | `@quote @sepa` | no |
| `feelookup.spec.ts` | Cotizaciones a Perú · error forzado en `create` | `@quote` · `@error-path` | no |
| `api/specs/remittance-api.spec.ts` | API de remesas: access token (válido e inválido), detalle de un giro existente, el detalle exige `x-afex-branch-code`, y **cotizar → campos → crear giro hasta PRE-GIRO** con revisión en el servicio | `@api @remittance-api` (+ `@giro` el que crea) | 1 (solo si hay `API_USER_ID`) |
| `api/specs/service-check.spec.ts` | Lógica de la revisión en el servicio (qué es avance del giro y qué inconsistencia); sin red | `@api @service-check` | no |

**Validaciones principales:** el flujo completo termina con código de giro `/ZB\d\w+/`; si el `confirm` se corta, la recaudación se reintenta (el front ofrece «Reintentar» mientras el giro sigue en PRE-GIRO) o, si el giro ya quedó recaudado, se recupera abriéndolo desde «Buscar giros» y el test continúa con una observación (`tasks/AGR-13030/PRUEBAS.md` §1.4; `FAULT_CONFIRM_CUT=1` simula el corte para validarlo, crea un giro real; `STOP_AT_CREATE=1` termina los tests de Terrapay en el `create`, con el giro en PRE-GIRO y sin recaudar, para validar solo lo propio del agente: crea un giro real); en los escenarios del cotizador (`@cotizador`, ticket AGR-13030) el reporte consolidado compara la cadena de montos cotización → resumen → recaudación → giro → detalle → comprobante/DTE (V1–V9 de `tasks/AGR-13030/PRUEBAS.md`; V6, V8 y V9 son manuales).

## Revisión en el servicio (API de remesas)
Con `URL_REMITTANCE_API` y `API_BEARER_TOKEN` en `.env`, cada test que crea un giro lo revisa al cerrar: consulta `GET /v1/remittance/{giro}/detail` directamente (sin pasar por la UI) y lo compara con el detalle que ya había visto el front. El resultado queda en la anotación `service-check`, en `serviceCheck` de `scenario.json` y en `service-detail.json` (historial de revisiones + último detalle). Es de solo lectura y **nunca hace fallar el test**; `SERVICE_CHECK=0` la desactiva.
- **Autenticación:** el bearer de `.env` pide un access token (`POST /v1/oauth/access-token` con `AFEX` y la sucursal 31 = ZB); cada llamada lleva ese token y `x-afex-branch-code: ZB`. El código lo pide una vez por corrida y lo renueva si el servicio responde 401.
- **Qué marca:** `diferencias` = campos distintos que no son de avance del giro (posible inconsistencia entre lo que mostró la UI y lo que guarda el servicio); los campos de avance (`state`, `history`, `pin`, fechas de aviso/envío…, lista `PROGRESS_FIELDS` en `utils/helpers/serviceCheck.helper.ts`) se informan aparte. La referencia es el detalle que consultó el front; si no lo hay y el giro sigue en PRE-GIRO, la respuesta del `create`. `no-disponible` = no se pudo consultar (un giro inexistente también responde 400).
- **Más tarde:** `npm run service:check -- --task <ID>` repite la consulta sobre los giros de la tarea (por ejemplo, para ver si pasaron de CAPTACION a ENVIO o si un PRE-GIRO sigue sin recaudar).
- Si cambias el valor de `API_BEARER_TOKEN`, no lo dejes en `.env.example`.

## plus-web en `BASE_URL`
Los tests UI abren el front que responde en `BASE_URL` (`.env`; por defecto `http://localhost:3000/`). Cómo se lee: `utils/config/env.ts` toma `BASE_URL` → la fixture `app` (`tests/fixtures/index.ts`) hace `page.goto(BASE_URL)` antes de cada test y lo **omite** con «No se puede conectar a …» si no responde (no hay reintento ni arranque). Este repo nunca levanta ni cambia de rama plus-web: es un servidor de desarrollo (Vite) del usuario y sirve **lo que haya en su carpeta en ese momento** (rama, commit y cambios sin commit).

Para asegurarse de que tiene los últimos cambios (solo lectura; no hace `fetch`, `pull` ni `checkout`):
| Quiero | Comando |
|---|---|
| Ver qué versión sirve el puerto 3000 | `npm run front:check`: encuentra el proceso que escucha en el puerto, toma su carpeta (`/proc/<pid>/cwd`; otra: `PLUS_WEB_DIR=/ruta/a/plus-web`) y muestra rama, commit, cambios sin commit y si coincide con `origin/<rama>` (`git ls-remote`, sin traer nada) |
| Exigir una rama o commit | `npm run front:check -- --expect feature/AGR-13030-b` (código 1 si no coincide) |
| Comprobar qué código entrega de verdad | `npm run front:check -- --serves src/plus-aplicaciones/views/feelookup/steps/CollectView.store.ts:collectionAmountCLP`: pide el archivo a Vite y cuenta el texto; es la prueba definitiva, sea cual sea la rama |
| No ejecutar si la versión no es la esperada | `npm run tags -- <tags> --front feature/AGR-13030-b` (sale antes de crear ningún giro) |

`npm run tags` ya muestra la versión antes de cada corrida con UI (con avisos si está atrasada, divergida o con cambios sin commit) y la deja en el reporte de la tarea («Front (plus-web)») y en `results.json` (`config.metadata.front`). Una corrida con `npx playwright test` directo no la registra. La rama correcta depende de la tarea: **AGR-13030 necesita `feature/AGR-13030-b`** (trae `collectionAmountCLP`/`USD`, redondeo y formato de moneda); el resto de los flujos, la que el usuario indique (normalmente `main`). Hallazgo del 2026-12-14: el puerto 3000 servía `main` (49cbbaba), que **no** tiene esos 7 commits (`collectionAmountCLP`: 0 apariciones en lo que entrega Vite contra 4 en la rama); ver `.context/troubleshooting.md`.

## Evidencias y política de almacenamiento
| Artefacto | Dónde | Cuándo se genera | Vida |
|---|---|---|---|
| Trace, captura y video nativos | `test-results/` | solo tests fallidos | se borra en cada corrida |
| Reporte HTML nativo + `results.json` | `playwright-report/`, `test-results/` | siempre | se regenera |
| Allure (solo para Slack) | `allure-results/`, `allure-report/` | solo con `ALLURE=1` (`npm run test:notify`, `test:full`) | se regenera |
| Evidencia de negocio: capturas por etapa, llamadas de red (sin tokens), `scenario.json` | `evidence/<corrida>/<id>/`, o `tasks/<ID>/evidence/<corrida>/<id>/` si la corrida lleva `--task <ID>` | tests que toman capturas (`ScenarioFlow`), los que **fallen** y los que crean un giro | durable, fuera de git |
| Reportes vigentes de AGR-13030 (una sola carpeta): `report.html` (cifras), `vouchers-analisis.html` + `vouchers-resultado.json` (vouchers) y `report-anulacion.html` (anulaciones) | `tasks/AGR-13030/reportes/` | `npm run report:agr-13030` y `npm run report:vouchers` (salen a `evidence/`; al publicar se copian a `reportes/` y se borran los anteriores). `report-anulacion.html` **no tiene generador** (armado a mano el 2026-12-07, solo C-A01, C-A04, C-A06, C-A07 y C-A10): no se puede regenerar | los reportes de cifras y vouchers son regenerables (verificado el 2026-12-11: difieren solo en la fecha); el de anulaciones no, así que no se borra |
| Resultados de BD Giros y Contabilidad exportados por QA (giro y voucher de cada caso) | `tasks/AGR-13030/evidence/manual/bd/giros.csv` y `voucher.csv` | a mano, con las consultas Q1–Q4 de `.context/sql-reference.md` desde SSMS | los lee `npm run report:vouchers`; volver a exportar cuando el proceso por lotes genere los vouchers pendientes |
| Comprobante de Envío impreso aportado por QA (monto, cargo, total, monto a recibir) | `tasks/AGR-13030/evidence/manual/<id>/comprobante-envio.json` | a mano, desde la captura del comprobante | el reporte lo compara en V3 y V7 solo si su `codigo` es el del giro del caso |
| Reporte completo, última ejecución de cada caso (sin `pins.json`) | `tasks/AGR-13030/evidence/<archivo>.html` | `npm run report:agr-13030 -- --no-pins --out <archivo>.html` | regenerable |
| Reporte parcial (solo algunas corridas, sin `pins.json`) | `tasks/AGR-13030/evidence/<archivo>.html` | `npm run report:agr-13030 -- --runs <corrida>,<corrida> --out <archivo>.html` | regenerable |

Los tests que pasan sin pedir capturas ni crear un giro no dejan archivos; los que crean un giro dejan siempre `scenario.json` (con `createdGiro`) aunque pasen, porque es el único registro durable del giro. La carpeta de evidencia de cada test queda anotada como `evidence` en el reporte nativo (no se adjunta, para no duplicar archivos). `npm run clean -- --evidence` conserva por escenario solo la ejecución que usa el reporte consolidado (la fijada en `evidence/pins.json` o la última con giro).

**Errores funcionales vs infraestructura:** al fallar, el test se anota con `failure-kind` (`funcional`, `infraestructura`, `automatización`, `desconocido`) según el mensaje y la red capturada (`utils/helpers/failureKind.helper.ts`). Es una heurística: sirve para priorizar, no para dictaminar.

## Estructura
```
tests/fixtures/    test + expect extendidos (POMs, flujos, evidence, app)
tests/ui/page/     Page Objects · tests/ui/flows/ recaudación con reintento y giro dirigido por datos
tests/ui/specs/    specs por país y por ticket · tests/api/specs/ · tests/explore/ (exploración, no es suite)
tests/data|types/  datos y tipos (escenarios por país en `<país>.data.ts`) · utils/{config,constants,helpers}/ · scripts/ (catálogo, resumen, limpieza, reporte, Slack)
tasks/             espacio local de cada tarea (ignorado por git): su plan, evidencia y reportes (AGR-13030: `PRUEBAS.md` y `reportes/`) · scripts/task.ts lo crea y genera su reporte
.context/          conocimiento central, una sola fuente de verdad: app-context.md · sql-reference.md · troubleshooting.md · lessons-learned.md · TAREAS.md (registro)
.claude/skills/    Skills de IA
```

## Extender
1. Giro dirigido por datos: agregar un `QuoteScenario` a `<PAÍS>_SCENARIOS` en `tests/data/<país>.data.ts` (el spec del país lo recoge solo; modelo: `ecuador.spec.ts`). País nuevo: `<país>.data.ts` + `<país>.spec.ts` + una línea en `tests/data/quote-scenarios.ts`.
2. Giro por país: agregar un `GiroScenario` a `tests/data/<país>.data.ts` (monto fijo o `randomAmount(id, moneda)`; beneficiario real en `recipient`) y ejecutarlo en el spec del país con `scenarioFlow.run(sc)`; modelo: `VENEZUELA_DEPOSITO`. Venezuela y Perú ya van por datos; Terrapay aún tiene flujos a mano (migración P3 en curso).
3. Siempre: etiquetar con las cuatro dimensiones (`@giro`/`@quote`, destino, agente, envío, recaudación). Los escenarios de datos ya lo hacen solos (`scenarioOptions`/`giroOptions`; la recaudación sale de `collectForm`); un país nuevo se agrega a `FLOW_DIMENSIONS.destino` y un agente nuevo a `tests/data/agents.data.ts` (o a `FLOW_DIMENSIONS.agente`) en `tests/data/flow-taxonomy.ts`. Registrar la tarea en `.context/TAREAS.md` y correr `npm run check` (falla si a un test de giro le falta o le sobra una dimensión).

## Asistencia por IA (Skills en `.claude/skills/`)
`CLAUDE.md` es el archivo maestro para la IA (el orden de lectura completo está al principio de este README, «Si eres una IA»): qué ejecutar según lo que pidan y las reglas que no se negocian. Registro de tareas ya automatizadas y cómo ejecutarlas: `.context/TAREAS.md`. El conocimiento central (reglas, consultas SQL, problemas de staging, aprendizajes) está en `.context/`; las skills lo leen bajo demanda.
`e2e-orchestrator` recibe la historia, consulta `suite:find` y decide reutilizar, ejecutar un subconjunto o crear tests, coordinando `e2e-explorer` (plan), `e2e-test-generator` (código) y `e2e-test-healer` (diagnóstico y reparación). Convenciones de código: `playwright-tester-pom`.
