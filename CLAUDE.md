# AFEX Plus — Playwright E2E · archivo maestro

Único runner: `@playwright/test`. Este archivo dice **qué ejecutar** y las reglas que no se negocian; los comandos completos están en `README.md` y el conocimiento en `.context/` (una sola fuente de verdad: no lo copies a otros archivos).

## Qué ejecutar según lo que pidan
| Si piden… | Ejecuta | ¿Crea giros reales? |
|---|---|---|
| Historia de usuario, ticket o ampliar pruebas | skill `e2e-orchestrator` (roles `e2e-explorer`, `e2e-test-generator`, `e2e-test-healer`; convenciones en `playwright-tester-pom`) | según lo que ejecute |
| Instalar y configurar el proyecto desde cero (`.env`, plus-web y su usuario de AfexChangeWeb AG, abrir la caja) | README, «Puesta en marcha (primera vez)» | no |
| Saber qué tests existen | `npm run suite:find -- <términos>` (no abras specs). Tareas ya automatizadas: `.context/TAREAS.md` | no |
| Cotizar sin crear nada | `npm run test:safe` · un país: `npm run tags -- quote peru` | no |
| Qué flujos hay | `npm run suite:find -- --flujos`: mapa destino · agente · envío · recaudación con sus tests y casos. Cobertura completa (también lo manual y lo sin mapear): `.context/app-context.md`, «Cobertura de flujos» | no |
| Un flujo concreto (giros reales) | combina las 4 dimensiones: `npm run tags -- peru bcp efectivo rec-tbk-debito giro` (destino · agente · envío · recaudación; varios tags = todos a la vez; `a,b` = «a o b»; `!tag` excluye; `--list` solo lista) | **sí: pedir confirmación** |
| Qué plus-web hay en el puerto 3000 y si trae los últimos cambios | `npm run front:check` (rama, commit, cambios locales, si está al día con el remoto) · `-- --expect <rama>` lo exige · `npm run tags -- <tags> --front <rama>` no ejecuta si no coincide | no |
| Un escenario | `npm run tags -- cp042` | según el escenario |
| Regresión de AGR-13030 | `npm run tags -- agr-13030` (el tag `regression` hoy no tiene tests: nadie marcó escenarios) | **sí** |
| Una tarea con ID (AGR-13030…) | `npm run task -- init <ID>` y luego `npm run tags -- <tags> --task <ID>`; notas, evidencia y reporte quedan en `tasks/<ID>/` | según los tags |
| Terrapay solo hasta el `create` | `TEST_COUNTRY="España" STOP_AT_CREATE=1 npm run tags -- europa terrapay` (comprobar antes con `--list`: cada test deja un PRE-GIRO real) | **sí** |
| Lógica de la suite, sin giros | `npm run tags -- api "!giro"` (el test API «crear giro hasta PRE-GIRO» sí crea uno) | no |
| Por qué falló la última corrida | `npm run results:summary` (no leas reportes HTML ni `evidence/` completos) | no |
| Revisar giros en el servicio de remesas | `npm run service:check -- --task <ID>` (solo lectura; también corre solo al cerrar cada test con giro) | no |
| Mapear un destino o flujo nuevo | `npm run explore -- --grep "<clave>"`: `form-discovery` no crea giros, `flow-discovery` **sí** (PRE-GIROS) | según la sonda |
| Reportes de AGR-13030 | `npm run report:agr-13030` · `npm run report:vouchers` · F7 (vouchers con promocode, dos rondas; genera `informe-f7.html` y `vouchers-f7.html`): `npm run report:f7` | no |
| Limpiar | `npm run clean` (solo desechables; `--evidence` solo con `--task <ID>` y tras `--dry-run`) | no |
| Cerrar un cambio | `npm run check` (tipos + ESLint + listado de la suite) | no |

Cada test de giro lleva **un tag por dimensión** (vocabulario en `tests/data/flow-taxonomy.ts`): destino `@peru`… · agente `@bcp`… · envío `@efectivo` `@deposito` `@wallet` · recaudación `@rec-efectivo` `@rec-tbk-credito` `@rec-tbk-debito` `@rec-getnet` `@rec-transferencia`. `npm run check` lo verifica.

Variables útiles: `HEADLESS=1` · `TASK=<ID>` · `PLUS_WEB_DIR` (repo de plus-web si no corre local) · `SEED=<valor>` (repite los datos aleatorios) · `TEST_AMOUNT` · `TEST_COUNTRY` · `STOP_AT_CREATE=1`. Credenciales y URLs en `.env` (plantilla `.env.example`; `API_BEARER_TOKEN` nunca va en ella).

## Reglas
- Los tests `@giro` crean giros **reales** en staging (también el test API `remittance-api` hasta PRE-GIRO y las etapas `collect`/`wire` de `explore`): una confirmación del usuario por ejecución. `workers: 1`. AM01/AM02 (monto alto) y GetNet (CP038) solo en horario hábil y con el usuario presente.
- Nunca levantes ni cambies de rama plus-web: lo hace el usuario (`BASE_URL`, por defecto `http://localhost:3000/`). Antes de ejecutar giros, mira qué versión sirve (`front:check`): AGR-13030 necesita `feature/AGR-13030-b`; el 2026-12-14 el puerto 3000 servía `main`, que no trae esos cambios. La API de transfers no se usa.
- `tasks/<ID>/evidence/` es el único registro de los giros reales: no se borra a mano ni se poda sin pedirlo. `tasks/` está ignorada por git.
- No cambies aserciones para hacer pasar un test ni subas timeouts para ocultar un problema. Un fallo del ambiente se reporta como tal (p. ej. el `confirm` con «No se pudo obtener el archivo caf» sale como `infraestructura`); las hipótesis no son hechos.
- Terrapay está fuera de la regresión por decisión del usuario.
- No crees `.md` nuevos fuera de `.context/` y `tasks/<ID>/`. No hagas commit ni push sin que te lo pidan.

## Dónde está cada cosa
`.context/`: `app-context.md` flujos, servicios y endpoints · `sql-reference.md` consultas SQL de solo lectura · `troubleshooting.md` problemas de staging · `lessons-learned.md` aprendizajes · `TAREAS.md` registro de tareas (actualízalo al terminar una). El plan de pruebas de AGR-13030 (reglas, casos y criterios del reporte) es de esa tarea: `tasks/AGR-13030/PRUEBAS.md`; a `.context/` solo sube lo que sirve a todos los flujos.
