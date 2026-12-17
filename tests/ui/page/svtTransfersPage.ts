import { expect, type Locator, type Page } from "@playwright/test";
import { TEST_TIMEOUTS } from "../../../utils/constants/timeouts";

const digits = (text: string): number => Number(text.replace(/\D/g, ""));
/** La tabla se vuelve a pintar con cada consulta periódica (`transfer-payments/all`): sin plazo, un clic esperaría indefinidamente. */
const ACTION = { timeout: TEST_TIMEOUTS.NORMAL_OPERATION } as const;

/** Lo que muestra la fila de una transferencia por verificar. */
export interface SvtRowFacts {
  /** Estado (insignia): «Pendiente». */
  status: string;
  /** «Monto de operación» en CLP (la pantalla lo muestra como `$19442.00`). */
  operationAmount: number;
}

/** Lo que informan los avisos de la validación. */
export interface SvtAcceptance {
  /** Aviso de confirmación «Validación “Aceptado”» (plazo de 90 minutos para revertir). */
  confirmText: string;
  /** Aviso de resultado («Transacción actualizada…»). */
  resultText: string;
}

/**
 * «Transferencias» (SVT): micro-frontend donde se verifica la transferencia bancaria de un giro (ruta `/svt`).
 * Usa su propio prefijo de estilos (`antsvt-`, no `ant-`) y `data-testid` estables. El flujo de una fila pendiente es:
 * fecha y hora de la transferencia → monto transferido → ID de cartola → «Validación en banco» = Aceptado → confirmar.
 * Mientras la transferencia siga pendiente el giro queda en PRE-GIRO; el plazo informado al cliente es de 15 minutos.
 */
export class SvtTransfersPage {
  private readonly menuLink: Locator;
  private readonly pendingTab: Locator;
  private readonly acceptedTab: Locator;

  constructor(private readonly page: Page) {
    this.menuLink = page.locator('a[href="/svt"]').first();
    this.pendingTab = page.getByText("Pendientes", { exact: true }).first();
    this.acceptedTab = page.getByText("Aceptados", { exact: true }).first();
  }

  private row(code: string): Locator {
    return this.page.locator("tbody tr", { hasText: code }).first();
  }

