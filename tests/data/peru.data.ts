import type {
  PeruAfexPayDepositBeneficiary,
  PeruAfexPayWalletBeneficiary,
  PeruBcpCashBeneficiary,
  PeruYapeDepositBeneficiary,
} from "../types/beneficiary.types";
import type { AmountType, MethodPayment } from "../types/feelookup.types";
import type { GiroScenario, QuoteScenario } from "../types/scenario.types";
import { agent, base, COSTO01, DESCUENTO1, DESCUENTO5, GIROCLUB2, randomAmount } from "./scenario-defaults";

export const PERU_BENEFICIARIES = {
  bcpCash: {
    name: "Goku Supersayayin",
    surname: "God",
  } satisfies PeruBcpCashBeneficiary,

  yapeDeposit: {
    name: "Jose Llontop",
    surname: "Vite",
    phone: "51902292319",
    purpose: "Test automatizado",
  } satisfies PeruYapeDepositBeneficiary,

  /** Cuenta real de pruebas (CMAC Cusco, CCI 806…). Monto a recibir en PEN: 563. */
  afexPayDeposit: {
    name: "KATY LIZ",
    surname: "PONCE CUBA",
    identificationType: "DOCUMENTO NACIONAL DE IDENTIDAD (DNI)",
    identificationNumber: "41714070",
    cci: "80600132100927964442",
    bankName: "CMAC CUSCO",
  } satisfies PeruAfexPayDepositBeneficiary,

} as const;

/** Montos (PEN, «Monto a Recibir») de los giros con datos reales de Perú. */
export const PERU_FIXED_AMOUNTS = { afexPayDeposit: "563" } as const;

/** Afex Pay Wallet con billetera Yape (teléfono con prefijo 51). Cada caso tiene su tag `afexpay-wallet-casoN` para correrlo solo. */
const DNI = "DOCUMENTO NACIONAL DE IDENTIDAD (DNI)" as const;
export const PERU_AFEXPAY_WALLET_CASES: { id: string; amount: string; beneficiary: PeruAfexPayWalletBeneficiary }[] = [
  { id: "caso1", amount: "510", beneficiary: { name: "ANA LUCIA", surname: "SALAZAR", identificationType: DNI, identificationNumber: "60566421", wallet: "YAPE", phone: "51912414918" } },
  { id: "caso2", amount: "500", beneficiary: { name: "ANA MARIA", surname: "TAI WONG WUNG", identificationType: DNI, identificationNumber: "26106550", wallet: "YAPE", phone: "51968678406" } },
  { id: "caso3", amount: "99", beneficiary: { name: "CARLOS", surname: "GONZALEZ MARTINEZ", identificationType: DNI, identificationNumber: "90010708", wallet: "YAPE", phone: "51957706572" } },
];

/** Escenarios del cotizador de Perú (AGR-13030): cotización → giro → recaudación. Los ejecuta scenarioFlow. */
const peru = { country: "Perú", city: "Lima", method: "Efectivo" as MethodPayment };
const BC = agent("BC", ["Banco De Credito Bcp", "Efectivo"]);
const IK_PEN = agent("IK", ["Interbank", "Efectivo", "PEN"], { inputs: { recipientPhone: "902292319" } });

