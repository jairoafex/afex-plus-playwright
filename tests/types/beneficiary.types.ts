export type IdentificationType =
  | "CARNET DE EXTRANJERIA"
  | "CEDULA DE CIUDADANIA"
  | "PASAPORTE"
  | "RUT"
  | "DNI"
  | "DOCUMENTO NACIONAL DE IDENTIDAD (DNI)"
  | "REGISTRO UNICO DE CONSTRIBUYENTE"
  | "RUC";

export type AccountType = "CUENTA AHORRO" | "CUENTA CORRIENTE";

export type BeneficiaryRelationship = "Madre" | "Hijo" | "Hermano" | "Amigo";

export type FundsSource = "Salario" | "Ahorros" | "Negocios";

export type Purpose = "Salario" | "Regalo" | "Impuestos";

export type DepositCurrency = "MONEDA LOCAL";

export type BeneficiaryType = "PERSONA" | "EMPRESA";

/** Beneficiario para envíos a Perú vía BCP — Retiro en efectivo. */
export interface PeruBcpCashBeneficiary {
  name: string;
  surname: string;
}

/** Beneficiario para envíos a Perú vía YAPE — Depósito a billetera. */
export interface PeruYapeDepositBeneficiary {
  name: string;
  surname: string;
  phone: string;
  purpose: string;
}

/** Beneficiario para envíos a Perú vía Afex Pay — Depósito a cuenta (CCI). El banco no se autocompleta: se elige por el prefijo del CCI. */
export interface PeruAfexPayDepositBeneficiary {
  name: string;
  surname: string;
  identificationType: IdentificationType;
  identificationNumber: string;
  /** Código de cuenta interbancario (20 dígitos). */
  cci: string;
  /** Texto del banco tal como aparece en el selector (p. ej. «CMAC CUSCO»). */
  bankName: string;
}

/** Beneficiario para envíos a Perú vía Afex Pay — Wallet (billetera Yape o Plin). */
export interface PeruAfexPayWalletBeneficiary {
  name: string;
  surname: string;
  identificationType: IdentificationType;
  identificationNumber: string;
  wallet: "YAPE" | "PLIN";
  /** Teléfono asociado a la billetera, con prefijo 51. */
  phone: string;
}

/** Beneficiario para envíos a Venezuela vía Cbpay — Depósito bancario. */
export interface VenezuelaCbpayDepositBeneficiary {
  name: string;
  surname: string;
  identificationNumber: string;
  accountNumber: string;
}

/** Beneficiario para envíos a Venezuela vía Cbpay — Wallet (pago móvil). */
export interface VenezuelaCbpayWalletBeneficiary {
  name: string;
  surname: string;
  identificationNumber: string;
  phone: string;
  bankName: string;
}
