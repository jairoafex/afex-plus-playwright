import { expect, type Locator, type Page } from "@playwright/test";
import { TEST_TIMEOUTS } from "../../../utils/constants/timeouts";
import type { ComplianceAnswers } from "../../types/scenario.types";

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Pantalla en la que queda el flujo tras «Continuar» del resumen (ver `CompliancePage.stage`). */
export type ComplianceStage = "form" | "authorization" | "collection";

/**
 * Cumplimiento en montos altos: tras «Continuar» del resumen, el `create` responde `TRA_COMPLIANCE_RULE` y el front pide
 * datos adicionales (origen de fondos, propósito, relación) y luego una tarea de autorización que aprueba una persona.
 */
export class CompliancePage {
  private readonly btnContinue: Locator;
  private readonly btnRequestAuthorization: Locator;
  private readonly modal: Locator;

  constructor(private readonly page: Page) {
    this.btnContinue = page.getByRole("button", { name: "Continuar" });
    this.btnRequestAuthorization = page.getByRole("button", { name: "Solicitar autorización" });
    this.modal = page.locator(".ant-modal-content");
  }

  private async selectOption(id: string, optionText: string): Promise<void> {
    const input = this.page.locator(`#form_item_${id}`);
    await input.waitFor({ state: "visible", timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await input.click();
    await this.page
      .locator(".ant-select-dropdown:visible .ant-select-item-option")
      .filter({ hasText: new RegExp(`^${escapeRegExp(optionText)}$`) })
      .click();
  }

  /**
   * En qué pantalla quedó el flujo tras «Continuar» del resumen: el formulario de datos adicionales, directamente la
   * pantalla «Solicitar autorización» (si los datos adicionales ya estaban registrados para el cliente, p. ej. tras un
   * intento anterior que los envió) o las formas de recaudación (el `create` no exigió Cumplimiento).
   */
  async stage(): Promise<ComplianceStage> {
    const form = this.page.locator("#form_item_source");
    // El título de la etapa aparece apenas el front entra en «Recaudación», aunque «Recuperando formas de pago…» (collect) tarde.
    const collection = this.page.getByText(/Selecciona un tipo de recaudaci[oó]n|Recaudación en USD o CLP/).first();
    await form.or(this.btnRequestAuthorization).or(collection).first().waitFor({ state: "visible", timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    if (await form.isVisible()) return "form";
    return (await this.btnRequestAuthorization.isVisible()) ? "authorization" : "collection";
  }

  /** Completa «Complete los datos adicionales para que el envío sea seguro». */
  async fillRequiredFields(answers: ComplianceAnswers): Promise<void> {
    await this.selectOption("source", answers.source);
    await this.selectOption("purpose", answers.purpose);
    await this.selectOption("relationship", answers.relationship);
  }

  async continue(): Promise<void> {
    await this.btnContinue.click();
  }

  /** Presiona «Solicitar autorización» y devuelve el código de la tarea de Cumplimiento. */
  async requestAuthorization(): Promise<string> {
    await this.btnRequestAuthorization.waitFor({ state: "visible", timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await this.btnRequestAuthorization.click();
    const created = this.modal.or(this.page.getByRole("dialog")).filter({ hasText: /C[oó]digo Solicitud|est[aá] siendo atendida por el Jefe de la Sucursal/i }).first();
    await expect(created).toBeVisible({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    const text = (await created.innerText()).replace(/\s+/g, " ");
    // Fuera de horario hábil Cumplimiento no atiende: el modal dice «Su solicitud está siendo atendida por el Jefe de la Sucursal», muestra solo la hora de creación y no da código (confirmado por el usuario, 2026-12-03).
    if (/est[aá] siendo atendida por el Jefe de la Sucursal/i.test(text)) {
      throw new Error("Fuera de horario hábil: Cumplimiento no atiende (el modal dice «Su solicitud está siendo atendida por el Jefe de la Sucursal» y no da código). Ejecutar AM01/AM02 en horario hábil, con quien apruebe presente.");
    }
    const code = text.match(/C[oó]digo Solicitud:\s*(\d+)/)?.[1];
    if (!code) throw new Error("No se pudo leer el código de la tarea de Cumplimiento.");
    return code;
  }

  /** Espera a que una persona apruebe la tarea; falla si Cumplimiento la rechaza o vence el plazo. */
  async waitForApproval(timeout: number): Promise<void> {
    const approved = this.modal.filter({ hasText: /fue aprobada por el [AÁ]rea de Cumplimiento/i });
    const rejected = this.modal.filter({ hasText: /rechazad|denegad|no fue aprobad/i });
    const state = async (): Promise<"approved" | "rejected" | "pending"> =>
      (await approved.isVisible()) ? "approved" : (await rejected.isVisible()) ? "rejected" : "pending";
    await expect.poll(state, { timeout, intervals: [5_000], message: "Esperando la aprobación de Cumplimiento" }).not.toBe("pending");
    if ((await state()) === "rejected") throw new Error("Cumplimiento rechazó la tarea de autorización.");
  }

  /** Cierra el modal «Su solicitud fue aprobada…» (el flujo sigue con la creación del giro y su recaudación). */
  async acceptApproval(): Promise<void> {
    await this.modal.filter({ hasText: /aprobada/i }).getByRole("button", { name: "Entendido" }).click();
  }
}
