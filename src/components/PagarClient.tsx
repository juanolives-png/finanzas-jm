"use client";
// Lo que ve quien paga: el monto, los datos para transferir (con botón de copiar) y "Ya transferí".
import { useState } from "react";
import type { Intl, Local } from "@/lib/cobrar";

export type PagarProps = {
  token: string;
  company: string;
  local: Local | null;
  intl: Intl | null;
  request: { currency: "ARS" | "USD"; amount: number; concept: string; payerName: string | null; status: string; mpLink: string | null } | null;
};

const fmt = (n: number, cur: "ARS" | "USD") => (cur === "USD" ? "USD " : "$ ") + n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Field({ label, value, sub }: { label: string; value?: string; sub?: string }) {
  const [ok, setOk] = useState(false);
  if (!value) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="muted small">{label}{sub ? <span style={{ opacity: .8 }}> · {sub}</span> : null}</div>
        <div style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums", wordBreak: "break-all" }}>{value}</div>
      </div>
      <button className="btn ghost sm" style={{ minHeight: 36 }} onClick={() => { navigator.clipboard?.writeText(value).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }); }} aria-label={`Copiar ${label}`}>
        {ok ? "Copiado" : "Copiar"}
      </button>
    </div>
  );
}

export default function PagarClient({ token, company, local, intl, request }: PagarProps) {
  const [tab, setTab] = useState<"local" | "intl">(request?.currency === "USD" || !local ? "intl" : "local");
  const [name, setName] = useState(request?.payerName ?? "");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(request?.status === "informado");
  const [err, setErr] = useState<string | null>(null);
  const cur: "ARS" | "USD" = request?.currency ?? (tab === "intl" ? "USD" : "ARS");

  async function inform() {
    setBusy(true); setErr(null);
    const n = Number(amount.replace(/\./g, "").replace(",", "."));
    const r = await fetch(`/api/pagar/${token}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, note: note || undefined, ...(request ? {} : { amount: Number.isFinite(n) && n > 0 ? n : undefined, currency: cur }) }),
    });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.error ?? "No se pudo enviar"); return; }
    setDone(true);
  }

  const closed = request?.status === "cobrado" || request?.status === "anulado";

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)", padding: "28px 16px 48px" }}>
      <div style={{ maxWidth: 520, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="card" style={{ textAlign: "center", padding: 24 }}>
          <div className="muted small">Pagarle a</div>
          <h1 style={{ fontSize: 22, marginTop: 4 }}>{company}</h1>
          {request ? (
            <>
              <div style={{ fontSize: 36, fontWeight: 800, letterSpacing: "-0.03em", marginTop: 14, fontVariantNumeric: "tabular-nums" }}>{fmt(request.amount, request.currency)}</div>
              <div className="muted" style={{ marginTop: 4 }}>{request.concept}</div>
            </>
          ) : <p className="muted" style={{ marginTop: 10 }}>Transferí el monto que te indicaron y avisanos abajo.</p>}
        </div>

        {request?.status === "cobrado" && <div className="ok" style={{ marginTop: 0 }}>Este pago ya fue recibido. ¡Gracias!</div>}
        {request?.status === "anulado" && <div className="error" style={{ marginTop: 0 }}>Este cobro fue anulado. Consultá con {company}.</div>}

        {!closed && (
          <>
            {request?.mpLink && request.currency === "ARS" && (
              <div className="card" style={{ textAlign: "center" }}>
                <a className="btn full" style={{ marginTop: 0, fontSize: 16, padding: "14px 16px" }} href={request.mpLink}>Pagar con Mercado Pago</a>
                <p className="muted small" style={{ marginTop: 8 }}>Con tarjeta de crédito o débito, o con tu dinero en Mercado Pago. O transferí con los datos de abajo.</p>
              </div>
            )}

            {local && intl && (
              <div className="tabs" style={{ alignSelf: "center" }}>
                <button className={`tab ${tab === "local" ? "on" : ""}`} onClick={() => setTab("local")}>Desde Argentina</button>
                <button className={`tab ${tab === "intl" ? "on" : ""}`} onClick={() => setTab("intl")}>From abroad / Exterior</button>
              </div>
            )}

            {tab === "local" && local && (
              <div className="card">
                <h3>Transferí desde Mercado Pago o tu banco</h3>
                <p className="muted small" style={{ marginBottom: 6 }}>En la app: Transferir › Con CBU, CVU o alias › pegá el alias o el CBU.</p>
                <Field label="Alias" value={local.alias} />
                <Field label="CBU" value={local.cbu} />
                {request && <Field label="Monto" value={request.amount.toFixed(2).replace(".", ",")} />}
                <Field label="Titular" value={local.holder} />
                <Field label="CUIT" value={local.cuit} />
                <Field label="Banco" value={[local.bank, local.account].filter(Boolean).join(" · ")} />
              </div>
            )}

            {tab === "intl" && intl && (
              <div className="card">
                <h3>Send from Wise, Revolut or your bank</h3>
                <p className="muted small" style={{ marginBottom: 6 }}>Enviá {intl.currency || "USD"} con estos datos. In the reference, write: <b>{request?.concept ?? company}</b></p>
                <Field label="Beneficiario" sub="Beneficiary" value={intl.beneficiary} />
                <Field label="Banco" sub="Bank" value={intl.bank} />
                <Field label="SWIFT / BIC" value={intl.swift} />
                <Field label="Cuenta (CBU)" sub="Account number" value={intl.cbu || intl.account} />
                {intl.account && intl.cbu && <Field label="Número de cuenta" sub="Branch account" value={intl.account} />}
                <Field label="Moneda" sub="Currency" value={intl.currency} />
                {request && <Field label="Monto" sub="Amount" value={request.amount.toFixed(2)} />}
                {(intl.correspondentBank || intl.correspondentSwift) && (
                  <div style={{ marginTop: 14 }}>
                    <div className="muted small" style={{ fontWeight: 600 }}>Banco corresponsal (si te lo pide) · Intermediary bank</div>
                    <Field label="Banco" sub="Bank" value={[intl.correspondentBank, intl.correspondentCity].filter(Boolean).join(", ")} />
                    <Field label="SWIFT" value={intl.correspondentSwift} />
                    <Field label="ABA / Routing" value={intl.aba} />
                  </div>
                )}
                <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
                  <a className="btn ghost" href="https://wise.com/send" target="_blank" rel="noopener noreferrer">Abrir Wise</a>
                  <a className="btn ghost" href="https://app.revolut.com" target="_blank" rel="noopener noreferrer">Abrir Revolut</a>
                </div>
              </div>
            )}

            {!local && !intl && <div className="card"><p className="muted">{company} todavía no cargó sus datos para cobrar.</p></div>}

            {(local || intl) && (
              <div className="card">
                {done ? (
                  <div className="ok" style={{ marginTop: 0 }}>¡Listo! Le avisamos a {company} que transferiste. Cuando el pago entre al banco queda registrado.</div>
                ) : (
                  <>
                    <h3>¿Ya transferiste? Avisanos</h3>
                    <label className="small">Tu nombre o empresa / Your name
                      <input value={name} onChange={(e) => setName(e.target.value)} style={{ width: "100%", marginTop: 4 }} />
                    </label>
                    {!request && (
                      <label className="small" style={{ display: "block", marginTop: 10 }}>Monto que transferiste ({cur}) / Amount
                        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: "100%", marginTop: 4 }} />
                      </label>
                    )}
                    <label className="small" style={{ display: "block", marginTop: 10 }}>Comentario (opcional)
                      <input value={note} onChange={(e) => setNote(e.target.value)} style={{ width: "100%", marginTop: 4 }} />
                    </label>
                    {err && <div className="error">{err}</div>}
                    <button className="btn full" disabled={busy || name.trim().length < 2} onClick={inform}>{busy ? "Enviando…" : "Ya transferí"}</button>
                  </>
                )}
              </div>
            )}
          </>
        )}
        <p className="muted small" style={{ textAlign: "center" }}>Cobro gestionado con Numo</p>
      </div>
    </div>
  );
}
