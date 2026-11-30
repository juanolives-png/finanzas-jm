// Conectar la cuenta de Mercado Pago de la empresa con su Access Token (se guarda encriptado).
// GET: estado de la conexión y sucursales de la cuenta · POST: conectar · DELETE: desconectar.
import { db } from "@/lib/db";
import { encrypt } from "@/lib/crypto";
import { errorResponse, getCompany, HttpError, requireSession } from "@/lib/auth";
import { getMp, MpError, mpFetch } from "@/lib/mp";

type Store = { id: string | number; name: string; location?: { address_line?: string } };

async function listStores(token: string, userId: string) {
  try {
    const r = await mpFetch<{ results?: Store[] }>(token, `/users/${userId}/stores/search?limit=50`);
    return (r.results ?? []).map((s) => ({ id: String(s.id), name: s.name, address: s.location?.address_line ?? "" }));
  } catch { return []; }
}

export async function GET(req: Request) {
  try {
    const s = await requireSession();
    const id = new URL(req.url).searchParams.get("company");
    if (!id) throw new HttpError(400, "Falta la empresa");
    const company = await getCompany(s, id);
    const mp = await getMp(company.id);
    if (!mp) return Response.json({ connected: false });
    const { conn } = mp;
    return Response.json({
      connected: true, nickname: conn.nickname, storeName: conn.storeName, ready: !!conn.posExternalId,
      stores: conn.posExternalId ? [] : await listStores(mp.token, conn.mpUserId),
    });
  } catch (e) { return errorResponse(e); }
}

export async function POST(req: Request) {
  try {
    const s = await requireSession();
    const { company: id, token } = (await req.json()) as { company?: string; token?: string };
    if (!id) throw new HttpError(400, "Falta la empresa");
    const company = await getCompany(s, id);
    const t = (token ?? "").trim();
    if (!/^(APP_USR|TEST)-[\w-]{20,}$/.test(t)) throw new HttpError(400, "Ese no parece un Access Token de Mercado Pago (empieza con APP_USR-)");
    let me: { id: number; nickname?: string };
    try { me = await mpFetch(t, "/users/me"); }
    catch (e) { throw new HttpError(400, e instanceof MpError && e.status === 401 ? "Mercado Pago rechazó el Access Token. Revisá que sea el de producción." : "No se pudo validar el Access Token con Mercado Pago"); }
    const data = { accessTokenEnc: encrypt(t), mpUserId: String(me.id), nickname: me.nickname ?? null, storeId: null, storeName: null, posExternalId: null, createdBy: s.name };
    await db.mpConnection.upsert({ where: { companyId: company.id }, create: { companyId: company.id, ...data }, update: data });
    return Response.json({ connected: true, nickname: me.nickname ?? null, ready: false, stores: await listStores(t, String(me.id)) });
  } catch (e) { return errorResponse(e); }
}

export async function DELETE(req: Request) {
  try {
    const s = await requireSession();
    const id = new URL(req.url).searchParams.get("company");
    if (!id) throw new HttpError(400, "Falta la empresa");
    const company = await getCompany(s, id);
    await db.mpConnection.deleteMany({ where: { companyId: company.id } });
    return Response.json({ ok: true });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
