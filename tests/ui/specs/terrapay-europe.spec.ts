import { test } from "../../fixtures";
import { EU_BENEFICIARIES } from "../../data/terrapay-europe.data";
import { CLIENT_NAME, CLIENT_COMPANY_NAME, GIRO_CODE_PATTERN } from "../../data/common.data";
import { getRetryAmount } from "../../../utils/helpers/retryAmount.helper";
import { env } from "../../../utils/config/env";
import { slug } from "../../data/flow-taxonomy";

test.describe("Europa — Terrapay Depósito", { tag: ["@europa", "@terrapay", "@deposito", "@rec-efectivo", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático (p. ej. con CI=1) crearía otro.
  test.describe.configure({ retries: 0 });

  for (const data of Object.values(EU_BENEFICIARIES)
    .flat()
    .filter((d) => d.countryName !== "Estonia")
    .filter((d) => !env.testCountry || d.countryName === env.testCountry)
  ) {
    test.describe(`${data.countryName} — ${data.beneficiaryType}`, { tag: `@${slug(data.countryName)}` }, () => {

      test("Crear giro Terrapay cotizando monto a enviar en USD con nuevo beneficiario", async ({ feelookupPage, beneficiaryPage, transferDetailsPage, collectionFlow }) => {
        const sendAmount = getRetryAmount(env.testAmount ?? "150", test.info().retry);

        await feelookupPage.typeCountry(data.countryName);
        await feelookupPage.selectMethodPayment("Depósito");
        await feelookupPage.clickOnAmountType("Enviar");
        await feelookupPage.typeAmountToSend(sendAmount!);
        await feelookupPage.clickOnSearchQuotations();
        await feelookupPage.typeClient(CLIENT_NAME);
        await feelookupPage.clickOnClientFound();
        await feelookupPage.clickOnClientNotPresent();

        await feelookupPage.selectAgentQuote("Terrapay", "Depósito");
        await feelookupPage.clickOnBtnNext();

        await beneficiaryPage.checkBeneficiaryForm();
        await beneficiaryPage.clickOnRegisterNewBeneficiary();
        await beneficiaryPage.typeRealBeneficiaryName(data.name);
        await beneficiaryPage.typeRealBeneficiarySurname(data.surname);
        await beneficiaryPage.typeBeneficiaryType(data.beneficiaryType);
        await beneficiaryPage.typeBeneficiaryCity(data.city);
        await beneficiaryPage.typeAccountNumber(data.iban);
        await beneficiaryPage.typeBankAuto(data.bankName);
        await beneficiaryPage.typePurposeSelect(data.purpose);
        await beneficiaryPage.typeSourceFunds(data.sourceFunds);
        await beneficiaryPage.typeBeneficiaryRelation(data.relation);
        await beneficiaryPage.clickOnContinue();

        await beneficiaryPage.continueFromSummary();

        if (await collectionFlow.stopAtCreateIfRequested()) return;

        await collectionFlow.collectCash("EXCHANGE");

        await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
      });

      test("Crear giro Terrapay cotizando monto a recibir en EUR con nuevo beneficiario", async ({ feelookupPage, beneficiaryPage, transferDetailsPage, collectionFlow }) => {
        const receiveAmount = getRetryAmount(env.testAmount ?? "100", test.info().retry);

        await feelookupPage.typeCountry(data.countryName);
        await feelookupPage.selectMethodPayment("Depósito");
        await feelookupPage.clickOnAmountType("Recibir");

        if (data.usesNativeReceiveCurrency) {
          // Países con moneda local distinta al EUR (ej: Hungría con HUF)
          await feelookupPage.selectReceiveCurrencyEUR();
        }

        await feelookupPage.typeAmountToReceive(receiveAmount!);
        await feelookupPage.clickOnSearchQuotations();
        await feelookupPage.typeClient(CLIENT_NAME);
        await feelookupPage.clickOnClientFound();
        await feelookupPage.clickOnClientNotPresent();

        await feelookupPage.selectAgentQuote("Terrapay", "Depósito");
        await feelookupPage.clickOnBtnNext();

        await beneficiaryPage.checkBeneficiaryForm();
        await beneficiaryPage.clickOnRegisterNewBeneficiary();
        await beneficiaryPage.typeRealBeneficiaryName(data.name);
        await beneficiaryPage.typeRealBeneficiarySurname(data.surname);
        await beneficiaryPage.typeBeneficiaryType(data.beneficiaryType);
        await beneficiaryPage.typeBeneficiaryCity(data.city);
        await beneficiaryPage.typeAccountNumber(data.iban);
        await beneficiaryPage.typeBankAuto(data.bankName);
        await beneficiaryPage.typePurposeSelect(data.purpose);
        await beneficiaryPage.typeSourceFunds(data.sourceFunds);
        await beneficiaryPage.typeBeneficiaryRelation(data.relation);
        await beneficiaryPage.clickOnContinue();

        await beneficiaryPage.continueFromSummary();

        if (await collectionFlow.stopAtCreateIfRequested()) return;

        await collectionFlow.collectCash("EXCHANGE");

        await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
      });
    });
  }

  test.describe("Estonia — empresa remitente", { tag: "@estonia" }, () => {
    const estoniaEmpresa = EU_BENEFICIARIES.Estonia[0];
    const estoniaPersona = EU_BENEFICIARIES.Estonia[1];

    test("Crear giro Terrapay a Estonia cotizando monto a enviar en USD con nuevo beneficiario empresa", async ({ feelookupPage, beneficiaryPage, transferCollectionPage, transferDetailsPage, collectionFlow }) => {
      const sendAmount = getRetryAmount(env.testAmount ?? "150", test.info().retry);

      await feelookupPage.typeCountry(estoniaEmpresa.countryName);
      await feelookupPage.selectMethodPayment("Depósito");
      await feelookupPage.clickOnAmountType("Enviar");
      await feelookupPage.typeAmountToSend(sendAmount!);
      await feelookupPage.clickOnSearchQuotations();
      await feelookupPage.typeClient(CLIENT_COMPANY_NAME);
      await feelookupPage.clickOnClientFound();

      await feelookupPage.selectAgentQuote("Terrapay", "Depósito");
      await feelookupPage.clickOnBtnNext();

      await beneficiaryPage.checkBeneficiaryForm();
      await beneficiaryPage.clickOnRegisterNewBeneficiary();
      await beneficiaryPage.typeRealBeneficiaryName(estoniaEmpresa.name);
      await beneficiaryPage.typeRealBeneficiarySurname(estoniaEmpresa.surname);
      await beneficiaryPage.typeBeneficiaryType(estoniaEmpresa.beneficiaryType);
      await beneficiaryPage.typeBeneficiaryCity(estoniaEmpresa.city);
      await beneficiaryPage.typeAccountNumber(estoniaEmpresa.iban);
      await beneficiaryPage.typeBankAuto(estoniaEmpresa.bankName);
      await beneficiaryPage.typePurposeSelect(estoniaEmpresa.purpose);
      await beneficiaryPage.typeSourceFunds(estoniaEmpresa.sourceFunds);
      await beneficiaryPage.clickOnContinue();

      await beneficiaryPage.expectSummaryTransferVisible();
      await transferCollectionPage.clickOnRecaudarGiro();

      if (await collectionFlow.stopAtCreateIfRequested()) return;

      await collectionFlow.collectCash("EXCHANGE");

      await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
    });

    test("Crear giro Terrapay a Estonia cotizando monto a enviar en USD con nuevo beneficiario persona", async ({ feelookupPage, beneficiaryPage, transferDetailsPage, collectionFlow }) => {
      const sendAmount = getRetryAmount(env.testAmount ?? "150", test.info().retry);

      await feelookupPage.typeCountry(estoniaPersona.countryName);
      await feelookupPage.selectMethodPayment("Depósito");
      await feelookupPage.clickOnAmountType("Enviar");
      await feelookupPage.typeAmountToSend(sendAmount!);
      await feelookupPage.clickOnSearchQuotations();
      await feelookupPage.typeClient(CLIENT_NAME);
      await feelookupPage.clickOnClientFound();
      await feelookupPage.clickOnClientNotPresent();

      await feelookupPage.selectAgentQuote("Terrapay", "Depósito");
      await feelookupPage.clickOnBtnNext();

      await beneficiaryPage.checkBeneficiaryForm();
      await beneficiaryPage.clickOnRegisterNewBeneficiary();
      await beneficiaryPage.typeRealBeneficiaryName(estoniaPersona.name);
      await beneficiaryPage.typeRealBeneficiarySurname(estoniaPersona.surname);
      await beneficiaryPage.typeBeneficiaryType(estoniaPersona.beneficiaryType);
      await beneficiaryPage.typeBeneficiaryCity(estoniaPersona.city);
      await beneficiaryPage.typeAccountNumber(estoniaPersona.iban);
      await beneficiaryPage.typeBankAuto(estoniaPersona.bankName);
      await beneficiaryPage.typePurposeSelect(estoniaPersona.purpose);
      await beneficiaryPage.typeSourceFunds(estoniaPersona.sourceFunds);
      await beneficiaryPage.typeBeneficiaryRelation(estoniaPersona.relation);
      await beneficiaryPage.clickOnContinue();

      await beneficiaryPage.continueFromSummary();

      if (await collectionFlow.stopAtCreateIfRequested()) return;

      await collectionFlow.collectCash("EXCHANGE");

      await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
    });
  });
});
