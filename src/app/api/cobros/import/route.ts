// Cobros: subir archivos (liquidación de Payway, extracto del banco). Se pueden subir varios a la vez
// y el mismo archivo dos veces: lo repetido no se vuelve a cargar.
import { db } from "@/lib/db";
import { errorResponse, getCompany, HttpError, requireSession } from "@/lib/auth";
import { parseCobroFile } from "@/lib/cobrosParse";

const MAX = 10 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    const s = await requireSession();
    const id = new URL(req.url).searchParams.get("company");
    if (!id) throw new HttpError(400, "Falta la empresa");
    const company = await getCompany(s, id);
    const form = await req.formData();
    const files = form.getAll("files").filter((f): f is File => typeof f !== "string");
    if (!files.length) throw new HttpError(400, "No llegó ningún archivo");

    const results = [];
    for (const f of files) {
      if (f.size > MAX) { results.push({ file: f.name, ok: false, error: "El archivo pesa más de 10 MB" }); continue; }
      try {
        const parsed = parseCobroFile(f.name, Buffer.from(await f.arrayBuffer()));
        const dates = parsed.rows.map((r) => r.date.getTime());
        const fromDate = new Date(Math.min(...dates)), toDate = new Date(Math.max(...dates));
        let added = 0;
        if (parsed.kind === "payway") {
          for (const r of parsed.rows) {
            const key = { companyId_provider_date_brand_establishment: { companyId: company.id, provider: "payway", date: r.date, brand: r.brand, establishment: r.establishment } };
            const data = { gross: r.gross, fee: r.fee, taxes: r.taxes, net: r.net };
            const prev = await db.settlement.findUnique({ where: key, select: { id: true } });
            await db.settlement.upsert({ where: key, create: { companyId: company.id, provider: "payway", date: r.date, brand: r.brand, establishment: r.establishment, ...data }, update: data });
            if (!prev) added++;
          }
        } else {
          const res = await db.bankMovement.createMany({
            data: parsed.rows.map((r) => ({
              companyId: company.id, bank: parsed.bank, account: r.account, date: r.date, valueDate: r.valueDate, concept: r.concept,
              code: r.code, docNumber: r.docNumber, office: r.office, amount: r.amount, detail: r.detail, hash: r.hash,
            })),
            skipDuplicates: true,
          });
          added = res.count;
        }
        await db.cobroImport.create({
          data: {
            companyId: company.id, kind: parsed.kind, fileName: f.name.slice(0, 200), account: parsed.kind === "banco" ? parsed.account : null,
            fromDate, toDate, rows: parsed.rows.length, added, createdBy: s.name,
          },
        });
        results.push({ file: f.name, ok: true, kind: parsed.kind, rows: parsed.rows.length, added, from: fromDate.toISOString().slice(0, 10), to: toDate.toISOString().slice(0, 10) });
      } catch (e) {
        results.push({ file: f.name, ok: false, error: e instanceof Error ? e.message : "No se pudo leer el archivo" });
      }
    }
    return Response.json({ results });
  } catch (e) { return errorResponse(e); }
}

export const dynamic = "force-dynamic";
