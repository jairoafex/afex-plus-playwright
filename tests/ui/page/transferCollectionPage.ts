import { expect, Locator, Page } from "@playwright/test";
import { AfexModalHelper } from "../../../utils/helpers/afexModal.helper";
import { TEST_TIMEOUTS } from "../../../utils/constants/timeouts";
import type { CollectAction } from "../../types/scenario.types";

export type CollectOutcome = "success" | "error" | "timeout";

/** Reparto del efectivo mixto tal como lo deja la pantalla de recaudación. */
export interface MixedCash {
    totalUsd: number;
    /** USD que el cliente entrega en efectivo. */
    usdCash: number;
    /** USD que se venden (se cobran en CLP): lo que se escribe en «Monto a recaudar» más los centavos fijos. */
    usdSold: number;
    /** CLP que muestra «Monto nacional» para los USD vendidos (igual al que informa el servicio `collect`). */
    clpSold: number;
    /** Tipo de cambio con el que el servicio `collect` convirtió la parte vendida. */
    rate: number;
}

const COLLECT_API = /\/proxy-remittance-v1\/collect$/;
const digits = (text: string): number => Number(text.replace(/\D/g, ""));

export class TransferCollectionPage {

    private readonly page:Page;
    private readonly afexModal:AfexModalHelper;
    private readonly btnRecaudarGiro: Locator;
    private readonly cashCollectOption:Locator;
    private readonly wireTransferCollectOption:Locator;
    private readonly tbkCollectionOption:Locator;
    private readonly tbkCard:Locator;
    private readonly getnetCard:Locator;
    private readonly getnetRadio:Locator;
    private readonly wireCard:Locator;
    private readonly wireRadio:Locator;
    private readonly bankInfoModal:Locator;
    private readonly getnetHeading:Locator;
    private readonly radioBtnRegisterTransfer:Locator;
    private readonly radioBtnSellTransfer:Locator;
    private readonly btnCollectTransfer:Locator;
    private readonly h3transferSuccess:Locator
    private readonly btnRetryCollection:Locator
    private readonly soldUsdInput:Locator;
    private readonly soldUsdCents:Locator;
    private readonly soldClpInput:Locator;

