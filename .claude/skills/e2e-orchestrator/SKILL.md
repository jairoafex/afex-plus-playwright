---
name: e2e-orchestrator
description: Punto de entrada para probar una historia de usuario de AFEX Plus con Playwright (analizar criterios, reutilizar o crear tests, ejecutar, reportar). Usar cuando se entregue una historia/ticket o se pida correr o ampliar pruebas E2E.
---

# E2E Orchestrator

Playwright ejecuta; las skills solo analizan, generan y reparan. Leer lo mínimo: no abrir specs, POMs completos, reportes ni `evidence/` salvo que el paso lo pida.

## Flujo
| # | Paso | Quién | Lectura mínima |
|---|------|-------|----------------|
| 1 | Extraer criterios (AC1…ACn) y flujos de la historia | orquestador | solo la historia |
| 2 | Consultar `.context/TAREAS.md` (¿ya existe la tarea?) y la suite: `npm run suite:find -- <país> <agente> <método>` | orquestador | esa tabla y la salida del comando |
| 3 | Decidir según la tabla de cobertura | orquestador | — |
| 4 | Explorar si faltan campos o pantallas | `e2e-explorer` | ver su skill |
| 5 | Generar o actualizar tests | `e2e-test-generator` | ver su skill |
| 6 | Ejecutar con Playwright (comandos abajo); con ID de tarea, siempre con `--task <ID>` | orquestador | — |
| 7 | `npm run results:summary`; si hay fallos → `e2e-test-healer` (máx. 3 ciclos por test) | healer | solo el resumen |
| 8 | Reportes: tarea → `tasks/<ID>/report/index.html` (lo deja `--task`) · `npm run report:html` (nativo) · `npm run report:agr-13030` (montos AGR-13030) | orquestador | no abrirlos |
| 9 | Actualizar la fila de la tarea en `.context/TAREAS.md` y entregar resumen | orquestador | — |

## Tarea con ID (AGR-13030…): carpeta local `tasks/<ID>/` (ignorada por git)
1. `npm run task -- init <ID> "título"` crea `task.md`, `execution.md` y `findings.md`. Completar `task.md` (objetivo, AC) con la historia.
2. Contexto: `.context/TAREAS.md` + `suite:find`. Anotar en `execution.md` los tests seleccionados y por qué.
3. Ejecutar: `npm run tags -- <tags> --task <ID>`. La evidencia queda en `tasks/<ID>/evidence/` (el único registro de los giros reales: no borrarla; `clean` solo la toca con `--task <ID>`). Al terminar deja el reporte en `tasks/<ID>/report/` y una fila en `execution.md`.
4. Fallos: clasificar con la evidencia (funcional · automatización · datos · ambiente · integración · timeout · inestable · desconocida). Solo hechos verificados en `findings.md`; lo no confirmado, como **hipótesis**.
5. Giros reales creados: `npm run service:check -- --task <ID>` los revisa en el servicio de remesas (solo lectura: estado, `collectedACW`, campos distintos de lo que vio el front); al cerrar cada test ya queda en la anotación `service-check`. Una inconsistencia va a `findings.md` con los campos y valores de `service-detail.json`.
6. No copiar tests ni POMs a `tasks/`. Respuesta breve: `Tarea · Ejecución (flujo, tests, PASS, FAIL) · Hallazgo · Reporte: tasks/<ID>/report/ · Estado`.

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

## Entrega final (≤ 25 líneas)
Cobertura (AC → tests reutilizados/nuevos) · Resultados (ok / fallidos / omitidos + giros creados) · Hallazgos clasificados (funcional · infraestructura · automatización) · Pendientes.

## Reglas
- Nunca marcar como OK lo que no se ejecutó; decirlo.
- No cambiar aserciones para que un test pase: un defecto funcional se reporta.
- Convenciones de código: skill `playwright-tester-pom`. Comandos y flujos: `README.md`.
