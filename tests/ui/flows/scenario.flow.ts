import { expect, test, type Page } from "@playwright/test";
import type { FeelookupPage } from "../page/feelookupPage";
import type { BeneficiaryPage } from "../page/beneficiaryPage";
import type { TransferCollectionPage } from "../page/transferCollectionPage";
import type { TransferDetailsPage } from "../page/transferDetailsPage";
import type { CompliancePage } from "../page/compliancePage";
import type { SvtTransfersPage } from "../page/svtTransfersPage";
import type { AfexModalHelper } from "../../../utils/helpers/afexModal.helper";
import type { NetworkEvidence } from "../../../utils/helpers/networkEvidence.helper";
import { seededInt, seededPerson } from "../../../utils/helpers/seed.helper";
import { COLLECT_POLICY, COMPLIANCE_POLICY, GETNET_POLICY, TEST_TIMEOUTS } from "../../../utils/constants/timeouts";
import { CLIENT_NAME, GIRO_CODE_PATTERN } from "../../data/common.data";
import type { CollectOption } from "../../types/evidence.types";
import type { ComplianceAnswers, GiroScenario } from "../../types/scenario.types";
import type { CollectionFlow } from "./collection.flow";

export interface ScenarioFlowDeps {
  page: Page;
  feelookupPage: FeelookupPage;
  beneficiaryPage: BeneficiaryPage;
  transferCollectionPage: TransferCollectionPage;
  transferDetailsPage: TransferDetailsPage;
  compliancePage: CompliancePage;
  svtTransfersPage: SvtTransfersPage;
  afexModal: AfexModalHelper;
  collectionFlow: CollectionFlow;
  evidence: NetworkEvidence;
}

/**
 * Giro completo dirigido por datos (cotización → agente → beneficiario nuevo → resumen → recaudación → detalle).
 * Cada etapa es un `test.step` y deja una captura con la evidencia (stage = nombre de la captura).
 * Las capturas y el scenario.json los guarda el fixture `evidence`.
 */
export class ScenarioFlow {
  /** CLP que la pantalla de recaudación mostró como monto de la transferencia a verificar (C-F08). */
  private wireClp = NaN;

  constructor(private readonly d: ScenarioFlowDeps) {}

  async run(sc: GiroScenario): Promise<void> {
    const { evidence } = this.d;
    evidence.record.scenario = sc;
    evidence.record.beneficiary = sc.recipient ?? seededPerson(`${sc.id}:beneficiario`);
    // Con Cumplimiento el test espera la aprobación de una persona: se amplía su plazo total.
    if (sc.compliance) test.setTimeout(COLLECT_POLICY.TEST_TIMEOUT + COMPLIANCE_POLICY.APPROVAL_WAIT);
    // Con GetNet el test espera el pago de una persona en la terminal
    if (sc.collectForm === "GETNET") test.setTimeout(COLLECT_POLICY.TEST_TIMEOUT + GETNET_POLICY.PAYMENT_WAIT);

    await test.step("1. Cotización", () => this.quote(sc));
    await test.step("2. Selección de agente", () => this.selectAgent(sc));
    await test.step("3. Beneficiario y resumen", () => this.beneficiaryAndSummary(sc));
    if (sc.compliance) {
      const answers = sc.compliance;
      await test.step("3b. Cumplimiento (aprobación manual)", () => this.compliance(answers));
    }
    await test.step("4. Formas de recaudación y recaudo", () => this.collect(sc));
    await test.step("5. Detalle del giro", () => this.detail());
    if (sc.collectForm === "WIRE_TRANSFER") await test.step("6. Verificación de la transferencia en «Transferencias» (SVT)", () => this.verifyWire());
  }

