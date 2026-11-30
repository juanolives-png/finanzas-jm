// Cobrar: acciones sobre un cobro.
// cobrado (a mano) · anular · pendiente (deshacer) · pantalla (mostrar su QR en recepción) · quitar (sacarlo de la pantalla)
import { db } from "@/lib/db";
import { errorResponse, getCompany, HttpError, requireSession } from "@/lib/auth";
import { cancelQrOrder, createQrOrder, getMp, MpError } from "@/lib/mp";

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const s = await requireSession();
    const { company: cid, action } = (await req.json()) as { company?: string; action?: string };
    if (!cid) throw new HttpError(400, "Falta la empresa");
    const company = await getCompany(s, cid);
    const r = await db.paymentRequest.findFirst({ where: { id: params.id, companyId: company.id } });
    if (!r) throw new HttpError(404, "Cobro no encontrado");
    const mp = await getMp(company.id);

    if (action === "pantalla") {
      if (r.status !== "pendiente" && r.status !== "informado") throw new HttpError(400, "Este cobro ya no está abierto");
      if (r.currency !== "ARS") throw new HttpError(400, "El QR de Mercado Pago es solo para cobros en pesos");
      if (!mp?.conn.posExternalId) throw new HttpError(400, "Primero conectá Mercado Pago");
      // Si el QR que tiene todavía sirve (le queda más de un minuto), se reusa; si no, se crea otro.
      let qr: Awaited<ReturnType<typeof createQrOrder>> | null = null;
      if (!(r.mpQrData && r.mpQrUntil && r.mpQrUntil.getTime() > Date.now() + 60_000)) {
        if (r.mpOrderId) await cancelQrOrder(mp.token, r.mpOrderId);
        try { qr = await createQrOrder(mp.token, mp.conn.posExternalId, { id: r.id, amount: Number(r.amount), concept: r.concept }); }
        catch (e) { throw new HttpError(502, `Mercado Pago: ${e instanceof MpError || e instanceof HttpError ? e.message : "no se pudo crear el QR"}`); }
      }
      await db.paymentRequest.updateMany({ where: { companyId: company.id, onScreen: true }, data: { onScreen: false } });
      await db.paymentRequest.update({ where: { id: r.id }, data: { onScreen: true, ...(qr ? { mpOrderId: qr.orderId, mpQrData: qr.qrData, mpQrUntil: qr.until } : {}) } });
      return Response.json({ ok: true });
    }
    if (action === "quitar") {
      await db.paymentRequest.update({ where: { id: r.id }, data: { onScreen: false } });
      return Response.json({ ok: true });
    }

    const data =
      action === "cobrado" ? { status: "cobrado", paidAt: new Date(), paidWith: "manual", onScreen: false } :
      action === "anular" ? { status: "anulado", onScreen: false } :
      action === "pendiente" ? { status: r.informedAt ? "informado" : "pendiente", paidAt: null, bankHash: null, paidWith: null } : null;
    if (!data) throw new HttpError(400, "Acción inválida");
    if ((action === "anular" || action === "cobrado") && r.mpOrderId && mp) await cancelQrOrder(mp.token, r.mpOrderId);
    await db.paymentRequest.update({ where: { id: r.id }, data });
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
