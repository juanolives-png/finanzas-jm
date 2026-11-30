"use client";
// Cobrar: QR fijo del mostrador, pedidos de cobro con link + QR, y los datos de las cuentas donde se cobra.
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import QRCode from "qrcode";
import { Icon } from "@/components/Sidebar";
import { STATUS_LABEL, type Intl, type Local } from "@/lib/cobrar";

type Req = {
  id: string; token: string; currency: "ARS" | "USD"; amount: number; concept: string; payerName: string | null; payerNote: string | null;
  source: string; status: string; informedAt: string | null; paidAt: string | null; createdAt: string; createdBy: string;
};
type Resp = { company: { id: string; name: string }; config: { local: Local | null; intl: Intl | null; publicToken: string }; requests: Req[]; error?: string };

const fmt = (n: number, cur: string) => (cur === "USD" ? "USD " : "$ ") + n.toLocaleString("es-AR", { maximumFractionDigits: 2 });
const date = (s: string) => new Date(s).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" });
const BADGE: Record<string, string> = { pendiente: "", informado: "purple", cobrado: "green", anulado: "red" };

function Qr({ url, size = 180 }: { url: string; size?: number }) {
  const [svg, setSvg] = useState("");
  useEffect(() => { QRCode.toString(url, { type: "svg", margin: 1, width: size, color: { dark: "#15261F", light: "#FFFFFF" } }).then(setSvg); }, [url, size]);
  return <div style={{ width: size, height: size, background: "#fff", borderRadius: 10, overflow: "hidden" }} dangerouslySetInnerHTML={{ __html: svg }} role="img" aria-label="Código QR del link de pago" />;
}

function downloadQr(url: string, name: string) {
  QRCode.toString(url, { type: "svg", margin: 2, width: 600 }).then((svg) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    a.download = `${name}.svg`;
    a.click();
  });
}

function copy(text: string, set: (s: string) => void, key: string) {
  navigator.clipboard?.writeText(text).then(() => { set(key); setTimeout(() => set(""), 1500); });
}