  private async quote(sc: GiroScenario): Promise<void> {
    const f = this.d.feelookupPage;
    await f.typeCountry(sc.country);
    await f.selectMethodPayment(sc.method);
    if (sc.city) await f.typeCity(sc.city);
    await f.clickOnAmountType(sc.amountType);
    if (sc.amountType === "Enviar" && sc.sendCurrency) await f.selectSendCurrency(sc.sendCurrency);
    if (sc.amountType === "Recibir" && sc.payIn) await f.selectCollectCurrency(sc.payIn);
    if (sc.amountType === "Enviar") await f.typeAmountToSend(sc.amount);
    else await f.typeAmountToReceive(sc.amount);
    if (sc.includeFee) await f.clickOnIncludeFee();
    if (sc.promocode) await f.typePromocode(sc.promocode);
    await f.clickOnSearchQuotations();
    await f.typeClient(sc.client ?? CLIENT_NAME);
    await f.clickOnClientFound();
    await f.clickOnClientNotPresent();
    await f.checkAgentQuotes();
    await this.d.evidence.snapshot("cotizacion", "tbody.ant-table-tbody");
  }

  private async selectAgent(sc: GiroScenario): Promise<void> {
    const { feelookupPage, evidence } = this.d;
    evidence.record.chosenRow = await feelookupPage.selectQuoteRow(...sc.rowFilter);
    await evidence.snapshot("seleccion-agente", "tbody.ant-table-tbody tr:has(input.ant-radio-input:checked)");
    await feelookupPage.clickOnBtnNext();
  }

  private async beneficiaryAndSummary(sc: GiroScenario): Promise<void> {
    const { beneficiaryPage: b, evidence } = this.d;
    const person = evidence.record.beneficiary ?? seededPerson(`${sc.id}:beneficiario`);
    await b.checkBeneficiaryForm();
    await b.clickOnRegisterNewBeneficiary();
    await b.fillById("recipientNames", person.name);
    await b.fillById("recipientSurnames", person.surname);
    for (const [id, value] of Object.entries(sc.beneficiary.selects ?? {})) await b.selectById(id, value);
    for (const [id, value] of Object.entries(sc.beneficiary.inputs ?? {})) await b.fillById(id, value);
    for (const [id, value] of Object.entries(sc.beneficiary.searchSelects ?? {})) await b.searchSelectById(id, value);
    for (const id of sc.beneficiary.checks ?? []) await b.checkById(id);
    await b.clickOnContinue();
    await b.continueFromSummary(async () => {
      await evidence.snapshot("resumen-transaccion", ".summary-container");
    });
  }

  /**
   * Monto alto: el `create` exigió Cumplimiento. Completa los datos adicionales, solicita la autorización y espera a que
   * una persona apruebe la tarea; el código se imprime y queda como anotación para poder aprobarla desde fuera.
   */
  private async compliance(answers: ComplianceAnswers): Promise<void> {
    const { compliancePage: c, evidence } = this.d;
    const stage = await c.stage();
    if (answers.optional && stage === "collection") {
      const note = "El create no exigió Cumplimiento (no apareció el formulario de datos adicionales): se sigue con la recaudación.";
      evidence.record.observations.push(note);
      test.info().annotations.push({ type: "cumplimiento", description: "no solicitado" });
      console.warn(`[CUMPLIMIENTO] ${evidence.record.scenario?.id ?? ""}: no se solicitó; se continúa con la recaudación.`);
      return;
    }
    if (stage === "authorization") {
      evidence.record.observations.push("El front fue directo a «Solicitar autorización»: los datos adicionales ya estaban registrados para el cliente (un intento anterior los envió).");
      await evidence.snapshot("cumplimiento-autorizacion");
    } else {
      await c.fillRequiredFields(answers);
      await evidence.snapshot("cumplimiento-datos");
      await c.continue();
    }
    const task = await c.requestAuthorization();
    const id = evidence.record.scenario?.id ?? "";
    console.warn(`[CUMPLIMIENTO] ${id}: tarea ${task} pendiente de aprobación; el test espera hasta ${COMPLIANCE_POLICY.APPROVAL_WAIT / 60_000} min.`);
    test.info().annotations.push({ type: "cumplimiento", description: `tarea ${task}` });
    await evidence.snapshot("cumplimiento-pendiente");
    const t0 = Date.now();
    await c.waitForApproval(COMPLIANCE_POLICY.APPROVAL_WAIT);
    evidence.record.observations.push(`Tarea de Cumplimiento ${task} aprobada manualmente tras ${Math.round((Date.now() - t0) / 1000)} s.`);
    await evidence.snapshot("cumplimiento-aprobado");
    await c.acceptApproval();
  }