export const PERU_SCENARIOS: QuoteScenario[] = [
  {
    ...base, ...peru, ...BC,
    id: "CP001", name: "Cotización envía USD - tarifa no incluida",
    pruebasId: "C-Q01", esperado: "Total = giro + tarifa (USD) × TC", regla: "total-giro-mas-tarifa",
    amount: "70",
  },
  {
    ...base, ...peru, ...BC,
    id: "CP003", name: "Cotización envía CLP - tarifa no incluida",
    pruebasId: "C-Q03", esperado: "Giro = 33.000 CLP (más su equivalente USD); total = giro + tarifa CLP",
    amount: "33000", amountCurrency: "CLP", sendCurrency: "CLP",
  },
  {
    ...base, ...peru, ...IK_PEN,
    id: "CP004", name: "Cotización envía CLP - tarifa incluida - monto exacto",
    pruebasId: "C-Q04", esperado: "Recaudado = 41.500 exacto en caja, ACW, DTE, voucher y comprobante", expect: { collectedClp: 41500 },
    amount: "41500", amountCurrency: "CLP", sendCurrency: "CLP", includeFee: true,
  },
  {
    ...base, ...peru, ...IK_PEN,
    id: "CP005", name: "Cotización envía CLP - tarifa incluida - monto no exacto en USD (borde)",
    pruebasId: "C-Q05", esperado: "Igual que C-Q04, con otro monto que no se puede representar exacto en USD", expect: { collectedClp: 43500 },
    amount: "43500", amountCurrency: "CLP", sendCurrency: "CLP", includeFee: true,
  },
  {
    ...base, ...peru, ...IK_PEN,
    id: "CP006", name: "Cotización recibe PEN - paga en USD",
    pruebasId: "C-Q06", esperado: "Monto a recibir = 151,00 PEN; total en USD", expect: { receive: 151 },
    amountType: "Recibir", amount: "151", amountCurrency: "PEN", payIn: "USD",
  },
  {
    ...base, ...peru, ...IK_PEN,
    id: "CP007", name: "Cotización recibe PEN - paga en CLP",
    pruebasId: "C-Q07", esperado: "Monto a recibir = 78,00 PEN; total en CLP", expect: { receive: 78 },
    amountType: "Recibir", amount: "78", amountCurrency: "PEN", payIn: "CLP",
  },
  {
    ...base, ...peru, ...IK_PEN,
    id: "CP011", name: "Cotización envía USD - paga en moneda local",
    pruebasId: "C-Q11", esperado: "Monto a recibir PEN = giro USD × paridad", regla: "recibe-giro-por-paridad",
    amount: "66",
  },
  {
    ...base, ...peru, ...BC,
    id: "CP012", name: "DESCUENTO1 - envía USD - tarifa no incluida",
    pruebasId: "C-P01", esperado: "Tarifa cobrada = tarifa − 1; total = giro + tarifa cobrada", promo: DESCUENTO1,
    amount: "68", promocode: "DESCUENTO1",
  },
  {
    ...base, ...peru, ...BC,
    id: "CP014", name: "DESCUENTO1 - envía CLP - tarifa no incluida",
    pruebasId: "C-P03", esperado: "Tarifa CLP = equivalente de (tarifa − 1)", promo: DESCUENTO1,
    amount: "33000", amountCurrency: "CLP", sendCurrency: "CLP", promocode: "DESCUENTO1",
  },
  {
    ...base, ...peru, ...IK_PEN,
    id: "CP015", name: "DESCUENTO1 - envía CLP - tarifa incluida",
    pruebasId: "C-P04", esperado: "Recaudado = 46.500 exacto", promo: DESCUENTO1, expect: { collectedClp: 46500 },
    amount: "46500", amountCurrency: "CLP", sendCurrency: "CLP", includeFee: true, promocode: "DESCUENTO1",
  },
  {
    ...base, ...peru, ...IK_PEN,
    id: "CP019", name: "COSTO01 - envía CLP - tarifa incluida",
    pruebasId: "C-P08", esperado: "Tarifa 0; se cobra RB(giro USD × TC), hasta ~10 CLP menos que los 45.000 ingresados (R6 de RULE_CHANGES; antes: recaudado = 45.000)", promo: COSTO01, expect: { fee: 0 },
    amount: "45000", amountCurrency: "CLP", sendCurrency: "CLP", includeFee: true, promocode: "COSTO01",
  },
  {
    ...base, ...peru, ...IK_PEN,
    id: "CP020", name: "COSTO01 - recibe moneda local",
    pruebasId: "C-P09", esperado: "Monto a recibir exacto; tarifa 0", promo: COSTO01, expect: { receive: 100, fee: 0 },
    amountType: "Recibir", amount: "100", amountCurrency: "PEN", promocode: "COSTO01",
  },
  {
    ...base, ...peru, ...IK_PEN,
    id: "CP024", name: "DESCUENTO5 - recibe moneda local",
    pruebasId: "C-P13", esperado: "Monto a recibir intacto; excedente descontado del total", promo: DESCUENTO5, expect: { receive: 60 },
    amountType: "Recibir", amount: "60", amountCurrency: "PEN", promocode: "DESCUENTO5",
  },
  {
    ...base, ...peru, ...BC,
    id: "CP027a", name: "Promocode porcentual GIROCLUB2 - envía USD - tarifa no incluida",
    pruebasId: "C-P (CP027)", esperado: "Promocode porcentual ≠ 100 %: descuento parcial sobre la tarifa; cadena de montos cuadrada", promo: GIROCLUB2,
    amount: "80", promocode: "GIROCLUB2",
  },
  {
    ...base, ...peru, ...BC,
    id: "CP027b", name: "Promocode porcentual GIROCLUB2 - envía CLP - tarifa no incluida",
    pruebasId: "C-P (CP027)", esperado: "Promocode porcentual ≠ 100 %: descuento parcial sobre la tarifa; cadena de montos cuadrada", promo: GIROCLUB2,
    amount: "50000", amountCurrency: "CLP", sendCurrency: "CLP", promocode: "GIROCLUB2",
  },
  {
    ...base, ...peru, ...BC,
    id: "CP027c", name: "Promocode porcentual GIROCLUB2 - envía CLP - tarifa incluida",
    pruebasId: "C-P (CP027)", esperado: "Promocode porcentual ≠ 100 %: descuento parcial sobre la tarifa; recaudado = monto ingresado", promo: GIROCLUB2, expect: { collectedClp: 50000 },
    amount: "50000", amountCurrency: "CLP", sendCurrency: "CLP", includeFee: true, promocode: "GIROCLUB2",
  },
  {
    ...base, ...peru, ...BC,
    id: "CP034", name: "Recaudación efectivo USD",
    pruebasId: "C-F02", esperado: "Recaudado USD = cotizado",
    amount: "70", collectAction: "REGISTER", collectCurrency: "USD",
  },
  {
    ...base, ...peru, ...BC,
    id: "CP042", name: "Pago al beneficiario en efectivo",
    pruebasId: "C-B01", esperado: "Monto a recibir = cotizado",
    amount: "55",
  },
  {
    ...base, ...peru, ...BC,
    id: "CP036", name: "Recaudación con TBK crédito",
    pruebasId: "C-F04", esperado: "Cargo mostrado = cobrado = ACW = DTE; en QA el cargo fue 2 % + IVA del CLP recaudado",
    amount: "55", collectForm: "TBK_CREDIT",
  },
  {
    ...base, ...peru, ...BC,
    id: "CP037", name: "Recaudación con TBK débito",
    pruebasId: "C-F05", esperado: "Igual que C-F04 (1 % + IVA)",
    amount: "55", collectForm: "TBK_DEBIT",
  },
  {
    ...base, ...peru, ...BC,
    id: "CP035", name: "Recaudación en efectivo mixto USD + CLP",
    pruebasId: "C-F03", esperado: "La suma de las partes es igual al total; voucher con la parte CLP correcta",
    // Total 56,50 USD: 36 USD en efectivo + 20,50 USD vendidos (se escribe 20 en «Monto a recaudar»; los 50 centavos son fijos)
    amount: "55", cashUsdPart: 36,
  },
  {
    ...base, ...peru, ...BC,
    id: "CP072", name: "Total terminado en ,5 CLP (borde)",
    pruebasId: "C-E01", esperado: "Redondeo al par, idéntico en toda la cadena (BC 69 USD con TC 997)", regla: "total-giro-mas-tarifa",
    amount: "69",
  },
];

