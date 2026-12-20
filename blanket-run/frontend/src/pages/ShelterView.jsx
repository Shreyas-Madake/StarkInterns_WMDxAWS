import { useState, useEffect } from "react";
import { api } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import StatusBadge from "../components/StatusBadge";
import "../components/shared.css";

// Member C's lane (section 5): create and edit shelter requests.
export default function ShelterView({ session }) {
  const { data, loading, refetch } = usePolling(() => api.getRequests());
  const [shelters, setShelters] = useState([]);
  const [selectedShelterId, setSelectedShelterId] = useState("");
  const [form, setForm] = useState({ itemType: "Blanket", qtyNeeded: 15, urgency: "NORMAL" });
  const [editingId, setEditingId] = useState(null);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    api.getPlaces("shelter").then((s) => {
      setShelters(s);
      if (s.length > 0 && !selectedShelterId) {
        setSelectedShelterId(s[0].placeId);
      }
    }).catch(() => {});
  }, []);

  const requests = Array.isArray(data) ? data : (data?.requests ?? []);

  async function handleCreate(e) {
    e.preventDefault();
    if (!selectedShelterId) {
      setMessage({ type: "error", text: "Please select a shelter." });
      return;
    }
    setMessage(null);
    try {
      await api.createRequest({ ...form, shelterId: selectedShelterId, qtyNeeded: Number(form.qtyNeeded) });
      setMessage({ type: "ok", text: "Request posted." });
      refetch();
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
  }

  async function handleQtyEdit(request) {
    const next = window.prompt(`New quantity needed for ${request.itemType}:`, request.qtyNeeded);
    if (next === null) return;
    setEditingId(request.requestId);
    try {
      const res = await api.updateRequest(request.requestId, { qtyNeeded: Number(next) });
      if (res.flaggedBundleIds?.length) {
        setMessage({
          type: "ok",
          text: `Updated. ${res.flaggedBundleIds.length} in-flight pickup(s) flagged for review.`,
        });
      } else {
        setMessage({ type: "ok", text: "Updated." });
      }
      refetch();
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    } finally {
      setEditingId(null);
    }
  }

  return (
    <div className="page">
      <h1>Shelter — {session.name}</h1>

      <section className="card">
        <h2 className="section-title">Post a request</h2>
        <form onSubmit={handleCreate} className="form-row">
          <select
            className="select"
            value={selectedShelterId}
            onChange={(e) => setSelectedShelterId(e.target.value)}
            required
          >
            <option value="">Select shelter...</option>
            {shelters.map((s) => (
              <option key={s.placeId} value={s.placeId}>
                {s.name}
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
            value={form.qtyNeeded}
            onChange={(e) => setForm({ ...form, qtyNeeded: e.target.value })}
            required
          />
          <select
            className="select"
            value={form.urgency}
            onChange={(e) => setForm({ ...form, urgency: e.target.value })}
          >
            {["LOW", "NORMAL", "HIGH"].map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
          <button className="btn" type="submit">Post request</button>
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
        <h2 className="section-title">Our requests</h2>
        {loading && !data ? (
          <div className="loading-state">
            <span className="spinner" /> Loading requests...
          </div>
        ) : requests.length === 0 ? (
          <p className="empty-state">No requests yet.</p>
        ) : (
          <ul className="list">
            {requests.map((r) => (
              <li key={r.requestId} className="list-item">
                <div>
                  <strong>{r.itemType}</strong> — {r.qtyCommitted ?? 0}/{r.qtyNeeded} committed ({r.urgency}){" "}
                  <StatusBadge status={r.status} />
                  <div style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: "4px" }}>
                    {shelters.find((s) => s.placeId === r.shelterId)?.name || r.shelterId}
                  </div>
                </div>
                <button
                  className="btn-secondary"
                  disabled={editingId === r.requestId}
                  onClick={() => handleQtyEdit(r)}
                >
                  Edit quantity
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
