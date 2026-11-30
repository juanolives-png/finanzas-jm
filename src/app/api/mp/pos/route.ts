// Crea la caja "Numo" en Mercado Pago, en una sucursal que ya existe en la cuenta o en una nueva.
// Las órdenes de QR con monto se crean sobre esta caja.
import { z } from "zod";
import { db } from "@/lib/db";
import { errorResponse, getCompany, HttpError, requireSession } from "@/lib/auth";
import { getMp, MpError, mpFetch, posExternalIdFor } from "@/lib/mp";

const NewStore = z.object({
  name: z.string().trim().min(2).max(60),
  street_name: z.string().trim().min(2).max(80),
  street_number: z.string().trim().min(1).max(10),
  city_name: z.string().trim().min(2).max(60),
  state_name: z.string().trim().min(2).max(60),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export async function POST(req: Request) {
  try {
    const s = await requireSession();
    const body = (await req.json()) as { company?: string; storeId?: string; store?: unknown };
    if (!body.company) throw new HttpError(400, "Falta la empresa");
    const company = await getCompany(s, body.company);
    const mp = await getMp(company.id);
    if (!mp) throw new HttpError(400, "Primero conectá Mercado Pago");

    let storeId = body.storeId ? String(body.storeId) : "";
    let storeName = "";
    if (!storeId) {
      const p = NewStore.safeParse(body.store);
      if (!p.success) throw new HttpError(400, "Completá la dirección de la sucursal con sus coordenadas");
      const st = p.data;
      const created = await mpFetch<{ id: string | number; name: string }>(mp.token, `/users/${mp.conn.mpUserId}/stores`, {
        method: "POST",
        body: { name: st.name, external_id: `NUMOST${company.id.replace(/[^A-Za-z0-9]/g, "").slice(-20).toUpperCase()}`,
          location: { street_name: st.street_name, street_number: st.street_number, city_name: st.city_name, state_name: st.state_name, latitude: st.latitude, longitude: st.longitude } },
      });
      storeId = String(created.id); storeName = created.name;
    }

    const externalId = posExternalIdFor(company.id);
    try {
      const pos = await mpFetch<{ store_id?: string | number }>(mp.token, "/v2/pos", {
        method: "POST", idempotent: true,
        body: { name: "Numo", store_id: storeId, external_id: externalId, config: { qr: { operating_mode: "pdv" } } },
      });
      storeId = String(pos.store_id ?? storeId);
    } catch (e) {
      // Si la caja ya existía (se conectó antes), la reutilizamos.
      const found = await mpFetch<{ results?: { external_id?: string; store_id?: string | number }[] }>(mp.token, `/pos?external_id=${externalId}`).catch(() => null);
      const hit = found?.results?.find((x) => x.external_id === externalId);
      if (!hit) throw new HttpError(400, e instanceof MpError ? `Mercado Pago: ${e.message}` : "No se pudo crear la caja en Mercado Pago");
      storeId = String(hit.store_id ?? storeId);
    }
    if (!storeName) {
      const st = await mpFetch<{ name?: string }>(mp.token, `/stores/${storeId}`).catch(() => null);
      storeName = st?.name ?? "Sucursal";
    }
    await db.mpConnection.update({ where: { companyId: company.id }, data: { storeId, storeName, posExternalId: externalId } });
    return Response.json({ ok: true, storeName });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