/**
 * Giros base de Perú con cuentas de prueba (no entran al reporte de montos de AGR-13030): BCP efectivo, Yape wallet y Afex Pay con
 * datos reales. El título de cada test es el `name`; el id da el tag (`@pe-b01`) y la carpeta de evidencia. Los ids de campo del
 * beneficiario son los que devuelve `feelookup/fields` de cada agente: `receiverIdType`, `receiverIdCode`, `receiverAccountNumber`
 * (CCI o teléfono), `providerCode` (billetera), `receiverBankCode` y `purpose`.
 */
const BCP_CASH = PERU_BENEFICIARIES.bcpCash;
const YAPE = PERU_BENEFICIARIES.yapeDeposit;
const AFEXPAY_DEPOSIT = PERU_BENEFICIARIES.afexPayDeposit;
const peruGiro = { country: "Perú", includeFee: false, collectAction: "EXCHANGE" as const };
/** Cotiza el «Monto a recibir» en PEN con método Depósito (no pide ciudad). */
const receivePen = { ...peruGiro, method: "Depósito" as MethodPayment, amountType: "Recibir" as AmountType };

/** Efectivo: BCP con monto aleatorio en USD (PE-B01). */
export const PERU_EFECTIVO: GiroScenario[] = [
  {
    ...peruGiro, id: "PE-B01", name: "Crear giro Banco De Credito BCP cotizando monto aleatorio en USD con nuevo beneficiario",
    method: "Efectivo", city: "Lima", amountType: "Enviar", amount: randomAmount("PE-B01", "USD"),
    rowFilter: ["Banco De Credito Bcp"], beneficiary: {}, recipient: { name: BCP_CASH.name, surname: BCP_CASH.surname },
  },
];

