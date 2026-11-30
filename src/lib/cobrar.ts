// Cobrar: datos de las cuentas donde le pagan a la empresa y validaciones. Se usa también en el navegador:
// nada de node:* acá (el token va en cobrarToken.ts).
import { z } from "zod";

/** CBU argentino: 22 dígitos con dos dígitos verificadores (bloque banco/sucursal y bloque cuenta). */
export function validCbu(cbu: string) {
  if (!/^\d{22}$/.test(cbu)) return false;
  const d = cbu.split("").map(Number);
  const w1 = [7, 1, 3, 9, 7, 1, 3];
  const c1 = (10 - (w1.reduce((a, w, i) => a + w * d[i], 0) % 10)) % 10;
  const w2 = [3, 9, 7, 1, 3, 9, 7, 1, 3, 9, 7, 1, 3];
  const c2 = (10 - (w2.reduce((a, w, i) => a + w * d[8 + i], 0) % 10)) % 10;
  return c1 === d[7] && c2 === d[21];
}

const txt = (max: number) => z.string().trim().max(max);
const cbu = z.string().trim().refine((v) => v === "" || validCbu(v.replace(/\D/g, "")), "El CBU no es válido (22 números)");

export const LocalAccount = z.object({
  holder: txt(120).min(2, "Falta el titular"),
  cuit: txt(13),
  bank: txt(80),
  account: txt(40),
  cbu,
  alias: txt(40),
}).refine((v) => v.cbu || v.alias, "Cargá el CBU o el alias");

export const IntlAccount = z.object({
  beneficiary: txt(120).min(2, "Falta el beneficiario"),
  bank: txt(80).min(2, "Falta el banco"),
  swift: txt(11).regex(/^[A-Za-z0-9]{8}([A-Za-z0-9]{3})?$/, "El SWIFT tiene 8 u 11 caracteres"),
  account: txt(40),
  cbu,
  currency: txt(3),
  correspondentBank: txt(80),
  correspondentCity: txt(60),
  correspondentSwift: txt(11),
  aba: txt(9),
});

export type Local = z.infer<typeof LocalAccount>;
export type Intl = z.infer<typeof IntlAccount>;

export const STATUS_LABEL: Record<string, string> = {
  pendiente: "Esperando el pago", informado: "Avisó que pagó", cobrado: "Cobrado", anulado: "Anulado",
};
