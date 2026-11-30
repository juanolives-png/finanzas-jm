// Cobros: arma el resumen a partir de las liquidaciones (Payway) y el extracto del banco.
// La conciliación de tarjetas: Payway liquida por fecha + establecimiento, y el banco lo acredita
// como "CUPONES PRIS 0000000<establecimiento>" (a veces partido en dos renglones, o con un débito de ajuste).
// Se suma lo del banco por día + establecimiento y se compara con el neto de Payway.

export type SettlementRow = {
  provider: string; date: string; brand: string; establishment: string;
  gross: number; fee: number; taxes: number; net: number;
};
export type MovementRow = { account: string; date: string; concept: string; amount: number; detail: string | null };

export type MatchStatus = "acreditado" | "diferencia" | "no_esta" | "sin_extracto";
export type Category = "tarjetas" | "transferencias" | "exterior" | "mercadopago" | "otros";

export const CATEGORY_LABEL: Record<Category, string> = {
  tarjetas: "Tarjetas (Payway)", transferencias: "Transferencias", exterior: "Del exterior", mercadopago: "Mercado Pago", otros: "Otros ingresos",
};

const MP_CUIT = "30703088534"; // Mercado Libre SRL: los retiros de Mercado Pago llegan desde este CUIT
const r2 = (n: number) => Math.round(n * 100) / 100;
const addDays = (iso: string, d: number) => new Date(Date.parse(iso) + d * 86400000).toISOString().slice(0, 10);

export function cuponesEstablishment(concept: string): string | null {
  const m = concept.match(/^CUPONES PRIS\s+0*(\d+)/i);
  return m ? m[1] : null;
}

/** Ingreso del banco → de dónde vino. Los débitos (gastos, pagos) no se clasifican acá. */
export function categorize(m: MovementRow): Category {
  const c = m.concept.toUpperCase();
  const txt = `${c} ${m.detail ?? ""}`;
  if (c.startsWith("CUPONES PRIS")) return "tarjetas";
  if (txt.includes(MP_CUIT) || /MERCADO ?PAGO|MERCADOLIBRE/.test(txt.toUpperCase())) return "mercadopago";
  if (c.startsWith("GP-ORDEN")) return "exterior";
  if (/^(TRANSF|TRF|CR TRF|DNET CREDITO)/.test(c)) return "transferencias";
  return "otros";
}

/** Operación de comercio exterior ("GP-ORDEN DE  4754689.01.8584" → "4754689.01"). */
function exteriorOp(concept: string) {
  const m = concept.match(/^GP-[A-Z.\s]*?\s(\d+\.\d+)/i);
  return m ? m[1] : null;
}

