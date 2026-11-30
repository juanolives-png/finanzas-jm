// Vuelta desde Mercado Pago después de pagar con el link.
export default function Page() {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "var(--bg)", padding: 24 }}>
      <div className="card" style={{ maxWidth: 420, textAlign: "center", padding: 28 }}>
        <h1 style={{ fontSize: 22 }}>¡Gracias!</h1>
        <p className="muted" style={{ marginTop: 10, lineHeight: 1.5 }}>Si el pago se aprobó, ya le llegó el aviso al comercio. Podés cerrar esta página.</p>
      </div>
    </div>
  );
}
