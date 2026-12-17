import { test } from "../../fixtures";
import { ECUADOR_MONEYGRAM, ECUADOR_SCENARIOS } from "../../data/ecuador.data";
import { giroOptions, scenarioOptions } from "../../data/scenario-defaults";
import { COLLECT_POLICY } from "../../../utils/constants/timeouts";

// Cotizador y cadena de montos (AGR-13030): cotización → resumen → recaudación → giro → detalle.
test.describe("Ecuador — cotizador y cadena de montos", { tag: ["@ecuador", "@cotizador", "@agr-13030", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0, timeout: COLLECT_POLICY.TEST_TIMEOUT });

  for (const sc of ECUADOR_SCENARIOS) {
    test(`${sc.id} | ${sc.name}`, scenarioOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});

// Efectivo con MoneyGram y monto bajo fijo (datos: ECUADOR_MONEYGRAM).
test.describe("Ecuador — MoneyGram efectivo", { tag: ["@ecuador", "@giro", "@efectivo", "@moneygram"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0 });

  for (const sc of ECUADOR_MONEYGRAM) {
    test(sc.name, giroOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});
