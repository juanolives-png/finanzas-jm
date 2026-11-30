// Busca en el extracto del banco los pagos de los cobros pedidos en pesos: un crédito por el mismo importe,
// desde el día en que se pidió el cobro. Cada renglón del banco se usa para un solo cobro.
import { db } from "@/lib/db";

export async function matchPayments(companyId: string) {
  const open = await db.paymentRequest.findMany({
    where: { companyId, currency: "ARS", status: { in: ["pendiente", "informado"] } },
    orderBy: { createdAt: "asc" },
  });
  if (!open.length) return 0;
  const used = new Set((await db.paymentRequest.findMany({ where: { companyId, bankHash: { not: null } }, select: { bankHash: true } })).map((r) => r.bankHash!));
  const from = new Date(Math.min(...open.map((r) => r.createdAt.getTime())));
  from.setUTCHours(0, 0, 0, 0);
  const credits = await db.bankMovement.findMany({
    where: { companyId, amount: { gt: 0 }, date: { gte: from } },
    select: { hash: true, date: true, amount: true },
    orderBy: { date: "asc" },
  });
  let n = 0;
  for (const r of open) {
    const day = new Date(r.createdAt); day.setUTCHours(0, 0, 0, 0);
    const hit = credits.find((c) => !used.has(c.hash) && c.date >= day && Math.abs(Number(c.amount) - Number(r.amount)) < 0.01);
    if (!hit) continue;
    used.add(hit.hash);
    await db.paymentRequest.update({ where: { id: r.id }, data: { status: "cobrado", paidAt: hit.date, bankHash: hit.hash } });
    n++;
  }
  return n;
}
