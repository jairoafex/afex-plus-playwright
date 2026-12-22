---
name: e2e-test-generator
description: Rol Test Generator — convierte escenarios aprobados en tests Playwright/TypeScript reutilizando POMs, fixtures y flujos; los etiqueta y los deja listados en la suite. Usar tras el plan del Explorer.
---

# E2E Test Generator

**Entrada:** plan aprobado (solo los escenarios «nuevo»). **Salida:** tests listados en la suite, con `npm run check` limpio. Convenciones: `playwright-tester-pom` (leerla antes de escribir).

## Pasos
0. **Flujo nuevo de una tarea:** `npm run task -- flow <ID> <nombre> --tipo giro|quote` crea `tasks/<ID>/specs/<nombre>.spec.ts` y `.data.ts` con `TODO` en lo que falta definir. Se completa siguiendo los pasos de abajo (datos solo en el `.data.ts`; imports desde `../../../tests/…`), se ejecuta con `npm run tags -- <nombre> --task <ID>` y **no se toca la suite** hasta `npm run task -- promote` (con confirmación del usuario).
1. Elegir la forma más corta:
   - Giro de efectivo/depósito dirigido por datos → agregar un `QuoteScenario` a `<PAÍS>_SCENARIOS` en `tests/data/<país>.data.ts`; el spec del país lo ejecuta solo con `scenarioFlow.run(sc)` (modelo: `ecuador.spec.ts`). País nuevo: `<país>.data.ts` + `<país>.spec.ts` + una línea en `tests/data/quote-scenarios.ts`.
   - Flujo por país → agregar un `test()` al `describe` del país (modelo: `peru.spec.ts`).
2. Ver la API de los POMs sin leerlos enteros: `grep -n "async " tests/ui/page/<archivo>.ts`. Si falta un método, crearlo en el POM existente antes de usarlo.
3. Reutilizar `beneficiaryPage.continueFromSummary()` y `collectionFlow.collectCash()`; no repetir bloques de recaudación ni de resumen.
4. Etiquetar: `@giro` o `@quote`, país, agente/método, ticket. Los escenarios heredan agente, método, promocode e id (`@cp042`) de `scenarioOptions`; agentes nuevos en `tests/data/agents.data.ts`.
5. Independencia: cada test arranca con la fixture `app`; sin estado compartido ni orden entre tests; datos aleatorios solo con semilla (`randomAmount`, `seed.helper.ts`).
6. Validar: `npm run check` y `npm run tags -- <tag nuevo> --list` (confirma que quedó en la suite). Un borrador de tarea se valida con `npm run tags -- <nombre> --task <ID> --list` y se tipa y revisa con `npm run check`.
   **Definición de listo** (regla 14 de `playwright-tester-pom`): sin esperas fijas, datos reproducibles, resultado esperado observable y 2 corridas verdes seguidas.
7. Ejecutar solo con autorización si es `@giro`; si falla → `e2e-test-healer`.
8. Dejar una fila nueva o actualizada en `.context/TAREAS.md` (tarea, cómo ejecutarla, dónde están datos y spec).

## No hacer
Specs por agente individual, esperas arbitrarias, selectores frágiles (xpath por posición), datos hardcodeados en el spec, tocar la arquitectura o duplicar utilidades existentes (`grep` antes de crear).