export function buildCobros(settlements: SettlementRow[], movements: MovementRow[], labels: Record<string, string>) {
  const bankFrom = movements.reduce<string | null>((a, m) => (!a || m.date < a ? m.date : a), null);
  const bankTo = movements.reduce<string | null>((a, m) => (!a || m.date > a ? m.date : a), null);

  // Banco: cupones por día + establecimiento
  const cupones = new Map<string, { date: string; establishment: string; amount: number; lines: number; used: boolean }>();
  for (const m of movements) {
    const est = cuponesEstablishment(m.concept);
    if (!est) continue;
    const k = `${m.date}|${est}`;
    const g = cupones.get(k) ?? { date: m.date, establishment: est, amount: 0, lines: 0, used: false };
    g.amount = r2(g.amount + m.amount); g.lines++;
    cupones.set(k, g);
  }

  // Payway: neto por día + establecimiento (puede haber más de una marca en el mismo establecimiento)
  const groups = new Map<string, { date: string; establishment: string; net: number; items: SettlementRow[] }>();
  for (const s of settlements) {
    if (!s.gross && !s.net) continue; // establecimientos sin movimiento: Payway los lista en cero
    const k = `${s.date}|${s.establishment}`;
    const g = groups.get(k) ?? { date: s.date, establishment: s.establishment, net: 0, items: [] };
    g.net = r2(g.net + s.net); g.items.push(s);
    groups.set(k, g);
  }

  const liquidaciones = [...groups.values()].map((g) => {
    let status: MatchStatus = "sin_extracto";
    let bankAmount: number | null = null;
    let bankDate: string | null = null;
    if (bankFrom && bankTo && g.date >= bankFrom && g.date <= bankTo) {
      // mismo día; si no, el mismo importe exacto hasta 3 días después
      let hit = cupones.get(`${g.date}|${g.establishment}`);
      if (!hit || hit.used) {
        hit = undefined;
        for (let d = 1; d <= 3 && !hit; d++) {
          const c = cupones.get(`${addDays(g.date, d)}|${g.establishment}`);
          if (c && !c.used && Math.abs(c.amount - g.net) < 1) hit = c;
        }
      }
      if (hit) {
        hit.used = true; bankAmount = hit.amount; bankDate = hit.date;
        status = Math.abs(hit.amount - g.net) < 1 ? "acreditado" : "diferencia";
      } else status = "no_esta";
    }
    const gross = r2(g.items.reduce((a, s) => a + s.gross, 0));
    const fee = r2(g.items.reduce((a, s) => a + s.fee, 0));
    const taxes = r2(g.items.reduce((a, s) => a + s.taxes, 0));
    return {
      date: g.date, establishment: g.establishment, label: labels[g.establishment] ?? null,
      brands: [...new Set(g.items.map((s) => s.brand))].join(" + "),
      gross, fee, taxes, net: g.net, costPct: gross ? r2(((fee + taxes) / gross) * 100) : 0,
      status, bankAmount, bankDate, diff: bankAmount === null ? null : r2(bankAmount - g.net),
    };
  }).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.establishment.localeCompare(b.establishment)));

  // Cupones en el banco que no aparecen en el archivo de Payway (otro período o falta subir un archivo)
  const sinLiquidacion = [...cupones.values()].filter((c) => !c.used).sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((c) => ({ date: c.date, establishment: c.establishment, label: labels[c.establishment] ?? null, amount: c.amount }));

  // Por mes
  const months = new Map<string, { month: string; gross: number; fee: number; taxes: number; net: number; ok: number; total: number }>();
  for (const l of liquidaciones) {
    const mk = l.date.slice(0, 7);
    const m = months.get(mk) ?? { month: mk, gross: 0, fee: 0, taxes: 0, net: 0, ok: 0, total: 0 };
    m.gross = r2(m.gross + l.gross); m.fee = r2(m.fee + l.fee); m.taxes = r2(m.taxes + l.taxes); m.net = r2(m.net + l.net);
    m.total++; if (l.status === "acreditado") m.ok++;
    months.set(mk, m);
  }

  // Por establecimiento
  const est = new Map<string, { establishment: string; label: string | null; brands: Set<string>; gross: number; cost: number; net: number; count: number }>();
  for (const l of liquidaciones) {
    const e = est.get(l.establishment) ?? { establishment: l.establishment, label: l.label, brands: new Set<string>(), gross: 0, cost: 0, net: 0, count: 0 };
    l.brands.split(" + ").forEach((b) => e.brands.add(b));
    e.gross = r2(e.gross + l.gross); e.cost = r2(e.cost + l.fee + l.taxes); e.net = r2(e.net + l.net); e.count++;
    est.set(l.establishment, e);
  }
  const porEstablecimiento = [...est.values()].map((e) => ({ ...e, brands: [...e.brands].join(" · "), costPct: e.gross ? r2((e.cost / e.gross) * 100) : 0 }))
    .sort((a, b) => b.gross - a.gross);

  // Ingresos del banco por categoría y mes
  const ingresos = new Map<string, Record<Category, number>>();
  for (const m of movements) {
    if (m.amount <= 0 && !cuponesEstablishment(m.concept)) continue;
    const mk = m.date.slice(0, 7);
    const row = ingresos.get(mk) ?? { tarjetas: 0, transferencias: 0, exterior: 0, mercadopago: 0, otros: 0 };
    const cat = categorize(m);
    row[cat] = r2(row[cat] + m.amount);
    ingresos.set(mk, row);
  }

  // Transferencias del exterior: lo que entró y lo que costó recibirlo (comisión, IVA, percepciones)
  const ops = new Map<string, { op: string; date: string; amount: number; cost: number; detail: string | null }>();
  for (const m of movements) {
    if (!m.concept.toUpperCase().startsWith("GP-")) continue;
    const op = exteriorOp(m.concept);
    if (!op) continue;
    const o = ops.get(op) ?? { op, date: m.date, amount: 0, cost: 0, detail: null };
    if (m.concept.toUpperCase().startsWith("GP-ORDEN")) { o.amount = r2(o.amount + m.amount); o.detail = m.detail; o.date = m.date; }
    else o.cost = r2(o.cost - m.amount);
    ops.set(op, o);
  }
  const exterior = [...ops.values()].filter((o) => o.amount > 0)
    .map((o) => ({ ...o, net: r2(o.amount - o.cost), costPct: r2((o.cost / o.amount) * 100) }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  return {
    coverage: {
      paywayFrom: settlements.reduce<string | null>((a, s) => (!a || s.date < a ? s.date : a), null),
      paywayTo: settlements.reduce<string | null>((a, s) => (!a || s.date > a ? s.date : a), null),
      bankFrom, bankTo, accounts: [...new Set(movements.map((m) => m.account))],
    },
    months: [...months.values()].sort((a, b) => (a.month < b.month ? 1 : -1)),
    liquidaciones, sinLiquidacion, porEstablecimiento,
    ingresos: [...ingresos.entries()].map(([month, v]) => ({ month, ...v })).sort((a, b) => (a.month < b.month ? 1 : -1)),
    exterior,
  };
}

export type CobrosSummary = ReturnType<typeof buildCobros>;
