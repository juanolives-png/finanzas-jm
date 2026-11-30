import { Suspense } from "react";
import CobrarClient from "@/components/CobrarClient";

export default function Page() {
  return <Suspense fallback={<p className="muted">Cargando…</p>}><CobrarClient /></Suspense>;
}
