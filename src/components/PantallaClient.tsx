"use client";
// Pantalla de recepción: muestra en grande el QR del cobro que se mandó desde Numo › Cobrar.
// Se deja abierta en el monitor de recepción; se actualiza sola cada 3 segundos.
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import QRCode from "qrcode";

type Current = { id: string; amount: number; concept: string; payerName: string | null; status: string; qrData: string | null; expired: boolean; until: string | null };

const fmt = (n: number) => "$ " + n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function PantallaClient() {
  const params = useSearchParams();
  const [companyId, setCompanyId] = useState<string | null>(params.get("company"));
  const [company, setCompany] = useState("");
  const [cur, setCur] = useState<Current | null>(null);
  const [svg, setSvg] = useState("");
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if (companyId) return;
    fetch("/api/conexiones/colppy").then((r) => r.json()).then((j) => setCompanyId(j.companies?.[0]?.id ?? ""));
  }, [companyId]);

  useEffect(() => {
    if (!companyId) return;
    let alive = true;
    const tick = async () => {
      try {
        const r = await fetch(`/api/cobrar/pantalla?company=${companyId}`, { cache: "no-store" });
        if (r.status === 401) { window.location.href = "/login"; return; }
        const j = await r.json();
        if (!alive) return;
        setCompany(j.company ?? ""); setCur(j.current ?? null); setOffline(false);
      } catch { if (alive) setOffline(true); }
    };
    tick();
    const t = setInterval(tick, 3000);
    return () => { alive = false; clearInterval(t); };
  }, [companyId]);

  useEffect(() => {
    if (!cur?.qrData) { setSvg(""); return; }
    QRCode.toString(cur.qrData, { type: "svg", margin: 1, width: 420, color: { dark: "#0F1714", light: "#FFFFFF" } }).then(setSvg);
  }, [cur?.qrData]);

  const paid = cur?.status === "cobrado";
  const bg = paid ? "#1F6B45" : "#0F1714";

  return (
    <div style={{ minHeight: "100vh", background: bg, color: "#F3F5F1", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 32, transition: "background .4s", fontFamily: "Inter, system-ui, sans-serif" }}>
      <div style={{ position: "fixed", top: 20, left: 28, fontSize: 15, color: "#A9B9B1" }}>{company}</div>
      {offline && <div style={{ position: "fixed", top: 20, right: 28, fontSize: 13, color: "#E2735C" }}>Sin conexión · reintentando</div>}

      {!cur && (
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 44, fontWeight: 800, letterSpacing: "-0.03em" }}>Bienvenido</div>
          <p style={{ fontSize: 20, color: "#A9B9B1", marginTop: 12 }}>Cuando te pasen el cobro, el QR aparece acá.</p>
        </div>
      )}

      {cur && paid && (
        <div style={{ textAlign: "center" }}>
          <svg width="120" height="120" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="12" r="10" /><path d="m7 12 3.5 3.5L17 9" /></svg>
          <div style={{ fontSize: 56, fontWeight: 800, letterSpacing: "-0.03em", marginTop: 16 }}>¡Pago recibido!</div>
          <div style={{ fontSize: 28, marginTop: 10 }}>{fmt(cur.amount)}</div>
          <p style={{ fontSize: 20, marginTop: 8, opacity: .85 }}>Gracias{cur.payerName ? `, ${cur.payerName}` : ""}.</p>
        </div>
      )}

      {cur && !paid && (
        <div style={{ display: "flex", gap: 56, alignItems: "center", flexWrap: "wrap", justifyContent: "center" }}>
          <div style={{ background: "#FFFFFF", borderRadius: 24, padding: 22, opacity: cur.expired ? .25 : 1 }}>
            <div style={{ width: 420, height: 420 }} dangerouslySetInnerHTML={{ __html: svg }} role="img" aria-label="Código QR para pagar" />
          </div>
          <div style={{ maxWidth: 460 }}>
            <div style={{ fontSize: 22, color: "#A9B9B1" }}>Total a pagar</div>
            <div style={{ fontSize: 76, fontWeight: 800, letterSpacing: "-0.04em", lineHeight: 1.05, marginTop: 6, fontVariantNumeric: "tabular-nums" }}>{fmt(cur.amount)}</div>
            <div style={{ fontSize: 22, marginTop: 10 }}>{cur.concept}</div>
            {cur.expired ? (
              <p style={{ fontSize: 20, color: "#D7A040", marginTop: 28 }}>Este QR venció. Pedí que lo vuelvan a mostrar desde Numo.</p>
            ) : (
              <>
                <p style={{ fontSize: 22, marginTop: 28, lineHeight: 1.45 }}>Escaneá con <b>Mercado Pago</b>, <b>MODO</b> o la app de tu banco y confirmá el pago.</p>
                <p style={{ fontSize: 16, color: "#A9B9B1", marginTop: 14 }}>Esperando el pago…</p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
