// Página pública de pago: el cliente avisa que ya transfirió. No pide sesión.
// - Token de un cobro pedido: pasa a "informado".
// - Token del QR del mostrador: crea el cobro con el monto que pone el cliente, ya "informado".
import { z } from "zod";
import { db } from "@/lib/db";
import { errorResponse, HttpError } from "@/lib/auth";
import { newToken } from "@/lib/cobrarToken";

const Body = z.object({
  name: z.string().trim().min(2, "Poné tu nombre").max(80),
  note: z.string().trim().max(200).optional(),
  amount: z.number().positive("Poné el monto que transferiste").max(1e10).optional(),
  currency: z.enum(["ARS", "USD"]).optional(),
});

export async function POST(req: Request, { params }: { params: { token: string } }) {
  try {
    if (!/^[A-Za-z0-9_-]{10,40}$/.test(params.token)) throw new HttpError(404, "Link inválido");
    const p = Body.safeParse(await req.json());
    if (!p.success) throw new HttpError(400, p.error.issues[0]?.message ?? "Datos inválidos");
    const { name, note, amount, currency } = p.data;

    const r = await db.paymentRequest.findUnique({ where: { token: params.token } });
    if (r) {
      if (r.status === "anulado") throw new HttpError(410, "Este cobro fue anulado");
      if (r.status === "pendiente") {
        await db.paymentRequest.update({ where: { id: r.id }, data: { status: "informado", informedAt: new Date(), payerName: r.payerName ?? name, payerNote: note || null } });
      }
      return Response.json({ ok: true });
    }

    const cfg = await db.cobroConfig.findUnique({ where: { publicToken: params.token } });
    if (!cfg) throw new HttpError(404, "Link inválido");
    if (!amount) throw new HttpError(400, "Poné el monto que transferiste");
    // Freno contra abuso del link público: hasta 60 avisos por hora por empresa.
    const lastHour = await db.paymentRequest.count({ where: { companyId: cfg.companyId, source: "mostrador", createdAt: { gte: new Date(Date.now() - 3600_000) } } });
    if (lastHour >= 60) throw new HttpError(429, "Demasiados avisos seguidos. Probá en unos minutos.");
    await db.paymentRequest.create({
      data: {
        companyId: cfg.companyId, token: newToken(), currency: currency ?? "ARS", amount: Math.round(amount * 100) / 100,
        concept: "Pago en el mostrador", payerName: name, payerNote: note || null, source: "mostrador",
        status: "informado", informedAt: new Date(), createdBy: "QR del mostrador",
      },
    });
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