    constructor(page:Page){
        this.page=page;
        this.afexModal= new AfexModalHelper(page);
        this.btnRecaudarGiro = page.getByRole('button', { name: 'Recaudar Giro' });
        this.btnRetryCollection = page.getByRole('button', { name: 'Reintentar' });
        this.cashCollectOption= page.locator("//span[contains(text(),'Efectivo')]");
        this.wireTransferCollectOption= page.locator("//span[contains(text(),'Transferencia bancaria')]");
        this.tbkCollectionOption= page.locator("//span[contains(text(),'Transbank')]");
        this.tbkCard = page.getByText("Transbank (TBK)", { exact: true }).first();
        this.getnetCard = page.getByText("GetNet", { exact: true }).first();
        this.getnetRadio = page.locator("input[name='radio-collectForm'][value='TARJETA']");
        this.wireCard = page.getByText("Transferencia bancaria", { exact: true }).first();
        this.wireRadio = page.locator("input[name='radio-collectForm'][value='WIRE_TRANSFER']");
        this.bankInfoModal = page.getByRole("dialog").filter({ hasText: "Información Bancaria" });
        this.getnetHeading = page.getByRole("heading", { name: "Recaudación por GetNet" });
        this.radioBtnRegisterTransfer= page.locator("//input[@name='radio-collectAction' and @value='REGISTER']")
        this.radioBtnSellTransfer = page.locator("//input[@name='radio-collectAction' and @value='EXCHANGE']")
        this.btnCollectTransfer= page.locator("//span[contains(text(),'Recaudar')]")
        this.h3transferSuccess=page.getByRole('heading', { name: 'Recaudación exitosa' })
        this.soldUsdInput = page.locator("#form_item_amount");
        this.soldUsdCents = page.locator("[data-testid='input-number-collect-amount'] .decimal-fixed > span").first();
        this.soldClpInput = page.locator("input[disabled]:not([placeholder]):visible").first();
    }

async clickOnRecaudarGiro(): Promise<void> {
    await this.btnRecaudarGiro.click();
}

/** Espera a que carguen las formas de recaudación (reintenta una vez si el servicio responde error). */
private async waitForCollectOptions(): Promise<void> {
    await this.afexModal.expectModalMainNotVisible();
    await this.afexModal.waitForSpinnerToDisappear().catch(() => {});
    // Si aparece error "Error obteniendo formas de recaudación", reintentar una vez
    try {
        await this.btnRetryCollection.waitFor({ state: 'visible', timeout: 5_000 });
        await this.btnRetryCollection.click();
        await this.afexModal.waitForSpinnerToDisappear().catch(() => {});
    } catch {
        // No apareció el error de recaudación, continuar normal
    }
    // Esperar que el ant-modal-wrap (que puede interceptar clicks) desaparezca
    await this.page.locator('.ant-modal-wrap').waitFor({ state: 'hidden', timeout: TEST_TIMEOUTS.MODAL_OPERATION }).catch(() => {});
}

async clickOnCashCollectOption(): Promise<void> {
    await this.waitForCollectOptions();
    await this.cashCollectOption.waitFor({state:'visible', timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE});
    await this.cashCollectOption.click();
}

async clickOnWireTransferCollectOption(): Promise<void> {
    await this.wireTransferCollectOption.click();
}

async clickOnTbkCollectionOption(): Promise<void> {
    await this.tbkCollectionOption.click();
}

async clickOnRegisterTransfer(): Promise<void> {
    await this.radioBtnRegisterTransfer.click();
}

async clickOnSellTransfer(): Promise<void> {
    await this.radioBtnSellTransfer.click();
}

/** Verifica que la acción de recaudación (REGISTER = «Registrar giro», EXCHANGE = «Vender y Registrar Giro») quedó marcada. */
async expectCollectActionChecked(action: CollectAction): Promise<void> {
    await expect(action === "REGISTER" ? this.radioBtnRegisterTransfer : this.radioBtnSellTransfer).toBeChecked();
}

/**
 * Espera a que la pantalla pinte la opción como marcada (clase `ant-radio-wrapper-checked`, no solo el `input`)
 * y a que se asiente el repintado; devuelve su etiqueta para dejarla en la evidencia.
 */
async expectCollectActionPainted(action: CollectAction): Promise<{ action: CollectAction; label: string }> {
    const radio = action === "REGISTER" ? this.radioBtnRegisterTransfer : this.radioBtnSellTransfer;
    const wrapper = radio.locator("xpath=ancestor::label[contains(@class,'ant-radio-wrapper')]");
    await expect(wrapper).toHaveClass(/ant-radio-wrapper-checked/);
    await expect(wrapper.locator(".ant-radio-checked")).toBeVisible();
    await this.page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    return { action, label: (await wrapper.innerText()).replace(/\s+/g, " ").trim() };
}

/** Elige «Efectivo» y la acción de recaudación, y verifica que quedó marcada. */
async chooseCashAction(action: CollectAction): Promise<void> {
    await this.clickOnCashCollectOption();
    if (action === "EXCHANGE") await this.clickOnSellTransfer();
    else await this.clickOnRegisterTransfer();
    await this.expectCollectActionChecked(action);
}

/** Espera el resultado de «Recaudar»: modal «Recaudación exitosa», modal de error o vencimiento del plazo. */
async waitForCollectOutcome(timeout: number): Promise<CollectOutcome> {
    const never = new Promise<never>(() => undefined);
    let timer: NodeJS.Timeout | undefined;
    const outcome = await Promise.race([
        this.h3transferSuccess.waitFor({ state: "visible", timeout }).then(() => "success" as const, () => never),
        this.afexModal.waitForUnexpectedError(timeout).then(() => "error" as const, () => never),
        new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), timeout + 1_000); }),
    ]);
    if (timer) clearTimeout(timer);
    return outcome;
}

/** Detalle de la recaudación de tarjeta tal como lo muestra la pantalla (cargo por servicio, subtotal y total). */
private async readCardChargeDetail(): Promise<string> {
    const read = (): Promise<string> => this.page.evaluate(() => {
        const leaf = [...document.querySelectorAll("*")].filter((e) => e.children.length === 0 && /Detalle de la recaudaci[oó]n/.test(e.textContent ?? "")).pop();
        let node: Element | null = leaf ?? null;
        while (node && !/Monto total a recaudar/.test(node.textContent ?? "")) node = node.parentElement;
        return ((node as HTMLElement | null)?.innerText ?? "").replace(/\s+/g, " ").trim();
    });
    await expect.poll(read, { timeout: TEST_TIMEOUTS.NORMAL_OPERATION }).toMatch(/Monto total a recaudar/);
    return read();
}

