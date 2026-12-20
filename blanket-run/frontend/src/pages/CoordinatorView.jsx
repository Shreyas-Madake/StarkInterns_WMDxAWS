import { useState, useEffect } from "react";
import { api } from "../api/client";
import { usePolling } from "../hooks/usePolling";

// Member C's lane (section 5): add bundle, stock per collection point.
export default function CoordinatorView({ session }) {
  const { data, refetch } = usePolling(() => api.getBundles());
  const [places, setPlaces] = useState([]);
  const [form, setForm] = useState({ collectionPointId: "", itemType: "Blanket", quantity: 5 });
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    api.getPlaces("collection_point").then((p) => {
      setPlaces(p);
      if (p.length > 0 && !form.collectionPointId) {
        setForm((f) => ({ ...f, collectionPointId: p[0].placeId }));
      }
    }).catch(() => {});
  }, []);

  const rawBundles = Array.isArray(data) ? data : (data?.bundles ?? []);
  const bundles = Array.from(new Map(rawBundles.map((b) => [b.bundleId, b])).values());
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
    <div style={{ fontFamily: "system-ui, sans-serif", padding: "1.5rem" }}>
      <h1>Coordinator — {session.name}</h1>

      <section style={{ marginBottom: "2rem" }}>
        <h2>Add a bundle</h2>
        <form onSubmit={handleSubmit} style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <select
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
            value={form.itemType}
            onChange={(e) => setForm({ ...form, itemType: e.target.value })}
          >
            {["Blanket", "Jacket", "Sweater", "Sleeping Bag"].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <input
            type="number"
            min="1"
            value={form.quantity}
            onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            required
          />
          <button disabled={submitting} type="submit">
            {submitting ? "Adding..." : "Add bundle"}
          </button>
        </form>
        {message && (
          <p style={{ color: message.type === "error" ? "crimson" : "green" }}>{message.text}</p>
        )}
      </section>

      <section>
        <h2>Stock by collection point</h2>
        {Object.entries(byPoint).length === 0 && <p>No bundles yet.</p>}
        {Object.entries(byPoint).map(([pointId, items]) => (
          <div key={pointId} style={{ marginBottom: "1rem" }}>
            <strong>{places.find((p) => p.placeId === pointId)?.name || pointId}</strong>
            <ul>
              {items.map((b) => (
                <li key={b.bundleId}>
                  {b.itemType} × {b.quantity} — <em>{b.status}</em>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