/**
 * Efectivo con MoneyGram (agente integrado) y monto bajo fijo (PE-M01): 20 USD a Lima, tarifa 18 USD. El formulario solo pide nombre,
 * apellidos y la declaración de seguridad (`fraudConsent`); bajo los 3.000 USD no hay Cumplimiento.
 */
export const PERU_MONEYGRAM: GiroScenario[] = [
  {
    ...peruGiro, id: "PE-M01", name: "Crear giro MoneyGram efectivo con monto bajo (20 USD) a Lima",
    method: "Efectivo", city: "Lima", amountType: "Enviar", amount: "20",
    rowFilter: ["Moneygram", "Efectivo"], beneficiary: { checks: ["fraudConsent"] },
  },
];

/** Depósito / wallet: Yape con monto aleatorio en PEN (PE-Y01). */
export const PERU_YAPE: GiroScenario[] = [
  {
    ...receivePen, id: "PE-Y01", name: "Crear giro Yape cotizando monto aleatorio en PEN con nuevo beneficiario",
    amount: randomAmount("PE-Y01", "PEN"),
    rowFilter: ["Yape"], beneficiary: { inputs: { receiverAccountNumber: YAPE.phone, purpose: YAPE.purpose } },
    recipient: { name: YAPE.name, surname: YAPE.surname },
  },
];

/** Afex Pay con cuentas reales y monto fijo en PEN: depósito a CCI (PE-A01) y wallet Yape (PE-W01…PE-W03, uno por caso). */
export const PERU_DATOS_REALES: GiroScenario[] = [
  {
    ...receivePen, id: "PE-A01", name: `Crear giro Afex Pay Depósito a CCI (CMAC Cusco) recibiendo ${PERU_FIXED_AMOUNTS.afexPayDeposit} PEN`,
    tags: ["afexpay", "deposito"], amount: PERU_FIXED_AMOUNTS.afexPayDeposit,
    // «!Wallet»: la fila de depósito no puede ser la de Afex Pay Wallet
    rowFilter: ["Afex Pay", "Depósito", "!Wallet"],
    beneficiary: {
      selects: { receiverIdType: AFEXPAY_DEPOSIT.identificationType },
      inputs: { receiverIdCode: AFEXPAY_DEPOSIT.identificationNumber, receiverAccountNumber: AFEXPAY_DEPOSIT.cci },
      // La lista de bancos es larga: se escribe el nombre para filtrar (CMAC Cusco, por el prefijo 806 del CCI)
      searchSelects: { receiverBankCode: AFEXPAY_DEPOSIT.bankName },
    },
    recipient: { name: AFEXPAY_DEPOSIT.name, surname: AFEXPAY_DEPOSIT.surname },
  },
  ...PERU_AFEXPAY_WALLET_CASES.map(
    (w, i): GiroScenario => ({
      ...receivePen, id: `PE-W0${i + 1}`, name: `Crear giro Afex Pay Wallet ${w.id} (${w.beneficiary.wallet} ${w.beneficiary.phone}) recibiendo ${w.amount} PEN`,
      tags: ["afexpay", "wallet", "afexpay-wallet", `afexpay-wallet-${w.id}`], amount: w.amount,
      rowFilter: ["Afex Pay", "Wallet"],
      beneficiary: {
        selects: { receiverIdType: w.beneficiary.identificationType, providerCode: w.beneficiary.wallet },
        inputs: { receiverIdCode: w.beneficiary.identificationNumber, receiverAccountNumber: w.beneficiary.phone },
      },
      recipient: { name: w.beneficiary.name, surname: w.beneficiary.surname },
    })
  ),
];