export default function CobrarClient() {
  const params = useSearchParams();
  const [companyId, setCompanyId] = useState<string | null>(params.get("company"));
  const [d, setD] = useState<Resp | null>(null);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState("");
  const [form, setForm] = useState({ currency: "ARS" as "ARS" | "USD", amount: "", concept: "", payerName: "" });
  const [created, setCreated] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<"local" | "intl" | null>(null);

  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => {
    if (companyId) return;
    fetch("/api/conexiones/colppy").then((r) => r.json()).then((j) => setCompanyId(j.companies?.[0]?.id ?? ""));
  }, [companyId]);
  const load = useCallback(() => {
    if (!companyId) return;
    fetch(`/api/cobrar?company=${companyId}`, { cache: "no-store" }).then((r) => r.json()).then(setD);
  }, [companyId]);
  useEffect(load, [load]);

  async function create() {
    setBusy(true); setErr(null); setCreated(null);
    const r = await fetch("/api/cobrar", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company: companyId, currency: form.currency, amount: Number(form.amount.replace(/\./g, "").replace(",", ".")), concept: form.concept, payerName: form.payerName || undefined }),
    });
    const j = await r.json();
    setBusy(false);
    if (!r.ok) { setErr(j.error); return; }
    setCreated(j.token);
    setForm({ ...form, amount: "", concept: "", payerName: "" });
    load();
  }

  async function act(id: string, action: string) {
    await fetch(`/api/cobrar/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ company: companyId, action }) });
    load();
  }

  if (companyId === "") return <div className="card empty"><h2>Primero conectá una empresa</h2><p>Conectala desde Configuración › Conectar sistemas.</p></div>;
  if (!d) return <p className="muted">Cargando…</p>;
  if (d.error) return <p className="error">{d.error}</p>;

  const counterUrl = `${origin}/pagar/${d.config.publicToken}`;
  const createdReq = created ? d.requests.find((r) => r.token === created) : null;
  const createdUrl = created ? `${origin}/pagar/${created}` : "";
  const ready = !!(d.config.local || d.config.intl);
  const waText = (r: Req, url: string) => `Hola${r.payerName ? ` ${r.payerName}` : ""}! Te paso el link para pagar ${fmt(r.amount, r.currency)} (${r.concept}) a ${d.company.name}: ${url}`;

  return (
    <>
      <div className="head">
        <div>
          <div className="crumb"><Icon name="card" size={13} /> Cobros</div>
          <h1>Cobrar</h1>
          <p className="muted small" style={{ marginTop: 4 }}>El cliente paga por transferencia a tu banco, desde Argentina o desde el exterior. Cuando subís el extracto, Numo marca solo los cobros en pesos que ya entraron.</p>
        </div>
      </div>

      {!ready && <div className="notice"><span><strong>Primero cargá tus datos para cobrar</strong> (abajo): la cuenta en pesos y, si cobrás del exterior, la cuenta en dólares.</span></div>}
      {d.config.intl && !d.config.local && <div className="notice"><span><strong>Falta la cuenta en pesos.</strong> Los pagos desde Mercado Pago o bancos de Argentina son en pesos y no pueden ir a la cuenta en dólares.</span></div>}

      <div className="grid two-even">
        <div className="card">
          <h3>QR del mostrador</h3>
          <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
            {origin && <Qr url={counterUrl} />}
            <div style={{ flex: 1, minWidth: 200 }}>
              <p className="small" style={{ lineHeight: 1.5 }}>Imprimilo y dejalo en recepción. El cliente lo escanea con la cámara, ve los datos para transferir (en pesos o desde el exterior) y avisa que pagó.</p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                <button className="btn sm" onClick={() => downloadQr(counterUrl, "qr-mostrador")}>Descargar QR</button>
                <button className="btn ghost sm" onClick={() => copy(counterUrl, setCopied, "counter")}>{copied === "counter" ? "Copiado" : "Copiar link"}</button>
                <a className="btn ghost sm" href={counterUrl} target="_blank" rel="noopener noreferrer">Ver como cliente</a>
              </div>
            </div>
          </div>
        </div>

        <div className="card">
          <h3>Pedir un cobro</h3>
          <div style={{ display: "grid", gridTemplateColumns: "110px minmax(0, 1fr)", gap: 8 }}>
            <select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value as "ARS" | "USD" })} aria-label="Moneda">
              <option value="ARS">$ Pesos</option><option value="USD">USD Dólares</option>
            </select>
            <input inputMode="decimal" placeholder="Monto" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} aria-label="Monto" />
          </div>
          <input placeholder="Concepto (ej. Oficina privada diciembre)" value={form.concept} onChange={(e) => setForm({ ...form, concept: e.target.value })} style={{ width: "100%", marginTop: 8 }} aria-label="Concepto" />
          <input placeholder="Cliente (opcional)" value={form.payerName} onChange={(e) => setForm({ ...form, payerName: e.target.value })} style={{ width: "100%", marginTop: 8 }} aria-label="Cliente" />
          {err && <div className="error">{err}</div>}
          <button className="btn" style={{ marginTop: 12 }} disabled={busy || !ready || !form.amount || form.concept.trim().length < 2} onClick={create}>{busy ? "Creando…" : "Crear link y QR"}</button>

          {createdReq && origin && (
            <div style={{ display: "flex", gap: 14, marginTop: 16, paddingTop: 16, borderTop: "1px solid var(--border)", flexWrap: "wrap" }}>
              <Qr url={createdUrl} size={130} />
              <div style={{ flex: 1, minWidth: 180 }}>
                <div style={{ fontWeight: 700 }}>{fmt(createdReq.amount, createdReq.currency)} · {createdReq.concept}</div>
                <div className="muted small" style={{ wordBreak: "break-all", marginTop: 4 }}>{createdUrl}</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                  <a className="btn sm" href={`https://wa.me/?text=${encodeURIComponent(waText(createdReq, createdUrl))}`} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>
                  <button className="btn ghost sm" onClick={() => copy(createdUrl, setCopied, "new")}>{copied === "new" ? "Copiado" : "Copiar link"}</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ padding: 0, marginTop: 16 }}>
        <div className="toolbar"><h3 style={{ margin: 0 }}>Cobros</h3><span className="muted small">{d.requests.filter((r) => r.status === "informado").length} avisaron que pagaron · {d.requests.filter((r) => r.status === "pendiente").length} esperando</span></div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Fecha</th><th>Cliente / concepto</th><th className="num">Monto</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {d.requests.length === 0 && <tr><td colSpan={5} className="muted" style={{ padding: 24, textAlign: "center" }}>Todavía no hay cobros. Creá uno o poné el QR en el mostrador.</td></tr>}
              {d.requests.map((r) => {
                const url = `${origin}/pagar/${r.token}`;
                return (
                  <tr key={r.id} className={r.status === "informado" ? "pending" : ""}>
                    <td>{date(r.createdAt)}<div className="muted small">{r.source === "mostrador" ? "QR mostrador" : r.createdBy}</div></td>
                    <td><div>{r.payerName ?? "—"}</div><div className="muted small">{r.concept}{r.payerNote ? ` · “${r.payerNote}”` : ""}</div></td>
                    <td className="num">{fmt(r.amount, r.currency)}</td>
                    <td>
                      <span className={`badge ${BADGE[r.status] ?? ""}`}>{STATUS_LABEL[r.status] ?? r.status}</span>
                      {r.status === "cobrado" && r.paidAt && <div className="muted small" style={{ marginTop: 4 }}>{date(r.paidAt)}</div>}
                    </td>
                    <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                      {r.source === "link" && r.status !== "anulado" && r.status !== "cobrado" && (
                        <button className="link-btn small" onClick={() => copy(url, setCopied, r.id)}>{copied === r.id ? "Copiado" : "Copiar link"}</button>
                      )}
                      {(r.status === "pendiente" || r.status === "informado") && <> · <button className="link-btn small" onClick={() => act(r.id, "cobrado")}>Marcar cobrado</button> · <button className="link-btn small" onClick={() => act(r.id, "anular")}>Anular</button></>}
                      {(r.status === "cobrado" || r.status === "anulado") && <button className="link-btn small" onClick={() => act(r.id, "pendiente")}>Deshacer</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid two-even" style={{ marginTop: 16 }}>
        <AccountCard title="Cuenta en pesos · pagos desde Argentina" kind="local" data={d.config.local} editing={edit === "local"} onEdit={() => setEdit("local")} onDone={() => { setEdit(null); load(); }} companyId={companyId!} />
        <AccountCard title="Cuenta en dólares · pagos del exterior" kind="intl" data={d.config.intl} editing={edit === "intl"} onEdit={() => setEdit("intl")} onDone={() => { setEdit(null); load(); }} companyId={companyId!} />
      </div>
    </>
  );
}

const LOCAL_FIELDS: [keyof Local, string, string][] = [
  ["holder", "Titular", "Razón social"], ["cuit", "CUIT", "30-12345678-9"], ["bank", "Banco", "BBVA Argentina"],
  ["account", "Cuenta", "CC $ 000-000000/0"], ["cbu", "CBU", "22 números"], ["alias", "Alias", "MI.EMPRESA.PESOS"],
];
const INTL_FIELDS: [keyof Intl, string, string][] = [
  ["beneficiary", "Beneficiario", "Razón social"], ["bank", "Banco", "Banco BBVA Argentina S.A."], ["swift", "SWIFT", "8 u 11 caracteres"],
  ["cbu", "CBU de la cuenta en dólares", "22 números"], ["account", "Cuenta", "CC U$S 000-000000/0"], ["currency", "Moneda", "USD"],
  ["correspondentBank", "Banco corresponsal", "Opcional"], ["correspondentCity", "Ciudad del corresponsal", "Opcional"],
  ["correspondentSwift", "SWIFT del corresponsal", "Opcional"], ["aba", "ABA", "Opcional"],
];

function AccountCard({ title, kind, data, editing, onEdit, onDone, companyId }: {
  title: string; kind: "local" | "intl"; data: Local | Intl | null; editing: boolean; onEdit: () => void; onDone: () => void; companyId: string;
}) {
  const fields = (kind === "local" ? LOCAL_FIELDS : INTL_FIELDS) as [string, string, string][];
  const [v, setV] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!editing) return;
    const base = Object.fromEntries(fields.map(([k]) => [k, ((data as Record<string, string> | null)?.[k]) ?? ""]));
    if (kind === "intl" && !base.currency) base.currency = "USD";
    setV(base);
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setBusy(true); setErr(null);
    const r = await fetch("/api/cobrar/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ company: companyId, kind, data: v }) });
    const j = await r.json();
    setBusy(false);
    if (!r.ok) { setErr(j.error); return; }
    onDone();
  }

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <h3>{title}</h3>
        {!editing && <button className="link-btn small" onClick={onEdit}>{data ? "Editar" : "Cargar"}</button>}
      </div>
      {editing ? (
        <>
          <div className="two-col">
            {fields.map(([k, label, ph]) => (
              <label key={k} className="small">{label}
                <input value={v[k] ?? ""} placeholder={ph} onChange={(e) => setV({ ...v, [k]: e.target.value })} style={{ width: "100%", marginTop: 4 }} />
              </label>
            ))}
          </div>
          {err && <div className="error">{err}</div>}
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button className="btn" disabled={busy} onClick={save}>{busy ? "Guardando…" : "Guardar"}</button>
            <button className="btn ghost" onClick={onDone}>Cancelar</button>
          </div>
        </>
      ) : data ? (
        fields.filter(([k]) => (data as Record<string, string>)[k]).map(([k, label]) => (
          <div className="row" key={k}><span className="muted">{label}</span><span style={{ textAlign: "right", wordBreak: "break-all" }}>{(data as Record<string, string>)[k]}</span></div>
        ))
      ) : <p className="muted small">Sin cargar.</p>}
    </div>
  );
}
