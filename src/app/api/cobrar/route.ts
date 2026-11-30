// Cobrar: datos de cobro de la empresa + cobros pedidos (GET) y pedir un cobro nuevo (POST).
// Con Mercado Pago conectado, cada cobro en pesos lleva un link de pago y, si va a la pantalla de recepción, un QR con el monto.
import { z } from "zod";
import { db } from "@/lib/db";
import { errorResponse, getCompany, HttpError, requireSession } from "@/lib/auth";
import { newToken } from "@/lib/cobrarToken";
import { matchPayments } from "@/lib/cobrarMatch";
import { baseUrlFrom, createPreference, createQrOrder, getMp, MpError, refreshFromMp } from "@/lib/mp";

export async function GET(req: Request) {
  try {
    const s = await requireSession();
    const id = new URL(req.url).searchParams.get("company");
    if (!id) throw new HttpError(400, "Falta la empresa");
    const company = await getCompany(s, id);
    const config = await db.cobroConfig.upsert({ where: { companyId: company.id }, create: { companyId: company.id, publicToken: newToken() }, update: {} });
    await matchPayments(company.id);

    const mp = await getMp(company.id);
    if (mp) {
      // Revisa en Mercado Pago los cobros abiertos de los últimos 7 días (como mucho uno cada 20 segundos).
      const open = await db.paymentRequest.findMany({
        where: {
          companyId: company.id, status: { in: ["pendiente", "informado"] }, createdAt: { gte: new Date(Date.now() - 7 * 86400_000) },
          OR: [{ mpOrderId: { not: null } }, { mpPrefId: { not: null } }],
          AND: [{ OR: [{ mpCheckedAt: null }, { mpCheckedAt: { lt: new Date(Date.now() - 20_000) } }] }],
        },
        select: { id: true }, take: 15, orderBy: { createdAt: "desc" },
      });
      for (const r of open) await refreshFromMp(r.id, mp);
    }

    const requests = await db.paymentRequest.findMany({ where: { companyId: company.id }, orderBy: { createdAt: "desc" }, take: 200 });
    return Response.json({
      company: { id: company.id, name: company.name },
      config: { local: config.local, intl: config.intl, publicToken: config.publicToken },
      mp: mp ? { connected: true, ready: !!mp.conn.posExternalId, nickname: mp.conn.nickname, storeName: mp.conn.storeName } : { connected: false, ready: false },
      requests: requests.map((r) => ({
        id: r.id, token: r.token, currency: r.currency, amount: Number(r.amount), concept: r.concept, payerName: r.payerName, payerNote: r.payerNote,
        source: r.source, status: r.status, informedAt: r.informedAt, paidAt: r.paidAt, paidWith: r.paidWith, createdAt: r.createdAt, createdBy: r.createdBy,
        onScreen: r.onScreen, mpLink: r.mpLink, hasQr: !!r.mpQrData && !!r.mpQrUntil && r.mpQrUntil > new Date(),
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
  onScreen: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const s = await requireSession();
    const p = NewRequest.safeParse(await req.json());
    if (!p.success) throw new HttpError(400, p.error.issues[0]?.message ?? "Datos inválidos");
    const company = await getCompany(s, p.data.company);
    const amount = Math.round(p.data.amount * 100) / 100;
    let r = await db.paymentRequest.create({
      data: {
        companyId: company.id, token: newToken(), currency: p.data.currency, amount,
        concept: p.data.concept, payerName: p.data.payerName || null, createdBy: s.name,
      },
    });

    let warning: string | null = null;
    const mp = p.data.currency === "ARS" ? await getMp(company.id) : null;
    if (mp?.conn.posExternalId) {
      try {
        const pref = await createPreference(mp.token, { id: r.id, amount, concept: r.concept, payerName: r.payerName }, baseUrlFrom(req), company.id);
        const qr = p.data.onScreen ? await createQrOrder(mp.token, mp.conn.posExternalId, { id: r.id, amount, concept: r.concept }) : null;
        if (qr) await db.paymentRequest.updateMany({ where: { companyId: company.id, onScreen: true }, data: { onScreen: false } });
        r = await db.paymentRequest.update({
          where: { id: r.id },
          data: { mpPrefId: pref.prefId, mpLink: pref.link, ...(qr ? { mpOrderId: qr.orderId, mpQrData: qr.qrData, mpQrUntil: qr.until, onScreen: true } : {}) },
        });
      } catch (e) {
        warning = `El cobro se creó, pero Mercado Pago dio un error: ${e instanceof MpError || e instanceof HttpError ? e.message : "sin detalle"}. Se puede pagar por transferencia.`;
      }
    }
    return Response.json({ id: r.id, token: r.token, warning });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