/**
 * Elige «Transbank (TBK)» y el tipo de tarjeta (CREDIT / DEBIT), espera a que el radio quede marcado y devuelve
 * lo que muestra la pantalla: etiqueta del radio y detalle (cargo por servicio, subtotal, total) en CLP.
 */
async chooseTbkCard(type: "CREDIT" | "DEBIT"): Promise<{ label: string; detail: string; charge: number; subtotal: number; total: number }> {
    await this.waitForCollectOptions();
    await this.tbkCard.waitFor({ state: "visible", timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await this.tbkCard.click();
    const wrapper = this.page.locator("label.ant-radio-wrapper").filter({ has: this.page.locator(`input[name='radio-cardType'][value='${type}']`) });
    await wrapper.click();
    await expect(wrapper).toHaveClass(/ant-radio-wrapper-checked/);
    await this.page.mouse.move(0, 0); // quita el hover (tooltip del cargo) para que se vea la opción elegida
    const detail = await this.readCardChargeDetail();
    const amount = (label: RegExp): number => Number(detail.match(label)?.[1]?.replace(/\./g, "") ?? NaN);
    return {
        label: (await wrapper.innerText()).replace(/\s+/g, " ").trim(),
        detail,
        charge: amount(/Cargo por Servicio[^$]*\$\s*([\d.]+)/),
        subtotal: amount(/Monto subtotal[^$]*\$\s*([\d.]+)/),
        total: amount(/Monto total a recaudar[^$]*\$\s*([\d.]+)/),
    };
}

/**
 * Elige «GetNet» (radio `TARJETA`) y devuelve lo que muestra la pantalla: etiqueta y detalle (cargo por servicio, subtotal, total)
 * en CLP. No hay tipo de tarjeta que elegir: crédito o débito se decide en la terminal. El monto no es editable.
 */
async chooseGetnet(): Promise<{ label: string; detail: string; charge: number; subtotal: number; total: number }> {
    await this.waitForCollectOptions();
    await this.getnetCard.waitFor({ state: "visible", timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await this.getnetCard.click();
    await expect(this.getnetRadio).toBeChecked();
    await expect(this.getnetHeading).toBeVisible({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await this.page.mouse.move(0, 0);
    const detail = await this.readCardChargeDetail();
    // El monto sigue al «$» sin espacio («Cargo por Servicio: $$603»): se salta todo lo que no sea un dígito.
    const amount = (label: RegExp): number => Number(detail.match(label)?.[1]?.replace(/\./g, "") ?? NaN);
    return {
        label: "GetNet · Recaudación con tarjeta de crédito o débito (GetNet)",
        detail,
        charge: amount(/Cargo por Servicio\D*([\d.]+)/),
        subtotal: amount(/Monto subtotal a recaudar\D*([\d.]+)/),
        total: amount(/Monto total a recaudar\D*([\d.]+)/),
    };
}

/**
 * Elige «Transferencia bancaria» y devuelve lo que muestra la pantalla: «Monto a recaudar» en USD, «Monto nacional» en CLP
 * (el monto que después se verifica en «Transferencias») y el aviso del tiempo de verificación. Solo en «Vender y Registrar Giro».
 */
async chooseWireTransfer(): Promise<{ usd: number; clp: number; notice: string }> {
    await this.waitForCollectOptions();
    await this.wireCard.waitFor({ state: "visible", timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await this.wireCard.click();
    await expect(this.wireRadio).toBeChecked();
    await expect(this.page.getByText("Recaudación por transferencia")).toBeVisible({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await expect(this.soldUsdInput).toHaveValue(/\d/, { timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await expect.poll(async () => digits(await this.soldClpInput.inputValue()), { timeout: TEST_TIMEOUTS.NORMAL_OPERATION }).toBeGreaterThan(0);
    await this.page.mouse.move(0, 0);
    const usd = digits(await this.soldUsdInput.inputValue()) + digits(await this.soldUsdCents.innerText()) / 100;
    const notice = (await this.page.getByText(/tiempo estimado de espera/i).first().innerText()).replace(/\s+/g, " ").trim();
    return { usd, clp: digits(await this.soldClpInput.inputValue()), notice };
}

/** Espera el resultado de «Recaudar» con transferencia: modal «Información Bancaria», modal de error o vencimiento del plazo. */
async waitForBankInfo(timeout: number): Promise<CollectOutcome | "bank-info"> {
    const never = new Promise<never>(() => undefined);
    let timer: NodeJS.Timeout | undefined;
    const outcome = await Promise.race([
        this.bankInfoModal.waitFor({ state: "visible", timeout }).then(() => "bank-info" as const, () => never),
        this.afexModal.waitForUnexpectedError(timeout).then(() => "error" as const, () => never),
        new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), timeout + 1_000); }),
    ]);
    if (timer) clearTimeout(timer);
    return outcome;
}

/** Datos bancarios que el modal pide indicar al cliente (banco, cuenta, RUT, correo) y sus condiciones. */
async readBankInfo(): Promise<string> {
    return (await this.bankInfoModal.innerText()).replace(/\s+/g, " ").trim();
}

async goToGiroDetail(): Promise<void> {
    await this.bankInfoModal.getByRole("button", { name: "Ir al detalle del giro" }).click();
}

/**
 * Efectivo mixto USD + CLP: elige «Vender y Registrar Giro» y reparte el total. «Monto a recaudar» es la parte que se vende
 * (se cobra en CLP; sus centavos están fijos y son los del total); lo que falta hasta el total se cobra en USD en efectivo.
 * Espera a que el servicio `collect` cotice la parte vendida y comprueba que «Monto nacional» muestre ese mismo CLP.
 * `totalUsd` solo se pasa al volver a elegir tras un reintento (el campo ya no muestra el total).
 */
async chooseMixedCash(usdCash: number, totalUsd?: number): Promise<MixedCash> {
    await this.chooseCashAction("EXCHANGE");
    await expect(this.soldUsdInput).toHaveValue(/\d/, { timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    const cents = digits(await this.soldUsdCents.innerText()) / 100;
    const total = totalUsd ?? digits(await this.soldUsdInput.inputValue()) + cents;
    const soldWhole = Math.floor(total) - usdCash;
    expect(Number.isInteger(usdCash) && soldWhole >= 1, `parte en USD (${usdCash}) válida para un total de ${total} USD`).toBe(true);
    const usdSold = soldWhole + cents;

    // El campo recotiza con cada dígito; se espera la respuesta del monto final
    const quoted = this.page.waitForResponse((r) => {
        if (!COLLECT_API.test(r.url())) return false;
        try { return r.request().postDataJSON()?.quoteParams?.amount === usdSold; } catch { return false; }
    }, { timeout: TEST_TIMEOUTS.NORMAL_OPERATION * 3 });
    await this.soldUsdInput.click();
    await this.soldUsdInput.press("End");
    for (let i = 0; i < 8; i++) await this.soldUsdInput.press("Backspace"); // el campo no admite «seleccionar todo»
    await this.soldUsdInput.pressSequentially(String(soldWhole), { delay: 80 });
    const quote = ((await (await quoted).json()) as { data?: { data?: { quote?: { convertedAmount: number; exchangeRate: number } } } }).data?.data?.quote;
    expect(quote, "el servicio collect cotizó la parte vendida").toBeDefined();

    await expect.poll(async () => digits(await this.soldClpInput.inputValue()), { message: "«Monto nacional» = CLP que informa el servicio collect", timeout: TEST_TIMEOUTS.NORMAL_OPERATION }).toBe(quote!.convertedAmount);
    await this.page.mouse.move(0, 0);
    return { totalUsd: total, usdCash, usdSold, clpSold: quote!.convertedAmount, rate: quote!.exchangeRate };
}

async clickOnCollectTransfer(): Promise<void> {
    await this.btnCollectTransfer.click();
}

async expectCollectingModalVisisble(): Promise<void> {
    await this.afexModal.expectModalWithSuggestionsNotVisible();
}

async expectSummaryModalVisible(): Promise<void> {
    await expect(this.h3transferSuccess).toBeVisible({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
}

async clickOnBtnConfirmInModal(): Promise<void> {
    await this.afexModal.clickConfirmButton();
}

}