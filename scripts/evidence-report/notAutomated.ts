/** Casos de AGR-13030.xlsx que no se pueden comprobar desde la aplicación (o aún no están automatizados). */
export const NOT_AUTOMATED: { ids: string; name: string; reason: string }[] = [
  { ids: "CP028–CP032", name: "Tarifa 0 con flag REGLA / EXCEPCION y cambio de flag", reason: "Requiere cambiar REPARTO_TARIFA / MODELO_TARIFA_CERO en BD Giros." },
  { ids: "CP033", name: "Recaudación efectivo CLP", reason: "Cubierto por CP001 (mismo flujo: «Vender y Registrar Giro»)." },
  { ids: "CP039 y CP041", name: "Pago rechazado y límites de la forma de pago", reason: "Dependen de terminales y medios de pago. La transferencia a verificar (CP040) está automatizada." },
  { ids: "CP046–CP047", name: "comision_matriz en BD Giros y mismo redondeo de tarifa", reason: "Requiere consulta a BD Giros. Los montos se comparan en V1–V5 y V7 de cada caso." },
  { ids: "C-N08 (CL08a, CL08b)", name: "Chile 33.000 CLP con tarjeta (débito y crédito)", reason: "AFEX+ no cobra giros en CLP con Transbank: muestra «Por el momento, las recaudaciones de giros en CLP continuarán operando en ACW» (observado el 2026-12-03). Se cobra en ACW." },
  { ids: "CP048", name: "Reimpresión del comprobante", reason: "Mapeado el 2026-12-11: «Buscar giros» → «Imprimir» → DTE o COMPROBANTE. Hoy termina en error por la configuración de impresión de plus-web, así que solo se puede comprobar el botón y el selector; ver `app-context.md`." },
  { ids: "CP049–CP054", name: "Boletas exenta, afecta, con cargo de tarjeta, tarifa 0 y aceptación SII", reason: "Requieren DTE/SII. El XML del DTE se lee en V4 de cada caso, pero no su aceptación en el SII." },
  { ids: "CP055–CP067", name: "Vouchers contables y anulaciones", reason: "Requieren proceso por lotes, contabilidad (ACW / ACCOUNTING-API) y esperas de ventana." },
  { ids: "CP068–CP071", name: "Cotización previa al despliegue, flag VALIDACION_GIRO_MONTOS, agente integrado, canal sin montos", reason: "Requieren despliegues, flags o canales externos." },
  { ids: "CP073–CP074", name: "Monto alto cerca del máximo y monto mínimo permitido", reason: "Los límites no están definidos en el Excel ni en PRUEBAS.md. El cotizador sí muestra qué agentes aceptan cada monto (`.context/app-context.md`, «Límites de monto del cotizador»); el límite al crear el giro y el de Cumplimiento por agente no están mapeados." },
  { ids: "CP075", name: "Timeout en la confirmación y reintento", reason: "Se cubre con el reintento seguro: si ocurre, queda en «Intentos de recaudación» del caso." },
  { ids: "CP076", name: "Regresión en Pullman y Red Migrantes", reason: "Requiere otras sucursales o canales." },
];
