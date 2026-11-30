// Cobrar: guardar los datos de la cuenta en pesos (local) o de la cuenta en dólares (exterior).
import { db } from "@/lib/db";
import { errorResponse, getCompany, HttpError, requireSession } from "@/lib/auth";
import { IntlAccount, LocalAccount } from "@/lib/cobrar";
import { newToken } from "@/lib/cobrarToken";

export async function POST(req: Request) {
  try {
    const s = await requireSession();
    const body = (await req.json()) as { company?: string; kind?: "local" | "intl"; data?: unknown };
    if (!body.company || (body.kind !== "local" && body.kind !== "intl")) throw new HttpError(400, "Datos inválidos");
    const company = await getCompany(s, body.company);
    let data: { local: object } | { intl: object };
    if (body.kind === "local") {
      const p = LocalAccount.safeParse(body.data);
      if (!p.success) throw new HttpError(400, p.error.issues[0]?.message ?? "Datos inválidos");
      data = { local: { ...p.data, cbu: p.data.cbu.replace(/\D/g, "") } };
    } else {
      const p = IntlAccount.safeParse(body.data);
      if (!p.success) throw new HttpError(400, p.error.issues[0]?.message ?? "Datos inválidos");
      data = { intl: { ...p.data, cbu: p.data.cbu.replace(/\D/g, ""), swift: p.data.swift.toUpperCase(), correspondentSwift: p.data.correspondentSwift.toUpperCase() } };
    }
    await db.cobroConfig.upsert({ where: { companyId: company.id }, create: { companyId: company.id, publicToken: newToken(), ...data }, update: data });
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
