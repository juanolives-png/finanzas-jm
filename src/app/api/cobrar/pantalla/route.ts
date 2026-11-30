// Pantalla de recepción: el cobro que está en pantalla (con su QR) y si ya se pagó.
// La pantalla consulta cada 3 segundos; a Mercado Pago se le pregunta como mucho cada 3 segundos.
import { db } from "@/lib/db";
import { errorResponse, getCompany, HttpError, requireSession } from "@/lib/auth";
import { getMp, refreshFromMp } from "@/lib/mp";

export async function GET(req: Request) {
  try {
    const s = await requireSession();
    const id = new URL(req.url).searchParams.get("company");
    if (!id) throw new HttpError(400, "Falta la empresa");
    const company = await getCompany(s, id);
    let r = await db.paymentRequest.findFirst({ where: { companyId: company.id, onScreen: true }, orderBy: { createdAt: "desc" } });
    if (r && (r.status === "pendiente" || r.status === "informado") && (!r.mpCheckedAt || Date.now() - r.mpCheckedAt.getTime() > 3000)) {
      r = (await refreshFromMp(r.id, await getMp(company.id))) ?? r;
    }
    // Un cobro pagado se sigue mostrando 20 segundos ("¡Pago recibido!") y después la pantalla vuelve a esperar.
    if (r && r.status === "cobrado" && r.paidAt && Date.now() - r.paidAt.getTime() > 20_000) {
      await db.paymentRequest.update({ where: { id: r.id }, data: { onScreen: false } });
      r = null;
    }
    if (r && (r.status === "anulado" || !r.mpQrData)) r = null;
    return Response.json({
      company: company.name,
      current: r ? {
        id: r.id, amount: Number(r.amount), concept: r.concept, payerName: r.payerName, status: r.status,
        qrData: r.status === "cobrado" ? null : r.mpQrData,
        expired: !!r.mpQrUntil && r.mpQrUntil.getTime() < Date.now(), until: r.mpQrUntil,
      } : null,
    });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
