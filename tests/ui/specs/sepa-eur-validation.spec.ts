import { test } from "../../fixtures";
import { SEPA_EUR_VALIDATION_COUNTRIES } from "../../data/sepa-eur-validation.data";
import { env } from "../../../utils/config/env";
import { slug } from "../../data/flow-taxonomy";

// Solo cotiza (no crea giros): seguro de ejecutar en cualquier momento.
test.describe("SEPA — Validación EUR en Monto a Recibir", { tag: ["@quote", "@sepa", "@europa"] }, () => {
  for (const { countryName } of SEPA_EUR_VALIDATION_COUNTRIES.filter((c) => !env.testCountry || c.countryName === env.testCountry)) {
    test.describe(countryName, { tag: `@${slug(countryName)}` }, () => {
      test("Validar que el selector Monto a Recibir permite seleccionar EUR", async ({ feelookupPage }) => {
        test.setTimeout(60_000);

        await feelookupPage.typeCountry(countryName);
        await feelookupPage.selectMethodPayment("Depósito");
        await feelookupPage.clickOnAmountType("Recibir");
        await feelookupPage.selectReceiveCurrencyEUR();
        await feelookupPage.expectReceiveCurrencyIsEUR();
      });
    });
  }
});
