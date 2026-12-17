import { expect, type Page } from "@playwright/test";
import type { TransferCollectionPage } from "../page/transferCollectionPage";
import { SearchTransferPage } from "../page/searchTransferPage";
import type { AfexModalHelper } from "../../../utils/helpers/afexModal.helper";
import type { NetworkEvidence } from "../../../utils/helpers/networkEvidence.helper";
import { fetchGiroCollected } from "../../../utils/helpers/remittanceApi.helper";
import { env } from "../../../utils/config/env";
import { GIRO_CODE_PATTERN } from "../../data/common.data";
import { COLLECT_POLICY, TEST_TIMEOUTS } from "../../../utils/constants/timeouts";
import type { CapturedCall, CollectAttempt } from "../../types/evidence.types";
import type { CollectAction } from "../../types/scenario.types";

const CONFIRM_RE = /\/proxy-remittance-v1\/confirm$/;
const CREATE_RE = /\/v1\/remittance\/create$/;
/** Antes de decidir un reintento se espera al menos esto a que el confirm termine en el backend. */
const SETTLE_MIN_MS = 15_000;
const SETTLE_POLL_MS = 5_000;

type AttemptBase = Pick<CollectAttempt, "attempt" | "startedAt" | "ms">;
interface Diagnosis {
  confirm: CapturedCall | undefined;
  kind: string;
  retryable: boolean;
}
interface DetailBody {
  data?: { data?: { collectedACW?: unknown } };
}

/** Describe por qué falló la recaudación a partir del último `confirm` observado en la red. */
function describeConfirm(confirm: CapturedCall | undefined, pending: boolean): string {
  if (pending) return "confirm sigue en curso";
  if (!confirm) return "confirm no enviado";
  if (confirm.status === 0) return "confirm sin respuesta (timeout o red)";
  if (confirm.status >= 500) return `error de servidor (${confirm.status})`;
  const inner = (confirm.responseBody as { status?: string } | undefined)?.status;
  if (confirm.status >= 400 || (inner && inner !== "SUCCESS")) {
    return `error de negocio (${confirm.status}${inner ? ` · ${inner}` : ""})`;
  }
  return "confirm respondió OK pero la UI mostró error";
}

/**
 * Recaudación de un giro con recuperación segura ante fallas de tiempo o red.
 *
 * PRUEBAS.md §1.4: ante «Network Error» / «Valide el giro en ACW» el backend es idempotente, así que
 * se reintenta «Recaudar». Solo se reintenta si el confirm no respondió (timeout o red) o respondió 5xx;
 * un error de negocio (4xx) no se reintenta. Cada intento queda en `evidence.record.attempts`.
 *
 * Si el `confirm` se corta (~29 s) pero el backend termina, el front ve el giro ya recaudado, ofrece «Entendido» (no
 * «Reintentar») y cierra la recaudación: no hay nada que reintentar. Entonces el flujo comprueba el estado del giro en el
 * servicio y, si está recaudado, **lo abre desde «Buscar giros»** (§1.4) y continúa; el corte queda como observación.
 */
export class CollectionFlow {
  private readonly search: SearchTransferPage;
  /** Código del giro recuperado desde «Buscar giros»: no hay modal de éxito que cerrar (ver `confirmSuccess`). */
  private recoveredGiro: string | null = null;

  constructor(
    private readonly page: Page,
    private readonly collection: TransferCollectionPage,
    private readonly modal: AfexModalHelper,
    private readonly evidence: NetworkEvidence
  ) {
    this.search = new SearchTransferPage(page);
  }

