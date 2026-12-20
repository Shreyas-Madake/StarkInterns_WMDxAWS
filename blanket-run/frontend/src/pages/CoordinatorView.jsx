import { useState, useEffect } from "react";
import { api } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import StatusBadge from "../components/StatusBadge";
import "../components/shared.css";

// Member C's lane (section 5): add bundle, stock per collection point.
export default function CoordinatorView({ session }) {
  const { data, loading, refetch } = usePolling(() => api.getBundles());
  const requestsPoll = usePolling(() => api.getRequests());
  const [places, setPlaces] = useState([]);
  const [shelters, setShelters] = useState([]);
  const [form, setForm] = useState({ collectionPointId: "", itemType: "Blanket", quantity: 5 });
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    api.getPlaces().then((all) => {
      const points = all.filter((p) => p.type === "collection_point");
      const sh = all.filter((p) => p.type === "shelter");
      setPlaces(points);
      setShelters(sh);
      if (points.length > 0 && !form.collectionPointId) {
        setForm((f) => ({ ...f, collectionPointId: points[0].placeId }));
      }
    }).catch(() => {});
  }, []);

  const bundles = Array.isArray(data) ? data : (data?.bundles ?? []);
  const requests = Array.isArray(requestsPoll.data)
    ? requestsPoll.data
    : (requestsPoll.data?.requests ?? []);

  const overCommitted = requests.filter(
    (r) => r.status !== "CANCELLED" && Number(r.qtyCommitted ?? 0) > Number(r.qtyNeeded ?? 0)
  );

  const totalsByType = bundles.reduce((acc, b) => {
    const type = b.itemType || "Other";
    const entry = (acc[type] ??= { available: 0, inFlight: 0, delivered: 0 });
    const qty = Number(b.quantity ?? 0);
    if (b.status === "AVAILABLE") entry.available += qty;
    else if (b.status === "DELIVERED") entry.delivered += qty;
    else entry.inFlight += qty;
    return acc;
  }, {});

  const byPoint = bundles.reduce((acc, b) => {
    const cpId = b.collectionPointId || "unknown";
    (acc[cpId] ??= []).push(b);
    return acc;
  }, {});

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.collectionPointId) {
      setMessage({ type: "error", text: "Please select a collection point." });
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      await api.createBundle({ ...form, quantity: Number(form.quantity) });
      setMessage({ type: "ok", text: "Bundle added." });
      refetch();
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page">
      <h1>Coordinator — {session.name}</h1>

      {overCommitted.map((r) => {
        const shelterName = shelters.find((s) => s.placeId === r.shelterId)?.name || r.shelterId;
        return (
          <div key={r.requestId} className="error-banner">
            <strong>Over-committed request:</strong> {shelterName} needs {r.qtyNeeded}{" "}
            {r.itemType}, {r.qtyCommitted} committed — coordinate reassignment.
          </div>
        );
      })}

      <section className="card">
        <h2 className="section-title">Stock totals</h2>
        {loading && !data ? (
          <div className="loading-state">
            <span className="spinner" /> Loading stock...
          </div>
        ) : Object.keys(totalsByType).length === 0 ? (
          <p className="empty-state">No bundles recorded yet.</p>
        ) : (
          <ul className="list">
            {Object.entries(totalsByType).map(([type, t]) => (
              <li key={type} className="list-item">
                <strong>{type}</strong>
                <span style={{ color: "var(--muted)", fontSize: "0.9rem" }}>
                  {t.available} available · {t.inFlight} claimed/in-transit · {t.delivered} delivered
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2 className="section-title">Add a bundle</h2>
        <form onSubmit={handleSubmit} className="form-row">
          <select
            className="select"
            value={form.collectionPointId}
            onChange={(e) => setForm({ ...form, collectionPointId: e.target.value })}
            required
          >
            <option value="">Select collection point...</option>
            {places.map((p) => (
              <option key={p.placeId} value={p.placeId}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            className="select"
            value={form.itemType}
            onChange={(e) => setForm({ ...form, itemType: e.target.value })}
          >
            {["Blanket", "Jacket", "Sweater", "Sleeping Bag"].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <input
            className="input"
            type="number"
            min="1"
            value={form.quantity}
            onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            required
          />
          <button className="btn" disabled={submitting} type="submit">
            {submitting ? "Adding..." : "Add bundle"}
          </button>
        </form>
        {message && (
          <p
            style={{
              color: message.type === "error" ? "#b91c1c" : "#166534",
              marginTop: "10px",
              marginBottom: 0,
            }}
          >
            {message.text}
          </p>
        )}
      </section>

      <section className="card">
        <h2 className="section-title">Stock by collection point</h2>
        {loading && !data ? (
          <div className="loading-state">
            <span className="spinner" /> Loading collection points...
          </div>
        ) : Object.entries(byPoint).length === 0 ? (
          <p className="empty-state">No bundles yet.</p>
        ) : (
          Object.entries(byPoint).map(([pointId, items]) => (
            <div key={pointId} className="point-block">
              <h3 className="point-title">
                {places.find((p) => p.placeId === pointId)?.name || pointId}
              </h3>
              <ul className="list">
                {items.map((b) => (
                  <li key={b.bundleId} className="list-item">
                    <span>
                      <strong>{b.itemType}</strong> × {b.quantity}
                    </span>
                    <StatusBadge status={b.status} />
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
