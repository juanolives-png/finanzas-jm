// Mercado Pago: QR con el monto cargado (API de Orders, modo dinámico) y links de pago (Checkout Pro).
// Cada empresa conecta SU cuenta con su Access Token (se guarda encriptado en MpConnection).
// El estado de cada cobro se consulta a Mercado Pago (no se confía en lo que llega por el webhook).
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { decrypt } from "@/lib/crypto";
import { HttpError } from "@/lib/auth";

const API = "https://api.mercadopago.com";
export const QR_MINUTES = 20;

export class MpError extends Error {
  constructor(public status: number, message: string, public body?: unknown) { super(message); }
}

export async function mpFetch<T = Record<string, unknown>>(token: string, path: string, init?: { method?: string; body?: unknown; idempotent?: boolean }): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  if (init?.idempotent) headers["X-Idempotency-Key"] = randomUUID();
  const r = await fetch(`${API}${path}`, { method: init?.method ?? "GET", headers, body: init?.body === undefined ? undefined : JSON.stringify(init.body), cache: "no-store" });
  const text = await r.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  if (!r.ok) {
    const j = json as { message?: string; errors?: { message?: string; details?: string[] }[] } | null;
    const msg = j?.errors?.[0]?.details?.[0] ?? j?.errors?.[0]?.message ?? j?.message ?? `Mercado Pago respondió ${r.status}`;
    throw new MpError(r.status, msg, json);
  }
  return json as T;
}

export async function getMp(companyId: string) {
  const conn = await db.mpConnection.findUnique({ where: { companyId } });
  if (!conn) return null;
  return { conn, token: decrypt(conn.accessTokenEnc) };
}

/** Identificador de la caja de Numo en Mercado Pago (alfanumérico, ≤ 40). */
export const posExternalIdFor = (companyId: string) => `NUMO${companyId.replace(/[^A-Za-z0-9]/g, "").slice(-20).toUpperCase()}`;

const money = (n: number) => n.toFixed(2);

/** QR con el monto: crea la order y devuelve el contenido del QR para dibujarlo en pantalla. */
export async function createQrOrder(token: string, posExternalId: string, req: { id: string; amount: number; concept: string }) {
  const amount = money(req.amount);
  const order = await mpFetch<{ id: string; status: string; type_response?: { qr_data?: string } }>(token, "/v1/orders", {
    method: "POST", idempotent: true,
    body: {
      type: "qr",
      external_reference: req.id,
      description: req.concept.slice(0, 150),
      total_amount: amount,
      expiration_time: `PT${QR_MINUTES}M`,
      config: { qr: { external_pos_id: posExternalId, mode: "dynamic" } },
      transactions: { payments: [{ amount }] },
    },
  });
  const qr = order.type_response?.qr_data;
  if (!qr) throw new HttpError(502, "Mercado Pago no devolvió el QR");
  return { orderId: order.id, qrData: qr, until: new Date(Date.now() + QR_MINUTES * 60_000) };
}

/** Link de pago (Checkout Pro): tarjeta, saldo de Mercado Pago, etc. */
export async function createPreference(token: string, req: { id: string; amount: number; concept: string; payerName?: string | null }, baseUrl: string, companyId: string) {
  const back = `${baseUrl}/pagar/gracias`;
  const pref = await mpFetch<{ id: string; init_point: string }>(token, "/checkout/preferences", {
    method: "POST",
    body: {
      items: [{ title: req.concept.slice(0, 250), quantity: 1, unit_price: Math.round(req.amount * 100) / 100, currency_id: "ARS" }],
      external_reference: req.id,
      back_urls: { success: back, pending: back, failure: back },
      notification_url: baseUrl.startsWith("https://") ? `${baseUrl}/api/mp/webhook?c=${companyId}` : undefined,
    },
  });
  return { prefId: pref.id, link: pref.init_point };
}

export async function cancelQrOrder(token: string, orderId: string) {
  try { await mpFetch(token, `/v1/orders/${orderId}/cancel`, { method: "POST", idempotent: true }); } catch { /* ya pagada, vencida o cancelada */ }
}

type Order = { status: string; status_detail?: string; transactions?: { payments?: { id: string; status: string }[] } };
type Payments = { results: { id: number; status: string; date_approved?: string | null }[] };

/** Consulta a Mercado Pago si el cobro se pagó (por el QR o por el link) y actualiza el pedido. */
export async function refreshFromMp(requestId: string, mp?: { token: string } | null) {
  const r = await db.paymentRequest.findUnique({ where: { id: requestId } });
  if (!r || (r.status !== "pendiente" && r.status !== "informado") || (!r.mpOrderId && !r.mpPrefId)) return r;
  const m = mp ?? (await getMp(r.companyId));
  if (!m) return r;
  let paid: { with: "mp_qr" | "mp_link"; paymentId: string } | null = null;
  if (r.mpOrderId) {
    try {
      const o = await mpFetch<Order>(m.token, `/v1/orders/${r.mpOrderId}`);
      if (o.status === "processed") paid = { with: "mp_qr", paymentId: o.transactions?.payments?.[0]?.id ?? r.mpOrderId };
    } catch { /* se reintenta en la próxima consulta */ }
  }
  if (!paid && r.mpPrefId) {
    try {
      const p = await mpFetch<Payments>(m.token, `/v1/payments/search?external_reference=${encodeURIComponent(r.id)}&sort=date_created&criteria=desc`);
      const ok = p.results?.find((x) => x.status === "approved");
      if (ok) paid = { with: "mp_link", paymentId: String(ok.id) };
    } catch { /* idem */ }
  }
  if (!paid) {
    return db.paymentRequest.update({ where: { id: r.id }, data: { mpCheckedAt: new Date() } });
  }
  if (paid.with === "mp_link" && r.mpOrderId) await cancelQrOrder(m.token, r.mpOrderId);
  return db.paymentRequest.update({
    where: { id: r.id },
    data: { status: "cobrado", paidAt: new Date(), paidWith: paid.with, mpPaymentId: paid.paymentId, mpCheckedAt: new Date() },
  });
}

/** La URL pública de Numo (para los links y el webhook). */
export function baseUrlFrom(req: Request) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = req.headers;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