  /**
   * Transbank crédito/débito: elige la tarjeta, comprueba el cargo mostrado (contra la API y contra 1 % / 2 % + IVA del CLP
   * recaudado, PRUEBAS.md C-F04/C-F05) y recauda. En staging el pago se completa solo (confirm WAITING-PAYMENT → PAID → SUCCESS).
   */
  private async collectTbk(sc: GiroScenario): Promise<void> {
    const { transferCollectionPage, collectionFlow, evidence } = this.d;
    const type = sc.collectForm === "TBK_CREDIT" ? "CREDIT" : "DEBIT";
    const choose = () => transferCollectionPage.chooseTbkCard(type);
    const card = await choose();
    evidence.record.collectOption = {
      action: "EXCHANGE",
      label: card.label,
      checked: true,
      form: `Transbank · ${type === "CREDIT" ? "Tarjeta de crédito" : "Tarjeta de débito"}`,
      detail: card.detail,
    };
    await evidence.snapshot("formas-recaudacion");

    // Lo que muestra la pantalla debe coincidir con lo que informó el servicio de formas de recaudación
    await evidence.flush();
    const forms = evidence.find(/\/proxy-remittance-v1\/collect$/).pop()?.responseBody as
      | { data?: { data?: { collectForms?: { id: string; displayData?: { id: string; label: string; value: string }[] }[] } } }
      | undefined;
    const api = forms?.data?.data?.collectForms?.find((f) => f.id === "TRANSBANK")?.displayData?.filter((d) => d.id === type) ?? [];
    const apiAmount = (label: RegExp): number => Number(api.find((d) => label.test(d.label))?.value.replace(/\./g, "") ?? NaN);
    const pct = type === "CREDIT" ? 0.02 : 0.01;
    await test.step("Cargo de la tarjeta", async () => {
      expect(card.charge, "cargo mostrado = cargo informado por el servicio").toBe(apiAmount(/Cargo por Servicio/));
      expect(card.subtotal, "subtotal mostrado = subtotal del servicio").toBe(apiAmount(/subtotal/i));
      expect(card.total, "total mostrado = total del servicio").toBe(apiAmount(/Monto total/));
      expect(card.total, "total = subtotal + cargo").toBe(card.subtotal + card.charge);
      expect(Math.abs(card.charge - card.subtotal * pct * 1.19), `cargo = ${pct * 100} % + IVA del CLP recaudado`).toBeLessThanOrEqual(1);
    });

    await collectionFlow.collectWithRecovery(sc.collectAction, choose);
    await evidence.snapshot("giro-creado");
    await collectionFlow.confirmSuccess();
  }

