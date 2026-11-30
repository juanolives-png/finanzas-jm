// Cobros: resumen de liquidaciones, conciliación con el banco, ingresos por medio y transferencias del exterior.
import { db } from "@/lib/db";
import { errorResponse, getCompany, HttpError, requireSession } from "@/lib/auth";
import { buildCobros } from "@/lib/cobros";

const iso = (d: Date) => d.toISOString().slice(0, 10);

export async function GET(req: Request) {
  try {
    const s = await requireSession();
    const id = new URL(req.url).searchParams.get("company");
    if (!id) throw new HttpError(400, "Falta la empresa");
    const company = await getCompany(s, id);
    const [settlements, movements, labels, imports] = await Promise.all([
      db.settlement.findMany({ where: { companyId: company.id } }),
      db.bankMovement.findMany({ where: { companyId: company.id }, select: { account: true, date: true, concept: true, amount: true, detail: true } }),
      db.establishment.findMany({ where: { companyId: company.id } }),
      db.cobroImport.findMany({ where: { companyId: company.id }, orderBy: { createdAt: "desc" }, take: 8 }),
    ]);
    const summary = buildCobros(
      settlements.map((x) => ({ provider: x.provider, date: iso(x.date), brand: x.brand, establishment: x.establishment, gross: Number(x.gross), fee: Number(x.fee), taxes: Number(x.taxes), net: Number(x.net) })),
      movements.map((m) => ({ account: m.account, date: iso(m.date), concept: m.concept, amount: Number(m.amount), detail: m.detail })),
      Object.fromEntries(labels.map((l) => [l.number, l.label])),
    );
    return Response.json({
      company: { id: company.id, name: company.name },
      imports: imports.map((i) => ({ kind: i.kind, fileName: i.fileName, rows: i.rows, added: i.added, from: i.fromDate ? iso(i.fromDate) : null, to: i.toDate ? iso(i.toDate) : null, by: i.createdBy, at: i.createdAt })),
      ...summary,
    });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
