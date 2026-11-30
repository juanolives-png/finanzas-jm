// Cobros: ponerle nombre a un número de establecimiento (ej. "Dorrego"). Nombre vacío = se borra.
import { db } from "@/lib/db";
import { errorResponse, getCompany, HttpError, requireSession } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const s = await requireSession();
    const { company: id, number, label } = (await req.json()) as { company?: string; number?: string; label?: string };
    if (!id || !number || !/^\d{1,20}$/.test(number)) throw new HttpError(400, "Establecimiento inválido");
    const company = await getCompany(s, id);
    const name = (label ?? "").trim().slice(0, 60);
    const key = { companyId_provider_number: { companyId: company.id, provider: "payway", number } };
    if (!name) await db.establishment.deleteMany({ where: { companyId: company.id, provider: "payway", number } });
    else await db.establishment.upsert({ where: key, create: { companyId: company.id, provider: "payway", number, label: name }, update: { label: name } });
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