  /**
   * `STOP_AT_CREATE=1` (validar lo propio de un agente): comprueba que `create` respondió 200 con el giro en PRE-GIRO y devuelve
   * `true`; el test debe terminar ahí, sin recaudar. `collect` y `confirm` son comunes a todos los agentes y se validan con los
   * demás flujos. Sin la variable no hace nada y devuelve `false`.
   */
  async stopAtCreateIfRequested(): Promise<boolean> {
    if (!env.stopAtCreate) return false;
    // La respuesta de `create` puede tardar hasta el corte del gateway (~30 s)
    await expect
      .poll(async () => {
        await this.evidence.flush();
        return this.evidence.find(CREATE_RE, "POST").length;
      }, { timeout: 45_000, message: "El front no envió el create" })
      .toBeGreaterThan(0);
    const calls = this.evidence.find(CREATE_RE, "POST");
    const call = calls[calls.length - 1];
    expect(call.status, `create respondió ${call.status || "sin respuesta"} (${call.ms ?? "?"} ms)`).toBe(200);
    const created = (call.responseBody as { data?: { data?: { transferCode?: string; state?: string } } }).data?.data;
    expect(created?.transferCode ?? "", "create no devolvió el código del giro").toMatch(GIRO_CODE_PATTERN);
    expect(created?.state ?? "", "el giro recién creado debe estar en PRE-GIRO").toMatch(/PRE-?GIRO/i);
    this.evidence.record.giroCode = created?.transferCode ?? "";
    this.evidence.record.observations.push(`STOP_AT_CREATE=1: el flujo terminó en el create (${call.ms} ms); el giro quedó en PRE-GIRO, sin recaudar ni confirmar.`);
    await this.evidence.snapshot("create-ok");
    return true;
  }

  /** Flujo completo sin capturas: elige efectivo + acción, recauda con recuperación y confirma el modal. */
  async collectCash(action: CollectAction): Promise<void> {
    await this.collection.chooseCashAction(action);
    await this.collectWithRecovery(action);
    await this.confirmSuccess();
  }

  /**
   * Presiona «Recaudar» hasta lograr «Recaudación exitosa»; lanza error si no corresponde reintentar o se agotan los intentos.
   * `reselect` deja elegida de nuevo la forma de recaudación antes de reintentar (por defecto, efectivo + acción).
   */
  async collectWithRecovery(action: CollectAction, reselect?: () => Promise<unknown>): Promise<void> {
    for (let n = 1; n <= COLLECT_POLICY.MAX_ATTEMPTS; n++) {
      if ((await this.attempt(n, n === COLLECT_POLICY.MAX_ATTEMPTS)) === "done") return;
      // Deja marcada la forma de cobro antes de volver a presionar «Recaudar»
      if (reselect) await reselect();
      else await this.collection.expectCollectActionChecked(action).catch(() => this.collection.chooseCashAction(action));
    }
  }

  /**
   * Pago con terminal (GetNet): presiona «Recaudar» UNA sola vez y espera hasta `waitMs` a que una persona pague en la terminal.
   * No reintenta (un segundo «Recaudar» abriría otro cobro). `onWaiting` se llama justo tras presionar «Recaudar».
   */
  async collectAwaitingPayment(waitMs: number, onWaiting: () => Promise<void>): Promise<void> {
    const startSeq = this.evidence.lastSeq();
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    await this.collection.clickOnCollectTransfer();
    await onWaiting();
    const outcome = await this.collection.waitForCollectOutcome(waitMs);
    const base: AttemptBase = { attempt: 1, startedAt, ms: Date.now() - t0 };
    await this.evidence.flush();
    const confirm = this.confirmAfter(startSeq);
    if (outcome === "success") {
      this.evidence.record.attempts.push({ ...base, outcome: "ok", uiMessage: "", confirmStatus: confirm?.status ?? null, confirmMs: confirm?.ms ?? null, failureKind: "", giroCollected: true, decision: "Pago confirmado en la terminal GetNet" });
      return;
    }
    // Nunca se reintenta «Recaudar» (abriría otro cobro): con `isLast` el manejo común deja el intento registrado, lee el estado del
    // giro y lanza el error (p. ej. «la UI mostró un error aunque el giro quedó recaudado» si el último confirm se cortó a ~29 s).
    await this.handleFailure(outcome, base, startSeq, true);
  }