  /**
   * Transferencia bancaria (C-F08): elige la forma, comprueba que el monto a verificar es el recaudado cotizado, presiona
   * «Recaudar» y deja el giro PRE-GIRO con el modal «Información Bancaria»; sigue al detalle del giro. La transferencia se
   * acepta después en «Transferencias» (`verifyWire`), dentro de los 15 minutos que se le informan al cliente.
   */
  private async collectWire(): Promise<void> {
    const { transferCollectionPage, evidence } = this.d;
    const form = await transferCollectionPage.chooseWireTransfer();
    this.wireClp = form.clp;
    evidence.record.collectOption = { action: "EXCHANGE", label: "Transferencia bancaria", checked: true, form: "Transferencia bancaria (por verificar, SVT)", detail: `${form.usd} USD = ${form.clp} CLP · ${form.notice}` };
    await evidence.snapshot("formas-recaudacion");

    await evidence.flush();
    const quote = (evidence.find(/\/proxy-remittance-v1\/collect$/).pop()?.responseBody as { data?: { data?: { quote?: { convertedAmount: number } } } } | undefined)?.data?.data?.quote;
    await test.step("Monto a verificar = recaudado cotizado", async () => {
      expect(form.clp, "«Monto nacional» = CLP que informa el servicio collect").toBe(quote?.convertedAmount);
    });

    const startSeq = evidence.lastSeq();
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    await transferCollectionPage.clickOnCollectTransfer();
    const outcome = await transferCollectionPage.waitForBankInfo(TEST_TIMEOUTS.MODAL_OPERATION * 3);
    if (outcome !== "bank-info") {
      await evidence.snapshot("recaudacion-transferencia-error");
      throw new Error(`«Recaudar» con transferencia no mostró la información bancaria (${outcome}).`);
    }
    await evidence.flush();
    const confirm = evidence.find(/\/proxy-remittance-v1\/confirm$/).filter((c) => c.seq > startSeq).pop();
    evidence.record.attempts.push({ attempt: 1, startedAt, ms: Date.now() - t0, outcome: "ok", uiMessage: "", confirmStatus: confirm?.status ?? null, confirmMs: confirm?.ms ?? null, failureKind: "", giroCollected: false, decision: "Información bancaria mostrada: la transferencia queda por verificar" });
    const bank = await transferCollectionPage.readBankInfo();
    evidence.record.observations.push(`Información bancaria: ${bank}`);
    await evidence.snapshot("informacion-bancaria");
    await transferCollectionPage.goToGiroDetail();
  }

  /**
   * En «Transferencias» (SVT) acepta la transferencia del giro: fecha y hora, monto transferido (= monto de operación, sin decimales),
   * ID de cartola de 5 cifras y «Validación en banco» = Aceptado, y comprueba que la transferencia pasa de «Pendientes» a «Aceptados».
   * Que el giro quede recaudado en ACW no se lee desde la pantalla (al salir del detalle la app lo pierde): se consulta en la BD.
   */
  private async verifyWire(): Promise<void> {
    const { svtTransfersPage: svt, evidence } = this.d;
    const code = evidence.record.giroCode;
    if (!code) throw new Error("No hay código de giro para verificar la transferencia.");
    await svt.open();
    await svt.waitForRow(code);
    const facts = await svt.rowFacts(code);
    await test.step("La transferencia figura pendiente por el monto cotizado", async () => {
      expect(facts.status, "estado de la transferencia").toMatch(/Pendiente/i);
      expect(facts.operationAmount, "monto de operación = recaudado cotizado (CLP)").toBe(this.wireClp);
    });
    await evidence.snapshot("svt-pendiente");

    const cartola = String(seededInt(`${evidence.record.scenario?.id ?? code}:cartola`, 10_000, 99_999));
    await svt.pickTransferDateNow(code);
    await svt.setTransferredAmount(code, facts.operationAmount);
    await svt.setCartolaId(code, cartola);
    await evidence.snapshot("svt-datos-transferencia");

    const accepted = await svt.acceptValidation(code);
    evidence.record.observations.push(`Transferencia aceptada por ${facts.operationAmount} CLP (ID de cartola ${cartola}). ${accepted.confirmText} ${accepted.resultText}`);
    await svt.expectAccepted(code);
    await evidence.snapshot("svt-aceptada");
  }

