/**
 * Configuración centralizada de timeouts (única fuente) para evitar tests inestables.
 */

export const TEST_TIMEOUTS = {
  // Esperas cortas para elementos que deberían estar disponibles rápido
  ELEMENT_VISIBLE: 45_000, // 45s - Elemento debería estar visible
  ELEMENT_ATTACHED: 5_000, // 5s - Elemento debería estar en el DOM

  // Esperas medianas para operaciones normales
  NORMAL_OPERATION: 15_000, // 15s - Operación normal (click, fill, etc)

  // Esperas largas para operaciones de carga/backend
  LOADING_SPINNER: 25_000, // 25s - Esperar a que desaparezca un spinner
  MODAL_OPERATION: 28_000, // 28s - Modal con operaciones de backend

  // Sondeo de modales opcionales (error DTE, impresión): si no aparecen, se continúa
  OPTIONAL_MODAL: 5_000, // 5s
  OPTIONAL_MODAL_LONG: 10_000, // 10s - tras confirmar la recaudación
} as const;

/**
 * Recaudación (collect/confirm). El confirm con cambio de moneda puede tardar más de ~29 s y
 * cortarse con `net::ERR_FAILED` (PRUEBAS.md §1.4); el backend es idempotente, por eso se reintenta.
 */
export const COLLECT_POLICY = {
  MAX_ATTEMPTS: 3,
  /** Espera máxima de «Recaudación exitosa» o del modal de error en cada intento. */
  ATTEMPT_WAIT: 75_000,
  /** Margen para que el backend termine el confirm antes de decidir si reintentar. */
  SETTLE_GRACE: 45_000,
  /** Tiempo total de un test que crea y recauda un giro (cubre los 3 intentos). */
  TEST_TIMEOUT: 660_000,
} as const;

/**
 * GetNet: el pago se hace en una terminal real. Tras «Recaudar», el confirm queda en WAITING-PAYMENT hasta que una persona
 * paga en la terminal; el test espera «Recaudación exitosa» durante este plazo y falla si nadie paga.
 */
export const GETNET_POLICY = {
  /** Espera máxima del pago en la terminal. */
  PAYMENT_WAIT: 15 * 60_000,
  /** Plazo para que salga el confirm tras «Recaudar» antes de capturar la pantalla de espera. */
  WAITING_SNAPSHOT_TIMEOUT: 20_000,
} as const;

/**
 * Cumplimiento (montos altos): una persona aprueba la tarea de autorización mientras el test espera.
 * El test imprime el código de la tarea y sondea el modal; si nadie aprueba en este plazo, falla.
 */
export const COMPLIANCE_POLICY = {
  /** Espera máxima de la aprobación de Cumplimiento. */
  APPROVAL_WAIT: 20 * 60_000,
} as const;