  /** Cierra el modal de éxito y los modales de error posteriores (DTE, impresión), que quedan como observación. */
  async confirmSuccess(): Promise<void> {
    // Recuperado por «Buscar giros»: la pantalla ya muestra el detalle del giro y no hubo modal de éxito ni de impresión
    if (this.recoveredGiro) {
      this.recoveredGiro = null;
      return;
    }
    await this.collection.clickOnBtnConfirmInModal();
    this.evidence.record.observations.push(...(await this.modal.dismissErrorIfVisible(TEST_TIMEOUTS.OPTIONAL_MODAL_LONG)));
  }

  private async attempt(n: number, isLast: boolean): Promise<"done" | "retry"> {
    const startSeq = this.evidence.lastSeq();
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    await this.collection.clickOnCollectTransfer();
    const outcome = await this.collection.waitForCollectOutcome(COLLECT_POLICY.ATTEMPT_WAIT);
    const base: AttemptBase = { attempt: n, startedAt, ms: Date.now() - t0 };

    if (outcome === "success") {
      await this.evidence.flush();
      const confirm = this.confirmAfter(startSeq);
      this.evidence.record.attempts.push({
        ...base,
        outcome: "ok",
        uiMessage: "",
        confirmStatus: confirm?.status ?? null,
        confirmMs: confirm?.ms ?? null,
        failureKind: "",
        giroCollected: true,
        decision: "Recaudación exitosa",
      });
      return "done";
    }
    return (await this.handleFailure(outcome, base, startSeq, isLast)) === "recovered" ? "done" : "retry";
  }

  /**
   * Registra la falla del intento. Retorna `retry` si corresponde reintentar «Recaudar» y `recovered` si el giro ya estaba
   * recaudado y quedó abierto desde «Buscar giros»; en cualquier otro caso lanza el error final.
   */
  private async handleFailure(outcome: "error" | "timeout", base: AttemptBase, startSeq: number, isLast: boolean): Promise<"retry" | "recovered"> {
    await this.evidence.snapshot(`recaudacion-intento-${base.attempt}-error`);
    const uiMessage = await this.modal.readUnexpectedErrorText();
    if (uiMessage) this.evidence.record.observations.push(`Intento ${base.attempt} de recaudación: ${uiMessage}`);
    // «Entendido» = el front ya no considera el giro como PREGIRO y cierra la recaudación (vuelve al resumen): no hay cómo reintentar.
    const frontClosed = /entendido/i.test(await this.modal.readUnexpectedErrorButton());
    await this.modal.acceptUnexpectedError();

    const code = this.evidence.createdGiro();
    if (!code) throw new Error("La recaudación falló y no se pudo identificar el código del giro.");
    const collected = await this.settleGiroState(code);
    const diagnosis = await this.diagnose(startSeq);
    const record = (decision: string): void => {
      this.evidence.record.attempts.push({
        ...base,
        outcome: outcome === "error" ? "error-ui" : "timeout-ui",
        uiMessage,
        confirmStatus: diagnosis.confirm?.status ?? null,
        confirmMs: diagnosis.confirm?.ms ?? null,
        failureKind: diagnosis.kind,
        giroCollected: collected,
        decision,
      });
    };

    // confirm cortado por tiempo o red (sin respuesta o 5xx) y el servicio confirma que el giro quedó recaudado
    const confirmCut = !!diagnosis.confirm && (diagnosis.confirm.status === 0 || diagnosis.confirm.status >= 500);
    if (frontClosed && confirmCut && collected === true) {
      const openError = await this.search.openGiro(code).then(() => null, (e: Error) => e);
      if (openError) {
        record(`No se pudo recuperar: el giro ya figura recaudado, pero «Buscar giros» no lo abrió (${openError.message.split("\n")[0]})`);
        throw new Error(`${this.uiErrorButCollected()} Tampoco se pudo abrir el giro ${code} desde «Buscar giros»: ${openError.message.split("\n")[0]}`);
      }
      this.recoveredGiro = code;
      const note = `El confirm se cortó (${diagnosis.kind}${typeof diagnosis.confirm?.ms === "number" ? ` a ${diagnosis.confirm.ms} ms` : ""}) y el front cerró la recaudación; el giro ${code} figura recaudado en el servicio`;
      this.evidence.record.observations.push(`${note}; el flujo continuó abriéndolo desde «Buscar giros» (infraestructura de staging, no defecto del giro)`);
      record(`Recuperado: ${note}. Se abrió el giro desde «Buscar giros» (PRUEBAS.md §1.4); no hay «Reintentar» porque el giro ya no es PRE-GIRO`);
      return "recovered";
    }
    if (frontClosed) {
      record(`No reintenta: el front ofreció «Entendido» y cerró la recaudación (${diagnosis.kind}); no hay «Reintentar»${collected === true ? "; el giro ya figura recaudado" : ""}`);
      throw new Error(
        collected === true
          ? `${this.uiErrorButCollected()} El front cerró la recaudación (${diagnosis.kind}); giro ${code}.`
          : `El front cerró la recaudación sin permitir reintentar (${diagnosis.kind}); giro ${code}.`
      );
    }
    if (!diagnosis.retryable) {
      if (collected === true) {
        record(`No reintenta: ${diagnosis.kind}; el giro ya figura recaudado (la UI mostró error)`);
        throw new Error(this.uiErrorButCollected());
      }
      record(`No reintenta: ${diagnosis.kind}`);
      throw new Error(`Recaudación fallida (${diagnosis.kind}); la causa no es un timeout. Giro ${code}.`);
    }
    if (isLast) {
      record(`Sin más intentos${collected === true ? "; el giro quedó recaudado" : ""}`);
      throw new Error(
        collected === true
          ? this.uiErrorButCollected()
          : `Recaudación fallida tras ${COLLECT_POLICY.MAX_ATTEMPTS} intentos (${diagnosis.kind}); giro ${code}.`
      );
    }
    const state = collected === true ? " y el giro ya figura recaudado" : collected === null ? " (no se pudo leer el estado del giro)" : "";
    record(`Reintenta: falla de tiempo o red; el backend es idempotente (PRUEBAS.md §1.4)${state}`);
    return "retry";
  }

