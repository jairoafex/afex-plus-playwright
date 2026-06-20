import { test } from "@playwright/test";
import { FeelookupPage } from "../page/feelookupPage";
import { BeneficiaryPage } from "../page/beneficiaryPage";
import { TransferCollectionPage } from "../page/transferCollectionPage";
import { TransferDetailsPage } from "../page/transferDetailsPage";
import { AfexModalHelper } from "../../../utils/helpers/afexModal.helper";
import {
  CLIENT_NAME,
  VENEZUELA_BENEFICIARIES,
  PROMO_CODE,
} from "../../data/venezuela.data";

const GIRO_CODE_PATTERN = /ZB\d\w+/;

test.describe("Venezuela — Cbpay envíos", () => {
  let feelookupPage: FeelookupPage;
  let beneficiaryPage: BeneficiaryPage;
  let transferCollectionPage: TransferCollectionPage;
  let transferDetailsPage: TransferDetailsPage;
  let afexModal: AfexModalHelper;

  test.beforeEach(async ({ page }) => {
    const baseUrl = process.env.BASE_URL ?? "http://localhost:3000";
    feelookupPage = new FeelookupPage(page);
    beneficiaryPage = new BeneficiaryPage(page);
    transferCollectionPage = new TransferCollectionPage(page);
    transferDetailsPage = new TransferDetailsPage(page);
    afexModal = new AfexModalHelper(page);
    const response = await page.goto(baseUrl).catch(() => null);
    if (!response || !response.ok()) {
      console.error(
        `\n❌ No se puede conectar a ${baseUrl}. Levanta el proyecto plus-web antes de ejecutar los tests.\n`
      );
      test.skip();
    }
    await feelookupPage.expectFeelookupFormVisible();
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // DEPÓSITO — giros con y sin tarifa, monto a enviar y monto a recibir
  // ─────────────────────────────────────────────────────────────────────────────
  test.describe("Depósito", () => {
    test("Crear giro Cbpay Depósito cotizando monto a enviar en USD con tarifa con nuevo beneficiario", async ({}) => {
      test.setTimeout(240_000);
      const data = VENEZUELA_BENEFICIARIES.cbpayDeposit;

      // Etapa 1 — Cotizador
      await feelookupPage.typeCountry("Venezuela");
      await feelookupPage.selectMethodPayment("Depósito");
      await feelookupPage.clickOnAmountType("Enviar");
      await feelookupPage.typeRandomAmount("USD");
      await feelookupPage.clickOnIncludeFee();
      await feelookupPage.clickOnSearchQuotations();
      await feelookupPage.typeClient(CLIENT_NAME);
      await feelookupPage.clickOnClientFound();
      await feelookupPage.clickOnClientNotPresent();

      // Etapa 2 — Seleccionar cotización Cbpay con tarifa
      await feelookupPage.selectAgentQuote("Cbpay", "Depósito");
      await feelookupPage.clickOnBtnNext();

      // Etapa 3 — Nuevo beneficiario
      await beneficiaryPage.checkBeneficiaryForm();
      await beneficiaryPage.clickOnRegisterNewBeneficiary();
      await beneficiaryPage.typeRealBeneficiaryName(data.name);
      await beneficiaryPage.typeRealBeneficiarySurname(data.surname);
      await beneficiaryPage.typeBeneficiaryIdentification(data.identificationNumber);
      await beneficiaryPage.typeAccountNumber(data.accountNumber);
      await beneficiaryPage.clickOnContinue();

      // Etapa 4 — Resumen (puede aparecer modal de giro duplicado — cancelar para continuar)
      await beneficiaryPage.expectSummaryTransferVisible();
      await afexModal.dismissErrorWithCancelIfVisible();
      await beneficiaryPage.clickOnContinue();

      // Etapa 5 — Recaudación
      await transferCollectionPage.clickOnCashCollectOption();
      await transferCollectionPage.clickOnSellTransfer();
      await transferCollectionPage.clickOnCollectTransfer();
      await transferCollectionPage.expectCollectingModalVisisble();
      await transferCollectionPage.expectSummaryModalVisible();
      await transferCollectionPage.clickOnBtnConfirmInModal();
      await afexModal.dismissDteErrorIfVisible();

      // Etapa 6 — Confirmación
      await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
    });

    test("Crear giro Cbpay Depósito cotizando monto a enviar en USD sin tarifa con nuevo beneficiario", async ({}) => {
      test.setTimeout(240_000);
      const data = VENEZUELA_BENEFICIARIES.cbpayDeposit;

      // Etapa 1 — Cotizador
      await feelookupPage.typeCountry("Venezuela");
      await feelookupPage.selectMethodPayment("Depósito");
      await feelookupPage.clickOnAmountType("Enviar");
      await feelookupPage.typeRandomAmount("USD");
      await feelookupPage.clickOnSearchQuotations();
      await feelookupPage.typeClient(CLIENT_NAME);
      await feelookupPage.clickOnClientFound();
      await feelookupPage.clickOnClientNotPresent();

      // Etapa 2 — Seleccionar cotización Cbpay sin tarifa
      await feelookupPage.selectAgentQuote("Cbpay", "Depósito");
      await feelookupPage.clickOnBtnNext();

      // Etapa 3 — Nuevo beneficiario
      await beneficiaryPage.checkBeneficiaryForm();
      await beneficiaryPage.clickOnRegisterNewBeneficiary();
      await beneficiaryPage.typeRealBeneficiaryName(data.name);
      await beneficiaryPage.typeRealBeneficiarySurname(data.surname);
      await beneficiaryPage.typeBeneficiaryIdentification(data.identificationNumber);
      await beneficiaryPage.typeAccountNumber(data.accountNumber);
      await beneficiaryPage.clickOnContinue();

      // Etapa 4 — Resumen (puede aparecer modal de giro duplicado — cancelar para continuar)
      await beneficiaryPage.expectSummaryTransferVisible();
      await afexModal.dismissErrorWithCancelIfVisible();
      await beneficiaryPage.clickOnContinue();

      // Etapa 5 — Recaudación
      await transferCollectionPage.clickOnCashCollectOption();
      await transferCollectionPage.clickOnSellTransfer();
      await transferCollectionPage.clickOnCollectTransfer();
      await transferCollectionPage.expectCollectingModalVisisble();
      await transferCollectionPage.expectSummaryModalVisible();
      await transferCollectionPage.clickOnBtnConfirmInModal();
      await afexModal.dismissDteErrorIfVisible();

      // Etapa 6 — Confirmación
      await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
    });

    test("Crear giro Cbpay Depósito cotizando monto a recibir en VEF con nuevo beneficiario", async ({}) => {
      test.setTimeout(240_000);
      const data = VENEZUELA_BENEFICIARIES.cbpayDeposit;

      // Etapa 1 — Cotizador con monto a recibir en VEF
      // Cbpay sólo aparece con filtro "Depósito" para monto a recibir en VEF
      await feelookupPage.typeCountry("Venezuela");
      await feelookupPage.selectMethodPayment("Depósito");
      await feelookupPage.clickOnAmountType("Recibir");
      await feelookupPage.typeRandomAmount("VEF");
      await feelookupPage.clickOnSearchQuotations();
      await feelookupPage.typeClient(CLIENT_NAME);
      await feelookupPage.clickOnClientFound();
      await feelookupPage.clickOnClientNotPresent();

      // Etapa 2 — Seleccionar Cbpay Depósito
      await feelookupPage.selectAgentQuote("Cbpay", "Depósito");
      await feelookupPage.clickOnBtnNext();

      // Etapa 3 — Nuevo beneficiario
      await beneficiaryPage.checkBeneficiaryForm();
      await beneficiaryPage.clickOnRegisterNewBeneficiary();
      await beneficiaryPage.typeRealBeneficiaryName(data.name);
      await beneficiaryPage.typeRealBeneficiarySurname(data.surname);
      await beneficiaryPage.typeBeneficiaryIdentification(data.identificationNumber);
      await beneficiaryPage.typeAccountNumber(data.accountNumber);
      await beneficiaryPage.clickOnContinue();

      // Etapa 4 — Resumen (puede aparecer modal de giro duplicado — cancelar para continuar)
      await beneficiaryPage.expectSummaryTransferVisible();
      await afexModal.dismissErrorWithCancelIfVisible();
      await beneficiaryPage.clickOnContinue();

      // Etapa 5 — Recaudación
      await transferCollectionPage.clickOnCashCollectOption();
      await transferCollectionPage.clickOnSellTransfer();
      await transferCollectionPage.clickOnCollectTransfer();
      await transferCollectionPage.expectCollectingModalVisisble();
      await transferCollectionPage.expectSummaryModalVisible();
      await transferCollectionPage.clickOnBtnConfirmInModal();
      await afexModal.dismissDteErrorIfVisible();

      // Etapa 6 — Confirmación
      await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
    });

    test("Crear giro Cbpay Depósito cotizando monto a enviar en USD con promocode con nuevo beneficiario", async ({}) => {
      test.setTimeout(240_000);
      const data = VENEZUELA_BENEFICIARIES.cbpayDeposit;

      // Etapa 1 — Cotizador con promocode
      await feelookupPage.typeCountry("Venezuela");
      await feelookupPage.selectMethodPayment("Depósito");
      await feelookupPage.clickOnAmountType("Enviar");
      await feelookupPage.typeRandomAmount("USD");
      await feelookupPage.typePromocode(PROMO_CODE);
      await feelookupPage.clickOnSearchQuotations();
      await feelookupPage.typeClient(CLIENT_NAME);
      await feelookupPage.clickOnClientFound();
      await feelookupPage.clickOnClientNotPresent();

      // Etapa 2 — Seleccionar cotización Cbpay
      await feelookupPage.selectAgentQuote("Cbpay", "Depósito");
      await feelookupPage.clickOnBtnNext();

      // Etapa 3 — Nuevo beneficiario
      await beneficiaryPage.checkBeneficiaryForm();
      await beneficiaryPage.clickOnRegisterNewBeneficiary();
      await beneficiaryPage.typeRealBeneficiaryName(data.name);
      await beneficiaryPage.typeRealBeneficiarySurname(data.surname);
      await beneficiaryPage.typeBeneficiaryIdentification(data.identificationNumber);
      await beneficiaryPage.typeAccountNumber(data.accountNumber);
      await beneficiaryPage.clickOnContinue();

      // Etapa 4 — Resumen (promocode puede generar modal de duplicado — cancelar para continuar)
      await beneficiaryPage.expectSummaryTransferVisible();
      await afexModal.dismissErrorWithCancelIfVisible();
      await beneficiaryPage.clickOnContinue();

      // Etapa 5 — Recaudación
      await transferCollectionPage.clickOnCashCollectOption();
      await transferCollectionPage.clickOnSellTransfer();
      await transferCollectionPage.clickOnCollectTransfer();
      await transferCollectionPage.expectCollectingModalVisisble();
      await transferCollectionPage.expectSummaryModalVisible();
      await transferCollectionPage.clickOnBtnConfirmInModal();
      await afexModal.dismissDteErrorIfVisible();

      // Etapa 6 — Confirmación
      await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // WALLET — giros con y sin tarifa, monto a enviar y monto a recibir
  // Venezuela no expone "Wallet" como tab de filtro; se usa "Todos" y se
  // selecciona la fila Cbpay con transacción Wallet en la tabla de agentes.
  // ─────────────────────────────────────────────────────────────────────────────
  test.describe("Wallet", () => {
    test("Crear giro Cbpay Wallet cotizando monto a enviar en USD con tarifa con nuevo beneficiario", async ({}) => {
      test.setTimeout(240_000);
      const data = VENEZUELA_BENEFICIARIES.cbpayWallet;

      // Etapa 1 — Cotizador ("Todos" porque Wallet no es tab propio en Venezuela)
      await feelookupPage.typeCountry("Venezuela");
      await feelookupPage.selectMethodPayment("Todos");
      await feelookupPage.typeCity("Caracas");
      await feelookupPage.clickOnAmountType("Enviar");
      await feelookupPage.typeRandomAmount("USD");
      await feelookupPage.clickOnIncludeFee();
      await feelookupPage.clickOnSearchQuotations();
      await feelookupPage.typeClient(CLIENT_NAME);
      await feelookupPage.clickOnClientFound();
      await feelookupPage.clickOnClientNotPresent();

      // Etapa 2 — Seleccionar cotización Cbpay Wallet con tarifa
      await feelookupPage.selectAgentQuote("Cbpay", "Wallet");
      await feelookupPage.clickOnBtnNext();

      // Etapa 3 — Nuevo beneficiario
      await beneficiaryPage.checkBeneficiaryForm();
      await beneficiaryPage.clickOnRegisterNewBeneficiary();
      await beneficiaryPage.typeRealBeneficiaryName(data.name);
      await beneficiaryPage.typeRealBeneficiarySurname(data.surname);
      await beneficiaryPage.typeBeneficiaryIdentification(data.identificationNumber);
      await beneficiaryPage.typeWalletPhone(data.phone);
      await beneficiaryPage.typeBankName(data.bankName);
      await beneficiaryPage.clickOnContinue();

      // Etapa 4 — Resumen (puede aparecer modal de giro duplicado — cancelar para continuar)
      await beneficiaryPage.expectSummaryTransferVisible();
      await afexModal.dismissErrorWithCancelIfVisible();
      await beneficiaryPage.clickOnContinue();

      // Etapa 5 — Recaudación
      await transferCollectionPage.clickOnCashCollectOption();
      await transferCollectionPage.clickOnSellTransfer();
      await transferCollectionPage.clickOnCollectTransfer();
      await transferCollectionPage.expectCollectingModalVisisble();
      await transferCollectionPage.expectSummaryModalVisible();
      await transferCollectionPage.clickOnBtnConfirmInModal();
      await afexModal.dismissDteErrorIfVisible();

      // Etapa 6 — Confirmación
      await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
    });

    test("Crear giro Cbpay Wallet cotizando monto a enviar en USD sin tarifa con nuevo beneficiario", async ({}) => {
      test.setTimeout(240_000);
      const data = VENEZUELA_BENEFICIARIES.cbpayWallet;

      // Etapa 1 — Cotizador
      await feelookupPage.typeCountry("Venezuela");
      await feelookupPage.selectMethodPayment("Todos");
      await feelookupPage.typeCity("Caracas");
      await feelookupPage.clickOnAmountType("Enviar");
      await feelookupPage.typeRandomAmount("USD");
      await feelookupPage.clickOnSearchQuotations();
      await feelookupPage.typeClient(CLIENT_NAME);
      await feelookupPage.clickOnClientFound();
      await feelookupPage.clickOnClientNotPresent();

      // Etapa 2 — Seleccionar cotización Cbpay Wallet sin tarifa
      await feelookupPage.selectAgentQuote("Cbpay", "Wallet");
      await feelookupPage.clickOnBtnNext();

      // Etapa 3 — Nuevo beneficiario
      await beneficiaryPage.checkBeneficiaryForm();
      await beneficiaryPage.clickOnRegisterNewBeneficiary();
      await beneficiaryPage.typeRealBeneficiaryName(data.name);
      await beneficiaryPage.typeRealBeneficiarySurname(data.surname);
      await beneficiaryPage.typeBeneficiaryIdentification(data.identificationNumber);
      await beneficiaryPage.typeWalletPhone(data.phone);
      await beneficiaryPage.typeBankName(data.bankName);
      await beneficiaryPage.clickOnContinue();

      // Etapa 4 — Resumen (puede aparecer modal de giro duplicado — cancelar para continuar)
      await beneficiaryPage.expectSummaryTransferVisible();
      await afexModal.dismissErrorWithCancelIfVisible();
      await beneficiaryPage.clickOnContinue();

      // Etapa 5 — Recaudación
      await transferCollectionPage.clickOnCashCollectOption();
      await transferCollectionPage.clickOnSellTransfer();
      await transferCollectionPage.clickOnCollectTransfer();
      await transferCollectionPage.expectCollectingModalVisisble();
      await transferCollectionPage.expectSummaryModalVisible();
      await transferCollectionPage.clickOnBtnConfirmInModal();
      await afexModal.dismissDteErrorIfVisible();

      // Etapa 6 — Confirmación
      await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
    });

    test("Crear giro Cbpay Wallet cotizando monto a recibir en VEF con nuevo beneficiario", async ({}) => {
      test.setTimeout(240_000);
      const data = VENEZUELA_BENEFICIARIES.cbpayWallet;

      // Etapa 1 — Cotizador con monto a recibir en VEF
      // Cbpay Wallet sólo aparece con "Todos" + ciudad para monto a recibir en VEF
      await feelookupPage.typeCountry("Venezuela");
      await feelookupPage.selectMethodPayment("Todos");
      await feelookupPage.typeCity("Caracas");
      await feelookupPage.clickOnAmountType("Recibir");
      await feelookupPage.typeRandomAmount("VEF");
      await feelookupPage.clickOnSearchQuotations();
      await feelookupPage.typeClient(CLIENT_NAME);
      await feelookupPage.clickOnClientFound();
      await feelookupPage.clickOnClientNotPresent();

      // Etapa 2 — Seleccionar Cbpay Wallet en tabla combinada
      await feelookupPage.selectAgentQuote("Cbpay", "Wallet");
      await feelookupPage.clickOnBtnNext();

      // Etapa 3 — Nuevo beneficiario
      await beneficiaryPage.checkBeneficiaryForm();
      await beneficiaryPage.clickOnRegisterNewBeneficiary();
      await beneficiaryPage.typeRealBeneficiaryName(data.name);
      await beneficiaryPage.typeRealBeneficiarySurname(data.surname);
      await beneficiaryPage.typeBeneficiaryIdentification(data.identificationNumber);
      await beneficiaryPage.typeWalletPhone(data.phone);
      await beneficiaryPage.typeBankName(data.bankName);
      await beneficiaryPage.clickOnContinue();

      // Etapa 4 — Resumen (puede aparecer modal de giro duplicado — cancelar para continuar)
      await beneficiaryPage.expectSummaryTransferVisible();
      await afexModal.dismissErrorWithCancelIfVisible();
      await beneficiaryPage.clickOnContinue();

      // Etapa 5 — Recaudación
      await transferCollectionPage.clickOnCashCollectOption();
      await transferCollectionPage.clickOnSellTransfer();
      await transferCollectionPage.clickOnCollectTransfer();
      await transferCollectionPage.expectCollectingModalVisisble();
      await transferCollectionPage.expectSummaryModalVisible();
      await transferCollectionPage.clickOnBtnConfirmInModal();
      await afexModal.dismissDteErrorIfVisible();

      // Etapa 6 — Confirmación
      await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
    });

    test("Crear giro Cbpay Wallet cotizando monto a enviar en USD con promocode con nuevo beneficiario", async ({}) => {
      test.setTimeout(240_000);
      const data = VENEZUELA_BENEFICIARIES.cbpayWallet;

      // Etapa 1 — Cotizador con promocode
      await feelookupPage.typeCountry("Venezuela");
      await feelookupPage.selectMethodPayment("Todos");
      await feelookupPage.typeCity("Caracas");
      await feelookupPage.clickOnAmountType("Enviar");
      await feelookupPage.typeRandomAmount("USD");
      await feelookupPage.typePromocode(PROMO_CODE);
      await feelookupPage.clickOnSearchQuotations();
      await feelookupPage.typeClient(CLIENT_NAME);
      await feelookupPage.clickOnClientFound();
      await feelookupPage.clickOnClientNotPresent();

      // Etapa 2 — Seleccionar cotización Cbpay Wallet
      await feelookupPage.selectAgentQuote("Cbpay", "Wallet");
      await feelookupPage.clickOnBtnNext();

      // Etapa 3 — Nuevo beneficiario
      await beneficiaryPage.checkBeneficiaryForm();
      await beneficiaryPage.clickOnRegisterNewBeneficiary();
      await beneficiaryPage.typeRealBeneficiaryName(data.name);
      await beneficiaryPage.typeRealBeneficiarySurname(data.surname);
      await beneficiaryPage.typeBeneficiaryIdentification(data.identificationNumber);
      await beneficiaryPage.typeWalletPhone(data.phone);
      await beneficiaryPage.typeBankName(data.bankName);
      await beneficiaryPage.clickOnContinue();

      // Etapa 4 — Resumen (promocode puede generar modal de duplicado — cancelar para continuar)
      await beneficiaryPage.expectSummaryTransferVisible();
      await afexModal.dismissErrorWithCancelIfVisible();
      await beneficiaryPage.clickOnContinue();

      // Etapa 5 — Recaudación
      await transferCollectionPage.clickOnCashCollectOption();
      await transferCollectionPage.clickOnSellTransfer();
      await transferCollectionPage.clickOnCollectTransfer();
      await transferCollectionPage.expectCollectingModalVisisble();
      await transferCollectionPage.expectSummaryModalVisible();
      await transferCollectionPage.clickOnBtnConfirmInModal();
      await afexModal.dismissDteErrorIfVisible();

      // Etapa 6 — Confirmación
      await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
    });
  });
});