  /**
   * GetNet (C-F06): elige la tarjeta, comprueba que el cargo mostrado coincide con el que informa el servicio de formas de
   * recaudación y presiona «Recaudar». El pago lo hace UNA PERSONA en la terminal: el test avisa en la consola
   * («[GETNET] …») y espera «Recaudación exitosa» hasta `GETNET_POLICY.PAYMENT_WAIT`. No hay regla documentada del cargo:
   * se deja el porcentaje efectivo como observación para confirmarlo con el desarrollador.
   */
  private async collectGetnet(sc: GiroScenario): Promise<void> {
    const { transferCollectionPage, collectionFlow, evidence } = this.d;
    const card = await transferCollectionPage.chooseGetnet();
    evidence.record.collectOption = { action: "EXCHANGE", label: card.label, checked: true, form: "GetNet · Tarjeta de crédito o débito (terminal)", detail: card.detail };
    await evidence.snapshot("formas-recaudacion");

    await evidence.flush();
    const forms = evidence.find(/\/proxy-remittance-v1\/collect$/).pop()?.responseBody as
      | { data?: { data?: { collectForms?: { id: string; charges?: { baseAmount: number; chargeAmount: number; totalAmount: number }[] | null }[] } } }
      | undefined;
    const api = forms?.data?.data?.collectForms?.find((f) => f.id === "TARJETA")?.charges?.[0];
    await test.step("Cargo de la tarjeta GetNet", async () => {
      expect(api, "el servicio de formas de recaudación informa el cargo de GetNet").toBeDefined();
      expect(card.charge, "cargo mostrado = cargo informado por el servicio").toBe(api?.chargeAmount);
      expect(card.subtotal, "subtotal mostrado = base informada por el servicio").toBe(api?.baseAmount);
      expect(card.total, "total mostrado = total del servicio").toBe(api?.totalAmount);
      expect(card.total, "total = subtotal + cargo").toBe(card.subtotal + card.charge);
    });
    const pct = (card.charge / card.subtotal) * 100;
    evidence.record.observations.push(`Cargo GetNet: ${card.charge} CLP sobre ${card.subtotal} CLP = ${pct.toFixed(3)} % con IVA (${(pct / 1.19).toFixed(3)} % sin IVA). El cargo de GetNet no tiene regla documentada: confirmar el porcentaje con el desarrollador.`);

    const id = evidence.record.scenario?.id ?? sc.id;
    await collectionFlow.collectAwaitingPayment(GETNET_POLICY.PAYMENT_WAIT, async () => {
      console.warn(`\n[GETNET] ${id}: PAGUE AHORA en la terminal GetNet el total de ${card.total} CLP. El test espera hasta ${GETNET_POLICY.PAYMENT_WAIT / 60_000} min.\n`);
      test.info().annotations.push({ type: "getnet", description: `pagar ${card.total} CLP en la terminal` });
      // Con el confirm ya enviado (WAITING-PAYMENT) se captura la pantalla de espera del pago
      await expect.poll(async () => { await evidence.flush(); return evidence.find(/\/proxy-remittance-v1\/confirm$/).length; }, { timeout: GETNET_POLICY.WAITING_SNAPSHOT_TIMEOUT }).toBeGreaterThan(0);
      await evidence.snapshot("getnet-esperando-pago");
    });
    evidence.record.observations.push(`Pago GetNet confirmado en la terminal por ${card.total} CLP.`);
    await evidence.snapshot("giro-creado");
    await collectionFlow.confirmSuccess();
  }

  /**
   * Efectivo mixto (C-F03): una parte en USD en efectivo y el resto vendido y cobrado en CLP. Comprueba en pantalla que las
   * partes suman el total y que el CLP vendido es el que informa el servicio; el reparto queda en el detalle del giro (`detail`).
   */
  private async collectMixed(sc: GiroScenario, usdCash: number): Promise<void> {
    const { transferCollectionPage, collectionFlow, evidence } = this.d;
    const parts = await transferCollectionPage.chooseMixedCash(usdCash);
    const choose = () => transferCollectionPage.chooseMixedCash(usdCash, parts.totalUsd);
    await evidence.flush();
    const firstCollect = evidence.find(/\/proxy-remittance-v1\/collect$/)[0]?.responseBody as { data?: { data?: { quote?: { convertedAmount: number } } } } | undefined;
    const totalClp = firstCollect?.data?.data?.quote?.convertedAmount ?? NaN;

    await test.step("Reparto USD + CLP", async () => {
      expect(parts.usdCash + parts.usdSold, "USD en efectivo + USD vendidos = total en USD").toBeCloseTo(parts.totalUsd, 2);
      expect(Math.abs(parts.clpSold - parts.usdSold * parts.rate), "CLP vendido = USD vendidos × TC (redondeo al CLP)").toBeLessThanOrEqual(0.5);
      expect(Math.abs(parts.usdCash * parts.rate + parts.clpSold - totalClp), "partes (USD × TC + CLP) = total a recaudar en CLP (±1 de redondeo)").toBeLessThanOrEqual(1);
    });
    const label = `Efectivo mixto · ${parts.usdCash} USD en efectivo + ${parts.usdSold.toFixed(2)} USD vendidos (${parts.clpSold} CLP a TC ${parts.rate})`;
    evidence.record.collectOption = { action: "EXCHANGE", label, checked: true, form: "Efectivo mixto USD + CLP", detail: label, parts };
    await evidence.snapshot("formas-recaudacion");

    await collectionFlow.collectWithRecovery(sc.collectAction, choose);
    await evidence.snapshot("giro-creado");
    await collectionFlow.confirmSuccess();
  }