  private uiErrorButCollected(): string {
    return "La UI mostró un error de recaudación aunque el giro quedó recaudado (ver «Intentos de recaudación» en el reporte).";
  }

  private confirmAfter(seq: number): CapturedCall | undefined {
    return this.evidence.find(CONFIRM_RE).filter((c) => c.seq > seq).pop();
  }

  private async diagnose(startSeq: number): Promise<Diagnosis> {
    await this.evidence.flush();
    const confirm = this.confirmAfter(startSeq);
    const pending = this.evidence.isPending(CONFIRM_RE);
    return {
      confirm,
      kind: describeConfirm(confirm, pending),
      retryable: !pending && (!confirm || confirm.status === 0 || confirm.status >= 500),
    };
  }

  /** collectedACW del giro: primero la API; si no responde, el último detalle que consultó el front. */
  private async readGiroCollected(code: string): Promise<boolean | null> {
    const viaApi = await fetchGiroCollected(this.page.request, code);
    if (viaApi !== null) return viaApi;
    await this.evidence.flush();
    const last = this.evidence.find(new RegExp(`/remittance/${code}/detail$`), "GET").pop();
    const collected = (last?.responseBody as DetailBody | undefined)?.data?.data?.collectedACW;
    return typeof collected === "boolean" ? collected : null;
  }

  /** Espera a que el backend termine (confirm sin pendiente) y devuelve el estado de recaudación del giro. */
  private async settleGiroState(code: string): Promise<boolean | null> {
    const t0 = Date.now();
    const seen: { state: boolean | null } = { state: null };
    try {
      await expect
        .poll(
          async () => {
            await this.evidence.flush();
            seen.state = await this.readGiroCollected(code);
            return seen.state === true || (!this.evidence.isPending(CONFIRM_RE) && Date.now() - t0 >= SETTLE_MIN_MS);
          },
          { timeout: COLLECT_POLICY.SETTLE_GRACE, intervals: [SETTLE_POLL_MS] }
        )
        .toBe(true);
    } catch {
      // Vencido el plazo: se decide con el último estado leído
    }
    return seen.state;
  }
}
