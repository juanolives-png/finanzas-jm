// Página pública de pago (la que abre el QR o el link). Muestra los datos para transferir:
// cuenta en pesos para pagar desde Argentina y cuenta en dólares para pagar desde el exterior.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import PagarClient, { type PagarProps } from "@/components/PagarClient";
import type { Intl, Local } from "@/lib/cobrar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pagar", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: { token: string } }) {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(params.token)) notFound();
  const req = await db.paymentRequest.findUnique({ where: { token: params.token } });
  const cfg = req
    ? await db.cobroConfig.findUnique({ where: { companyId: req.companyId } })
    : await db.cobroConfig.findUnique({ where: { publicToken: params.token } });
  if (!cfg) notFound();
  const company = await db.company.findUnique({ where: { id: cfg.companyId }, select: { name: true } });
  const props: PagarProps = {
    token: params.token,
    company: company?.name ?? "",
    local: (cfg.local as Local | null) ?? null,
    intl: (cfg.intl as Intl | null) ?? null,
    request: req ? { currency: req.currency as "ARS" | "USD", amount: Number(req.amount), concept: req.concept, payerName: req.payerName, status: req.status, mpLink: req.mpLink } : null,
  };
  return <PagarClient {...props} />;
}
