import { Suspense } from "react";
import CobrosClient from "@/components/CobrosClient";

export default function Page() {
  return <Suspense fallback={<p className="muted">Cargando…</p>}><CobrosClient /></Suspense>;
}
