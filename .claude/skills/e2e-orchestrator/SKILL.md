---
name: e2e-orchestrator
description: Punto de entrada para probar una historia de usuario o armar un flujo E2E nuevo de AFEX Plus con Playwright (analizar criterios, evaluar viabilidad, reutilizar o crear tests, ejecutar, reportar). Usar cuando se entregue una historia/ticket, se pida un flujo de pruebas nuevo o se pida correr o ampliar pruebas E2E.
---

# E2E Orchestrator

Playwright ejecuta; las skills solo analizan, generan y reparan. Leer lo mínimo: no abrir specs, POMs completos, reportes ni `evidence/` salvo que el paso lo pida.

## Enfoque QA (siempre)
- **Escenario bien definido:** precondiciones · pasos · datos · resultado esperado **observable** (código de giro, monto, estado, mensaje) · ¿crea giro real? Sin resultado esperado observable no es automatizable: pedirlo.
- **Trazabilidad:** tarea → escenario → test → ejecución (`npm run logs`). Nada se da por bueno sin una ejecución registrada.
- **Estabilidad antes que cantidad:** un flujo inestable no entra a la suite (criterios: `playwright-tester-pom`, regla 14).
- **No inventar:** los hechos salen de la evidencia; lo demás es hipótesis y se marca.

## Viabilidad (responder antes de construir un flujo)
| Pregunta | Si la respuesta es no |
|---|---|
| ¿Se maneja desde plus-web (o la API) con datos fijables? | no viable |
| ¿El resultado esperado se ve en la UI o la API (giro, monto, estado)? | parcial: lo que está en ACW, BD, DTE, vouchers o nota de crédito se verifica a mano (`.context/app-context.md`, «Cobertura de flujos») |
| ¿Necesita una persona, la caja o un horario (GetNet, Cumplimiento, AM01/AM02)? | parcial: solo con el usuario presente |
| ¿Choca con un bloqueo conocido (folios CAF, impresión, nota de crédito)? | parcial o no viable hasta que se corrija (`.context/troubleshooting.md`) |
| ¿Crea giros reales? | confirmación por ejecución; cada ejecución es un giro nuevo (no repetir remitente + monto + beneficiario el mismo día) |

Respuesta: `viable · parcial (qué queda manual) · no viable`, la razón en una línea y cuántos giros reales crearía.

## Flujo
| # | Paso | Quién | Lectura mínima |
|---|------|-------|----------------|
| 1 | Extraer criterios (AC1…ACn) y flujos de la historia | orquestador | solo la historia |
| 2 | Consultar `.context/TAREAS.md` (¿ya existe la tarea?) y la suite: `npm run suite:find -- <país> <agente> <método>` | orquestador | esa tabla y la salida del comando |
| 3 | Decidir según la tabla de cobertura | orquestador | — |
| 4 | Explorar si faltan campos o pantallas | `e2e-explorer` | ver su skill |
| 5 | Generar o actualizar tests. Flujo nuevo de una tarea: borrador en `tasks/<ID>/specs/` (`npm run task -- flow <ID> <nombre>`) | `e2e-test-generator` | ver su skill |
| 6 | Ejecutar con Playwright (comandos abajo); con ID de tarea, siempre con `--task <ID>` | orquestador | — |
| 7 | Leer la salida resumida del runner; si hay fallos, `npm run results:summary` → `e2e-test-healer` (máx. 3 ciclos por test) | healer | solo el resumen |
| 8 | Reportes: tarea → `tasks/<ID>/report/index.html` (lo deja `--task`) · `npm run report:html` (nativo) · `npm run report:agr-13030` (montos AGR-13030) | orquestador | no abrirlos |
| 9 | Flujo nuevo estable (2 corridas verdes seguidas): preguntar si lo quiere permanente; solo con su confirmación `npm run task -- promote <ID> <nombre> --apply` | orquestador | — |
| 10 | Actualizar la fila de la tarea en `.context/TAREAS.md` y entregar resumen | orquestador | — |

## Tarea con ID (AGR-13030…): carpeta local `tasks/<ID>/` (ignorada por git)
1. `npm run task -- init <ID> "título"` crea `task.md`, `execution.md` y `findings.md`. Completar `task.md` (objetivo, AC) con la historia.
2. Contexto: `.context/TAREAS.md` + `suite:find`. Anotar en `execution.md` los tests seleccionados y por qué.
3. Ejecutar: `npm run tags -- <tags> --task <ID>`. La evidencia queda en `tasks/<ID>/evidence/` (el único registro de los giros reales: no borrarla; `clean` solo la toca con `--task <ID>`). Al terminar deja el reporte en `tasks/<ID>/report/` y una fila en `execution.md`.
4. Fallos: clasificar con la evidencia (funcional · automatización · datos · ambiente · integración · timeout · inestable · desconocida). Solo hechos verificados en `findings.md`; lo no confirmado, como **hipótesis**.
5. Giros reales creados: `npm run service:check -- --task <ID>` los revisa en el servicio de remesas (solo lectura: estado, `collectedACW`, campos distintos de lo que vio el front); al cerrar cada test ya queda en la anotación `service-check`. Una inconsistencia va a `findings.md` con los campos y valores de `service-detail.json`.
6. No copiar tests ni POMs de la suite a `tasks/`; solo flujos nuevos propios en `tasks/<ID>/specs/`. Respuesta breve: `Tarea · Ejecución (flujo, tests, PASS, FAIL) · Hallazgo · Reporte: tasks/<ID>/report/ · Estado`.

## Cobertura
| Resultado de `suite:find` | Acción |
|---|---|
| Hay tests para todos los AC | No crear nada: ejecutar con `npm run tags` |
| Cubre parte | Generar solo el delta (mismo spec, datos nuevos) |
| No hay nada | Explorer → Generator (test en el spec del país o `QuoteScenario` nuevo en `tests/data/<país>.data.ts`) |
| Existe pero la UI cambió | Healer |

## Ejecutar (runner nativo, nunca otro)
```bash
npm run tags -- peru bcp giro      # todos los tags a la vez; "!tag" excluye; --list solo lista
npm run tags -- cp042              # un escenario del cotizador
npm run test:safe                  # @quote: no crea giros
npm test                           # suite completa (chromium + api)
```
- Los tests `@giro` crean giros **reales** en staging: pedir confirmación antes de ejecutarlos, salvo autorización explícita en la conversación.
- `workers: 1` por defecto; paralelo solo si el usuario lo pide. El usuario levanta plus-web (`BASE_URL`).

## Delegación
Cada rol puede correr en un subagente con contexto aislado: pasar solo el brief (`Objetivo · AC · tests reutilizables archivo:línea · restricciones`) y recibir solo su resultado (plan, diff resumido o diagnóstico).

## Entrega final (≤ 12 líneas)
Cobertura (AC → tests reutilizados/nuevos) · Resultados (ok / fallidos / omitidos + giros creados) · Hallazgos clasificados (funcional · infraestructura · automatización) · Pendientes. Una línea por test y la causa en una línea; el detalle solo si lo piden: `npm run logs -- <id>`.

## Reglas
- Nunca marcar como OK lo que no se ejecutó; decirlo.
- No cambiar aserciones para que un test pase: un defecto funcional se reporta.
- Convenciones de código: skill `playwright-tester-pom`. Comandos y flujos: `README.md`.
