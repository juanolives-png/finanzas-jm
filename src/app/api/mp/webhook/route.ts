// Aviso de Mercado Pago (orders de QR y pagos de links). Público: no se confía en el contenido;
// solo se usa para saber QUÉ cobro mirar, y el estado se consulta a Mercado Pago con el token de la empresa.
import { db } from "@/lib/db";
import { getMp, refreshFromMp } from "@/lib/mp";

export async function POST(req: Request) {
  try {
    const url = new URL(req.url);
    const body = (await req.json().catch(() => ({}))) as { type?: string; data?: { id?: string | number; external_reference?: string } };
    const dataId = String(body.data?.id ?? url.searchParams.get("data.id") ?? url.searchParams.get("id") ?? "");
    const type = body.type ?? url.searchParams.get("type") ?? url.searchParams.get("topic") ?? "";
    if (!dataId || !/^[\w-]{1,80}$/.test(dataId)) return new Response("ok");

    let requestId: string | null = null;
    if (type === "order") {
      const r = await db.paymentRequest.findFirst({ where: { mpOrderId: dataId }, select: { id: true } });
      requestId = r?.id ?? null;
    } else if (type === "payment") {
      // El pago de un link: se busca por la empresa que figura en la URL de aviso.
      const companyId = url.searchParams.get("c");
      const mp = companyId ? await getMp(companyId) : null;
      if (mp) {
        const p = await fetch(`https://api.mercadopago.com/v1/payments/${dataId}`, { headers: { Authorization: `Bearer ${mp.token}` }, cache: "no-store" });
        if (p.ok) {
          const j = (await p.json()) as { external_reference?: string };
          const r = j.external_reference ? await db.paymentRequest.findFirst({ where: { id: j.external_reference, companyId: companyId! }, select: { id: true } }) : null;
          requestId = r?.id ?? null;
        }
      }
    }
    if (requestId) await refreshFromMp(requestId);
  } catch (e) { console.error("webhook mp", e); }
  return new Response("ok");
}

export const dynamic = "force-dynamic";
