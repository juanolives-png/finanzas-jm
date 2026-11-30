// Cobrar: marcar un cobro como cobrado a mano (ej. en dólares), anularlo o volverlo a pendiente.
import { db } from "@/lib/db";
import { errorResponse, getCompany, HttpError, requireSession } from "@/lib/auth";

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const { company: cid, action } = (await req.json()) as { company?: string; action?: string };
    if (!cid) throw new HttpError(400, "Falta la empresa");
    const company = await getCompany(s, cid);
    const r = await db.paymentRequest.findFirst({ where: { id: params.id, companyId: company.id } });
    if (!r) throw new HttpError(404, "Cobro no encontrado");
    const data =
      action === "cobrado" ? { status: "cobrado", paidAt: new Date() } :
      action === "anular" ? { status: "anulado" } :
      action === "pendiente" ? { status: r.informedAt ? "informado" : "pendiente", paidAt: null, bankHash: null } : null;
    if (!data) throw new HttpError(400, "Acción inválida");
    await db.paymentRequest.update({ where: { id: r.id }, data });
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