  /** Abre «Transferencias» desde el menú (navegación del front: recargar pide ingresar de nuevo) y deja la pestaña «Pendientes». */
  async open(): Promise<void> {
    await this.menuLink.click(ACTION);
    await this.page.waitForURL(/\/svt/, { timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await expect(this.pendingTab).toBeVisible({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE * 2 });
    await this.pendingTab.click(ACTION);
  }

  async waitForRow(code: string): Promise<void> {
    await expect(this.row(code), `el giro ${code} figura en Transferencias › Pendientes`).toBeVisible({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
  }

  async rowFacts(code: string): Promise<SvtRowFacts> {
    const row = this.row(code);
    return {
      status: (await row.locator(".svt-transfer-state-badge").innerText()).trim(),
      operationAmount: Math.trunc(Number((await row.locator("[data-testid='amount-cell']").innerText()).replace(/[^\d.]/g, ""))),
    };
  }

  /** «Fecha y hora transferencia»: elige hoy y la hora y minuto actuales en el selector y confirma con «Aceptar». */
  async pickTransferDateNow(code: string): Promise<void> {
    const row = this.row(code);
    await row.locator(".antsvt-picker input").click(ACTION);
    const popup = this.page.locator(".antsvt-picker-dropdown").filter({ visible: true }).first();
    await popup.locator("td.antsvt-picker-cell-today").click(ACTION);
    const now = new Date();
    const columns = popup.locator(".antsvt-picker-time-panel-column");
    await columns.nth(0).getByText(String(now.getHours()).padStart(2, "0"), { exact: true }).click(ACTION);
    await columns.nth(1).getByText(String(now.getMinutes()).padStart(2, "0"), { exact: true }).click(ACTION);
    await popup.getByRole("button", { name: "Aceptar" }).click(ACTION);
    await expect(row.locator(".antsvt-picker input"), "la fecha y hora quedan escritas en la fila").not.toHaveValue("");
  }

  /** Celda editable (0 = «Monto transferido», 1 = «ID de cartola»): lápiz → escribir → el mismo botón confirma. */
  private async editCell(code: string, index: 0 | 1, value: string): Promise<Locator> {
    const row = this.row(code);
    const edit = row.locator("[data-testid='edit-button']").nth(index);
    await edit.click(ACTION);
    await row.locator("input.antsvt-input").first().fill(value, ACTION);
    await edit.click(ACTION);
    const cell = row.locator("[data-testid='cell-value']").nth(index);
    await expect(cell, "la celda muestra lo escrito").not.toBeEmpty();
    return cell;
  }

  /** «Monto transferido»: el mismo monto de operación, sin decimales. */
  async setTransferredAmount(code: string, amount: number): Promise<void> {
    const cell = await this.editCell(code, 0, String(amount));
    await expect.poll(async () => digits(await cell.innerText()), { message: "monto transferido escrito" }).toBe(amount);
  }

  async setCartolaId(code: string, id: string): Promise<void> {
    const cell = await this.editCell(code, 1, id);
    await expect(cell).toHaveText(id);
  }

  /**
   * «Validación en banco» → «Aceptado» → confirma el aviso «Validación “Aceptado”» → confirma el aviso «Transacción actualizada».
   * Los avisos salen arriba a la derecha (no son diálogos) y el primero lleva «Cancelar» y «Aceptar».
   */
  async acceptValidation(code: string): Promise<SvtAcceptance> {
    const row = this.row(code);
    // El menú puede cerrarse si la tabla se repinta justo en ese momento: se repite la secuencia completa
    await expect(async () => {
      await row.locator(".svt-dropdown-cell-placeholder").click(ACTION);
      await this.page.getByRole("menuitem", { name: "Aceptado" }).click(ACTION);
    }).toPass({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE, intervals: [1_000] });

    const confirm = this.page.getByText(/Se dar[aá] curso a la transacci[oó]n una vez confirmada/);
    await expect(confirm, "aviso de confirmación de la validación").toBeVisible({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    const confirmText = (await this.page.locator("[class*='notification-notice']").filter({ hasText: /Validaci[oó]n/ }).first().innerText()).replace(/\s+/g, " ").trim();
    await this.page.getByRole("button", { name: "Aceptar", exact: true }).click(ACTION);

    const result = this.page.getByText(/Transacci[oó]n actualizada/).first();
    await expect(result, "aviso «Transacción actualizada»").toBeVisible({ timeout: TEST_TIMEOUTS.MODAL_OPERATION });
    const resultText = (await this.page.locator("[class*='notification-notice'], [role='dialog']").filter({ hasText: /Transacci[oó]n actualizada/ }).first().innerText()).replace(/\s+/g, " ").trim();
    // Si el aviso trae un botón de cierre/confirmación se presiona; si no, se cierra solo. La transferencia ya quedó aceptada (aviso de arriba; `expectAccepted`
    // la comprueba) y la tabla se repinta cada segundo, así que si el botón se desmonta no se falla el caso por ese cierre opcional.
    const ok = this.page.getByRole("button", { name: /^(Aceptar|Entendido|OK|Confirmar|Continuar|Cerrar)$/i }).first();
    if (await ok.isVisible()) await ok.click({ timeout: 3_000 }).catch(() => undefined);
    return { confirmText, resultText };
  }

  /** Tras aceptar, la transferencia deja «Pendientes» y aparece en «Aceptados». */
  async expectAccepted(code: string): Promise<void> {
    await expect(this.row(code), "la transferencia sale de «Pendientes»").toBeHidden({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await this.acceptedTab.click(ACTION);
    await expect(this.row(code), "la transferencia figura en «Aceptados»").toBeVisible({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
  }
}
