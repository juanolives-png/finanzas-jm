"use client";
// Cobros: lo que liquidó Payway, cuánto costó, si llegó al banco, cómo entró la plata y cuánto cuesta recibir del exterior.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/Sidebar";
import type { CobrosSummary, MatchStatus, Category } from "@/lib/cobros";

type Resp = CobrosSummary & {
  company: { id: string; name: string };
  imports: { kind: string; fileName: string; rows: number; added: number; from: string | null; to: string | null; by: string; at: string }[];
  error?: string;
};
type UploadResult = { file: string; ok: boolean; kind?: string; rows?: number; added?: number; from?: string; to?: string; error?: string };

const money = (n: number) => "$ " + Math.round(n).toLocaleString("es-AR");
const short = (v: number) => { const a = Math.abs(v); return a >= 1e6 ? `$ ${(v / 1e6).toFixed(1)} M` : a >= 1e3 ? `$ ${Math.round(v / 1e3)} k` : `$ ${Math.round(v)}`; };
const pct = (n: number) => `${n.toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`;
const day = (iso: string) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${y.slice(2)}`; };
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const monthName = (ym: string) => { const [y, m] = ym.split("-"); return `${MONTHS[+m - 1]} ${y}`; };

const STATUS: Record<MatchStatus, { label: string; cls: string }> = {
  acreditado: { label: "Entró al banco", cls: "green" },
  diferencia: { label: "Entró con diferencia", cls: "red" },
  no_esta: { label: "No entró a esta cuenta", cls: "red" },
  sin_extracto: { label: "Falta el extracto", cls: "" },
};
const CATS: { key: Category; label: string; color: string }[] = [
  { key: "transferencias", label: "Transferencias", color: "var(--green)" },
  { key: "tarjetas", label: "Tarjetas (Payway)", color: "var(--wheat)" },
  { key: "exterior", label: "Del exterior", color: "var(--blue)" },
  { key: "mercadopago", label: "Mercado Pago", color: "var(--purple)" },
  { key: "otros", label: "Otros ingresos", color: "var(--border2)" },
];

export default function CobrosClient() {
  const params = useSearchParams();
  const [companyId, setCompanyId] = useState<string | null>(params.get("company"));
  const [d, setD] = useState<Resp | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploaded, setUploaded] = useState<UploadResult[] | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (companyId) return;
    fetch("/api/conexiones/colppy").then((r) => r.json()).then((j) => setCompanyId(j.companies?.[0]?.id ?? ""));
  }, [companyId]);
  const load = useCallback(() => {
    if (!companyId) return;
    fetch(`/api/cobros?company=${companyId}`, { cache: "no-store" }).then((r) => r.json()).then(setD);
  }, [companyId]);
  useEffect(load, [load]);

  const months = useMemo(() => {
    const s = new Set<string>([...(d?.months ?? []).map((m) => m.month), ...(d?.ingresos ?? []).map((m) => m.month)]);
    return [...s].sort().reverse();
  }, [d]);
  const sel = month ?? months[0] ?? null;

  async function upload(files: FileList | null) {
    if (!files?.length || !companyId) return;
    setBusy(true); setUploaded(null);
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append("files", f));
    try {
      const r = await fetch(`/api/cobros/import?company=${companyId}`, { method: "POST", body: fd });
      const j = await r.json();
      setUploaded(j.results ?? [{ file: "", ok: false, error: j.error ?? "No se pudo subir" }]);
      load();
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function saveLabel(number: string, label: string) {
    if (!companyId) return;
    await fetch("/api/cobros/establecimientos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ company: companyId, number, label }) });
    load();
  }

  if (!companyId && companyId !== "") return <p className="muted">Cargando…</p>;
  if (companyId === "") return <div className="card empty"><h2>Primero conectá una empresa</h2><p>Los cobros se cargan sobre una empresa. Conectala desde Configuración › Conectar sistemas.</p></div>;
  if (!d) return <p className="muted">Cargando…</p>;
  if (d.error) return <p className="error">{d.error}</p>;

  const m = d.months.find((x) => x.month === sel) ?? null;
  const liq = d.liquidaciones.filter((l) => l.date.startsWith(sel ?? "-"));
  const notIn = liq.filter((l) => l.status === "no_esta");
  const ing = d.ingresos.find((x) => x.month === sel) ?? null;
  const ingTotal = ing ? CATS.reduce((a, c) => a + Math.max(ing[c.key], 0), 0) : 0;
  const ext = d.exterior.filter((o) => o.date.startsWith(sel ?? "-"));
  const extCost = ext.reduce((a, o) => a + o.cost, 0), extIn = ext.reduce((a, o) => a + o.amount, 0);
  const empty = !d.liquidaciones.length && !d.ingresos.length;

  return (
    <>
      <div className="head">
        <div>
          <div className="crumb"><Icon name="card" size={13} /> Cobros</div>
          <h1>Cobros y conciliación</h1>
          <p className="muted small" style={{ marginTop: 4 }}>
            Liquidaciones de Payway contra el extracto del banco
            {d.coverage.bankFrom ? ` · banco del ${day(d.coverage.bankFrom)} al ${day(d.coverage.bankTo!)} (cta. ${d.coverage.accounts.join(", ")})` : ""}
          </p>
        </div>
        <div>
          <input ref={input} type="file" multiple accept=".csv,.xls,.xlsx" style={{ display: "none" }} onChange={(e) => upload(e.target.files)} />
          <button className="btn" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Leyendo archivos…" : "Subir archivos"}</button>
        </div>
      </div>

      {uploaded && (
        <div className="card" style={{ marginBottom: 16 }}>
          {uploaded.map((u, i) => (
            <div key={i} className="row">
              <span>{u.file}</span>
              {u.ok
                ? <span className="up">{u.kind === "payway" ? "Liquidación de Payway" : "Extracto del banco"} · {u.rows} renglones ({u.added} nuevos) · {day(u.from!)} al {day(u.to!)}</span>
                : <span className="down">{u.error}</span>}
            </div>
          ))}
        </div>
      )}

      {empty ? (
        <div className="card empty">
          <h2>Subí tus archivos de cobros</h2>
          <p>Con la liquidación de Payway y el extracto del banco, Numo te muestra cuánto te cuesta cobrar con tarjeta, si cada liquidación entró al banco y cómo te entra la plata.</p>
          <ul className="checks" style={{ textAlign: "left", maxWidth: 460, margin: "0 auto 22px" }}>
            <li>Payway: Liquidaciones diarias en pesos, delimitadas por punto y coma (.csv)</li>
            <li>Banco: el extracto de movimientos en Excel (.xls) — hoy leemos el de BBVA</li>
            <li>Podés subir varios a la vez; lo repetido no se carga dos veces</li>
          </ul>
          <button className="btn" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Leyendo archivos…" : "Subir archivos"}</button>
        </div>
      ) : (
        <>
          <div className="tabs" style={{ marginBottom: 16, width: "fit-content" }}>
            {months.map((k) => <button key={k} className={`tab ${sel === k ? "on" : ""}`} onClick={() => setMonth(k)}>{monthName(k)}</button>)}
          </div>

          <div className="grid kpis">
            <div className="card"><div className="kpi-label">Cobrado con tarjeta</div><div className="kpi-value">{m ? short(m.gross) : "—"}</div><div className="kpi-sub muted">bruto liquidado por Payway</div></div>
            <div className="card"><div className="kpi-label">Lo que se quedó Payway</div><div className={`kpi-value ${m ? "down" : ""}`}>{m ? short(m.fee + m.taxes) : "—"}</div>
              <div className="kpi-sub muted">{m && m.gross ? `${pct(((m.fee + m.taxes) / m.gross) * 100)} · comisión ${pct((m.fee / m.gross) * 100)} + impuestos ${pct((m.taxes / m.gross) * 100)}` : "sin liquidaciones"}</div></div>
            <div className="card"><div className="kpi-label">Neto liquidado</div><div className="kpi-value">{m ? short(m.net) : "—"}</div><div className="kpi-sub muted">lo que tiene que entrar al banco</div></div>
            <div className="card"><div className="kpi-label">Conciliado</div><div className={`kpi-value ${m && m.ok < m.total ? "down" : "up"}`}>{m ? `${m.ok} de ${m.total}` : "—"}</div>
              <div className="kpi-sub muted">{d.coverage.bankFrom ? "liquidaciones encontradas en el banco" : "subí el extracto para conciliar"}</div></div>
          </div>

          {notIn.length > 0 && (
            <div className="notice" style={{ marginTop: 16 }}>
              <span><strong>{money(notIn.reduce((a, l) => a + l.net, 0))}</strong> de {notIn.length} liquidaciones no entraron a la cuenta {d.coverage.accounts.join(", ")} (establecimientos {[...new Set(notIn.map((l) => l.label ?? l.establishment))].join(", ")}). Si esos establecimientos depositan en otra cuenta, subí ese extracto.</span>
            </div>
          )}

          <div className="card" style={{ padding: 0, marginTop: 16 }}>
            <div className="toolbar"><h3 style={{ margin: 0 }}>Liquidaciones de {sel ? monthName(sel) : ""}</h3><span className="muted small">{liq.length} liquidaciones</span></div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Fecha</th><th>Establecimiento</th><th>Marca</th><th className="num">Bruto</th><th className="num">Costo</th><th className="num">Neto</th><th>Banco</th></tr></thead>
                <tbody>
                  {liq.length === 0 && <tr><td colSpan={7} className="muted" style={{ padding: 24, textAlign: "center" }}>No hay liquidaciones de Payway este mes.</td></tr>}
                  {liq.map((l) => (
                    <tr key={`${l.date}${l.establishment}`} className={l.status === "no_esta" || l.status === "diferencia" ? "pending" : ""}>
                      <td>{day(l.date)}</td>
                      <td><div>{l.label ?? l.establishment}</div>{l.label && <div className="muted small">{l.establishment}</div>}</td>
                      <td className="muted">{l.brands}</td>
                      <td className="num">{money(l.gross)}</td>
                      <td className="num"><span className={l.costPct >= 12 ? "down" : ""}>{money(l.fee + l.taxes)}</span><div className="muted small">{pct(l.costPct)}</div></td>
                      <td className="num">{money(l.net)}</td>
                      <td>
                        <span className={`badge ${STATUS[l.status].cls}`}>{STATUS[l.status].label}</span>
                        {l.status === "diferencia" && l.diff !== null && <div className="small down" style={{ marginTop: 4 }}>{l.diff > 0 ? "+" : ""}{money(l.diff)}</div>}
                        {l.bankDate && l.bankDate !== l.date && <div className="muted small" style={{ marginTop: 4 }}>el {day(l.bankDate)}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid two-even" style={{ marginTop: 16 }}>
            <div className="card">
              <h3>Cómo entró la plata al banco · {sel ? monthName(sel) : ""}</h3>
              {!ing ? <p className="muted small">Subí el extracto del banco de este mes.</p> : (
                <>
                  <div className="mini-bar" style={{ height: 12, marginBottom: 12 }}>
                    {CATS.map((c) => ing[c.key] > 0 && <div key={c.key} style={{ width: `${(ing[c.key] / ingTotal) * 100}%`, background: c.color }} title={c.label} />)}
                  </div>
                  {CATS.map((c) => (
                    <div className="row" key={c.key}>
                      <span style={{ display: "flex", alignItems: "center", gap: 8 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: c.color, display: "inline-block" }} />{c.label}</span>
                      <span className="num">{money(ing[c.key])} <span className="muted small">{ingTotal ? pct((Math.max(ing[c.key], 0) / ingTotal) * 100) : ""}</span></span>
                    </div>
                  ))}
                  {ing.mercadopago === 0 && <p className="muted small" style={{ marginTop: 10 }}>Mercado Pago: cuando conectes la cuenta vas a ver acá lo cobrado por QR y transferencias.</p>}
                </>
              )}
            </div>

            <div className="card">
              <h3>Costo por establecimiento · todo el período</h3>
              <p className="muted small" style={{ marginBottom: 8 }}>Poné el nombre de cada establecimiento (la sede) y tocá fuera del cuadro para guardarlo.</p>
              {d.porEstablecimiento.map((e) => (
                <div className="row" key={e.establishment} style={{ alignItems: "center" }}>
                  <div style={{ minWidth: 0 }}>
                    <input defaultValue={e.label ?? ""} placeholder={e.establishment} aria-label={`Nombre del establecimiento ${e.establishment}`}
                      onBlur={(ev) => { if (ev.target.value.trim() !== (e.label ?? "")) saveLabel(e.establishment, ev.target.value); }}
                      style={{ width: 150, padding: "5px 8px", fontSize: 13 }} />
                    <div className="muted small" style={{ marginTop: 3 }}>{e.establishment} · {e.brands} · {e.count} liq.</div>
                  </div>
                  <div className="num" style={{ textAlign: "right" }}>
                    <div>{short(e.gross)}</div>
                    <div className={`small ${e.costPct >= 15 ? "down" : "muted"}`}>costo {pct(e.costPct)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {d.exterior.length > 0 && (
            <div className="card" style={{ padding: 0, marginTop: 16 }}>
              <div className="toolbar">
                <h3 style={{ margin: 0 }}>Transferencias del exterior · {sel ? monthName(sel) : ""}</h3>
                {ext.length > 0 && <span className="muted small">Recibido {short(extIn)} · costo {short(extCost)} ({pct((extCost / extIn) * 100)})</span>}
              </div>
              <p className="muted small" style={{ padding: "12px 14px 0" }}>El banco cobra casi lo mismo por cada orden de pago (comisión + IVA + percepciones), sin importar el monto: las transferencias chicas son las que más pierden.</p>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Fecha</th><th>Operación</th><th className="num">Recibido</th><th className="num">Costo</th><th className="num">% costo</th><th className="num">Neto</th></tr></thead>
                  <tbody>
                    {ext.length === 0 && <tr><td colSpan={6} className="muted" style={{ padding: 24, textAlign: "center" }}>No hubo transferencias del exterior este mes.</td></tr>}
                    {ext.map((o) => (
                      <tr key={o.op} className={o.costPct >= 10 ? "pending" : ""}>
                        <td>{day(o.date)}</td><td className="muted">{o.op}</td>
                        <td className="num">{money(o.amount)}</td><td className="num">{money(o.cost)}</td>
                        <td className={`num ${o.costPct >= 10 ? "down" : ""}`}>{pct(o.costPct)}</td><td className="num">{money(o.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {d.sinLiquidacion.length > 0 && (
            <div className="card" style={{ marginTop: 16 }}>
              <h3>En el banco pero sin liquidación de Payway</h3>
              <p className="muted small" style={{ marginBottom: 8 }}>Cupones que entraron al banco y no están en los archivos de Payway que subiste (puede faltar un período).</p>
              {d.sinLiquidacion.map((c) => <div className="row" key={`${c.date}${c.establishment}`}><span>{day(c.date)} · {c.label ?? c.establishment}</span><span className="num">{money(c.amount)}</span></div>)}
            </div>
          )}

          <div className="card" style={{ marginTop: 16 }}>
            <h3>Últimos archivos subidos</h3>
            {d.imports.map((i, k) => (
              <div className="row" key={k}>
                <span>{i.kind === "payway" ? "Payway" : i.kind === "banco" ? "Banco" : "Mercado Pago"} · <span className="muted">{i.fileName}</span></span>
                <span className="muted small">{i.from && i.to ? `${day(i.from)} al ${day(i.to)} · ` : ""}{i.added} nuevos de {i.rows} · {i.by}, {new Date(i.at).toLocaleDateString("es-AR")}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