  /** El detalle del giro registra las dos partes de la orden: USD en efectivo y CLP vendidos (C-F03). */
  private async expectMixedOrder(code: string, parts: NonNullable<CollectOption["parts"]>): Promise<void> {
    const { evidence } = this.d;
    type Detail = { data?: { data?: { orderDetails?: { collectionDetails?: { collectedAmount: string; collectedCurrency: string }[] } } } };
    const read = async (): Promise<Detail | undefined> => {
      await evidence.flush();
      return evidence.find(new RegExp(`/remittance/${code}/detail$`), "GET").pop()?.responseBody as Detail | undefined;
    };
    await expect.poll(async () => (await read()) !== undefined, { timeout: TEST_TIMEOUTS.NORMAL_OPERATION }).toBe(true);
    const lines = (await read())?.data?.data?.orderDetails?.collectionDetails ?? [];
    const amount = (cur: string): number => Number(lines.find((l) => l.collectedCurrency === cur)?.collectedAmount ?? NaN);
    await test.step("Orden del detalle: USD en efectivo + CLP vendidos", async () => {
      expect(lines, "la orden registra dos cobros").toHaveLength(2);
      expect(amount("USD"), "parte en USD en efectivo").toBe(parts.usdCash);
      expect(amount("CLP"), "parte vendida en CLP").toBe(parts.clpSold);
    });
  }

  private async collect(sc: GiroScenario): Promise<void> {
    if (sc.cashUsdPart !== undefined) return this.collectMixed(sc, sc.cashUsdPart);
    if (sc.collectForm === "TBK_CREDIT" || sc.collectForm === "TBK_DEBIT") return this.collectTbk(sc);
    if (sc.collectForm === "GETNET") return this.collectGetnet(sc);
    if (sc.collectForm === "WIRE_TRANSFER") return this.collectWire();
    const { page, transferCollectionPage, collectionFlow, evidence } = this.d;
    await transferCollectionPage.chooseCashAction(sc.collectAction);
    await page.mouse.move(0, 0); // quita el hover del radio para que se vea la opción elegida
    // La captura se toma con el radio ya pintado como marcado; su etiqueta queda también en scenario.json y ui.json.
    const option = await transferCollectionPage.expectCollectActionPainted(sc.collectAction);
    evidence.record.collectOption = { ...option, checked: true };
    await evidence.snapshot("formas-recaudacion", ".ant-radio-wrapper-checked:has(input[name='radio-collectAction'])");
    await collectionFlow.collectWithRecovery(sc.collectAction);
    await evidence.snapshot("giro-creado");
    await collectionFlow.confirmSuccess();
  }

  private async detail(): Promise<void> {
    const { transferDetailsPage, afexModal, evidence } = this.d;
    await transferDetailsPage.expectGiroCode(GIRO_CODE_PATTERN);
    evidence.record.giroCode = await transferDetailsPage.getTransferCode();
    const mixed = evidence.record.collectOption?.parts;
    if (mixed) await this.expectMixedOrder(evidence.record.giroCode, mixed);
    evidence.record.observations.push(...(await afexModal.dismissErrorIfVisible(TEST_TIMEOUTS.OPTIONAL_MODAL)));
    await evidence.snapshot("detalle-giro");
  }
}
