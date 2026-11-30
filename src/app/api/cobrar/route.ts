// Cobrar: datos de cobro de la empresa + cobros pedidos (GET) y pedir un cobro nuevo (POST).
import { z } from "zod";
import { db } from "@/lib/db";
import { errorResponse, getCompany, HttpError, requireSession } from "@/lib/auth";
import { newToken } from "@/lib/cobrarToken";
import { matchPayments } from "@/lib/cobrarMatch";

export async function GET(req: Request) {
  try {
    const s = await requireSession();
    const id = new URL(req.url).searchParams.get("company");
    if (!id) throw new HttpError(400, "Falta la empresa");
    const company = await getCompany(s, id);
    const config = await db.cobroConfig.upsert({ where: { companyId: company.id }, create: { companyId: company.id, publicToken: newToken() }, update: {} });
    await matchPayments(company.id);
    const requests = await db.paymentRequest.findMany({ where: { companyId: company.id }, orderBy: { createdAt: "desc" }, take: 200 });
    return Response.json({
      company: { id: company.id, name: company.name },
      config: { local: config.local, intl: config.intl, publicToken: config.publicToken },
      requests: requests.map((r) => ({
        id: r.id, token: r.token, currency: r.currency, amount: Number(r.amount), concept: r.concept, payerName: r.payerName, payerNote: r.payerNote,
        source: r.source, status: r.status, informedAt: r.informedAt, paidAt: r.paidAt, createdAt: r.createdAt, createdBy: r.createdBy,
      })),
    });
  } catch (e) { return errorResponse(e); }
}

const NewRequest = z.object({
  company: z.string(),
  currency: z.enum(["ARS", "USD"]),
  amount: z.number().positive("El monto tiene que ser mayor a cero").max(1e10),
  concept: z.string().trim().min(2, "Poné un concepto").max(140),
  payerName: z.string().trim().max(120).optional(),
});

export async function POST(req: Request) {
  try {
    const s = await requireSession();
    const p = NewRequest.safeParse(await req.json());
    if (!p.success) throw new HttpError(400, p.error.issues[0]?.message ?? "Datos inválidos");
    const company = await getCompany(s, p.data.company);
    const r = await db.paymentRequest.create({
      data: {
        companyId: company.id, token: newToken(), currency: p.data.currency, amount: Math.round(p.data.amount * 100) / 100,
        concept: p.data.concept, payerName: p.data.payerName || null, createdBy: s.name,
      },
    });
    return Response.json({ id: r.id, token: r.token });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
