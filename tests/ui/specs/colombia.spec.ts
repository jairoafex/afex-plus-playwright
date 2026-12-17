import { test } from "../../fixtures";
import { COLOMBIA_MONEYGRAM, COLOMBIA_SCENARIOS } from "../../data/colombia.data";
import { giroOptions, scenarioOptions } from "../../data/scenario-defaults";
import { COLLECT_POLICY } from "../../../utils/constants/timeouts";

// Cotizador y cadena de montos (AGR-13030): cotización → resumen → recaudación → giro → detalle.
test.describe("Colombia — cotizador y cadena de montos", { tag: ["@colombia", "@cotizador", "@agr-13030", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0, timeout: COLLECT_POLICY.TEST_TIMEOUT });

  for (const sc of COLOMBIA_SCENARIOS) {
    test(`${sc.id} | ${sc.name}`, scenarioOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});

// Efectivo con MoneyGram y monto bajo fijo (datos: COLOMBIA_MONEYGRAM).
test.describe("Colombia — MoneyGram efectivo", { tag: ["@colombia", "@giro", "@efectivo", "@moneygram"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0 });

  for (const sc of COLOMBIA_MONEYGRAM) {
    test(sc.name, giroOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});
