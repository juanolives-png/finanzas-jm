// Lectores de archivos del módulo Cobros.
// - Payway: "Liquidaciones diarias en pesos (delimitadas por punto y coma)" que se baja del portal.
// - Banco: extracto de BBVA (Net Cash) en Excel (.xls/.xlsx). Lee la hoja "Movimientos Históricos";
//   si no está, la primera hoja que tenga la fila de títulos Fecha / Concepto / Crédito / Débito.
import { createHash } from "node:crypto";
import * as XLSX from "xlsx";

export type ParsedSettlement = {
  date: Date; brand: string; establishment: string; gross: number; fee: number; taxes: number; net: number;
};
export type ParsedMovement = {
  account: string; date: Date; valueDate: Date | null; concept: string; code: string | null; docNumber: string | null;
  office: string | null; amount: number; detail: string | null; hash: string;
};
export type ParsedFile =
  | { kind: "payway"; rows: ParsedSettlement[] }
  | { kind: "banco"; bank: string; account: string; rows: ParsedMovement[] };

const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();
const stripZeros = (s: string) => s.replace(/^0+(?=\d)/, "");

/** Número que puede venir como 1234.56, "1234.56", "1.234,56" o "-1.234,56". */
export function toNumber(v: unknown): number {
  if (typeof v === "number") return v;
  let s = clean(v).replace(/\$/g, "").replace(/\s/g, "");
  if (!s) return 0;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/** Fecha "2026-11-27", "27-11-2026" o "27/11/2026" → Date (UTC, sin hora). */
export function toDate(v: unknown): Date | null {
  if (v instanceof Date) return new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()));
  const s = clean(v);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  return null;
}

export function parseCobroFile(name: string, buf: Buffer): ParsedFile {
  const head = buf.subarray(0, 200).toString("latin1");
  if (/payway/i.test(head) || /TOTAL_BRUTO/i.test(buf.subarray(0, 600).toString("latin1"))) return { kind: "payway", rows: parsePayway(buf) };
  if (/\.(xls|xlsx)$/i.test(name) || buf.subarray(0, 4).toString("hex") === "d0cf11e0" || buf.subarray(0, 2).toString() === "PK") return parseBank(buf);
  throw new Error("No reconozco el archivo. Subí la liquidación de Payway (CSV con punto y coma) o el extracto del banco en Excel.");
}

function parsePayway(buf: Buffer): ParsedSettlement[] {
  const text = buf.toString("utf8").replace(/^﻿/, "");
  const lines = text.split(/\r?\n/);
  const h = lines.findIndex((l) => /FECHA;MARCA;ESTABLECIMIENTO/i.test(l));
  if (h < 0) throw new Error("El archivo de Payway no tiene la fila de títulos FECHA;MARCA;ESTABLECIMIENTO…");
  const cols = lines[h].split(";").map((c) => c.trim().toUpperCase());
  const ix = (name: string) => cols.indexOf(name);
  const need = ["FECHA", "MARCA", "ESTABLECIMIENTO", "TOTAL_BRUTO", "COSTO_DE_SERVICIO", "IMPUESTOS", "TOTAL_NETO"];
  for (const n of need) if (ix(n) < 0) throw new Error(`Al archivo de Payway le falta la columna ${n}`);
  const out: ParsedSettlement[] = [];
  for (const line of lines.slice(h + 1)) {
    if (!line.trim()) continue;
    const c = line.split(";");
    const date = toDate(c[ix("FECHA")]);
    if (!date) continue;
    out.push({
      date,
      brand: clean(c[ix("MARCA")]).toUpperCase(),
      establishment: stripZeros(clean(c[ix("ESTABLECIMIENTO")])),
      gross: toNumber(c[ix("TOTAL_BRUTO")]),
      fee: Math.abs(toNumber(c[ix("COSTO_DE_SERVICIO")])),
      taxes: Math.abs(toNumber(c[ix("IMPUESTOS")])),
      net: toNumber(c[ix("TOTAL_NETO")]),
    });
  }
  if (!out.length) throw new Error("El archivo de Payway no tiene liquidaciones");
  return out;
}

function parseBank(buf: Buffer): ParsedFile {
  const wb = XLSX.read(buf, { type: "buffer", cellDates: false });
  const names = [...wb.SheetNames].sort((a, b) => Number(/hist/i.test(b)) - Number(/hist/i.test(a)));
  for (const sn of names) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sn], { header: 1, raw: true, defval: "" });
    const h = rows.findIndex((r) => {
      const t = r.map((x) => clean(x).toLowerCase());
      return t[0] === "fecha" && t.some((x) => x === "concepto") && t.some((x) => x.startsWith("cr"));
    });
    if (h < 0) continue;
    const title = rows[h].map((x) => clean(x).toLowerCase());
    const col = (...opts: string[]) => title.findIndex((t) => opts.some((o) => t.startsWith(o)));
    const iDate = 0, iValue = col("fecha valor"), iConcept = col("concepto"), iCode = col("codigo", "código");
    const iDoc = col("número documento", "numero documento", "nro de cheque", "nro"), iOffice = col("oficina");
    const iCred = col("crédito", "credito"), iDeb = col("débito", "debito"), iDetail = col("detalle");
    // Datos de la cabecera: "Cuenta: 305-310570/8(CC $)"
    let account = "";
    for (const r of rows.slice(0, h)) if (/^cuenta/i.test(clean(r[0]))) account = clean(r[1]).replace(/\(.*\)$/, "").trim();
    const seen = new Map<string, number>();
    const out: ParsedMovement[] = [];
    for (const r of rows.slice(h + 1)) {
      const date = toDate(r[iDate]);
      if (!date) continue;
      const amount = toNumber(r[iCred]) + (iDeb >= 0 ? -Math.abs(toNumber(r[iDeb])) : 0);
      const concept = clean(r[iConcept]);
      const code = iCode >= 0 ? clean(r[iCode]) || null : null;
      // Mismo renglón repetido en el mismo extracto (dos comisiones iguales el mismo día): se cuentan con un índice.
      const base = [account, date.toISOString().slice(0, 10), concept, code ?? "", amount.toFixed(2)].join("|");
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      out.push({
        account, date, valueDate: iValue >= 0 ? toDate(r[iValue]) : null, concept, code,
        docNumber: iDoc >= 0 ? clean(r[iDoc]) || null : null, office: iOffice >= 0 ? clean(r[iOffice]) || null : null,
        amount, detail: iDetail >= 0 ? clean(r[iDetail]) || null : null,
        hash: createHash("sha1").update(`${base}|${n}`).digest("hex"),
      });
    }
    if (out.length) return { kind: "banco", bank: "BBVA", account: account || "sin número", rows: out };
  }
  throw new Error("No encontré movimientos en el Excel. Tiene que tener la fila de títulos Fecha / Concepto / Crédito / Débito.");
}
