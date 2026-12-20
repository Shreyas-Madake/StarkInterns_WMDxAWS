import { useEffect, useState } from 'react';
import { api } from '../api';
import StatusBadge from '../components/StatusBadge';
import '../components/shared.css';

export default function ShelterPage() {
  const [requests, setRequests] = useState([]);
  const [shelters, setShelters] = useState([]);
  const [shelterId, setShelterId] = useState('');
  const [form, setForm] = useState({ itemType: '', qtyNeeded: '', urgency: 'NORMAL' });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = () => api.getRequests().then(setRequests).catch((e) => setError(e.message));

  useEffect(() => {
    Promise.all([
      api.getPlaces('shelter').then(setShelters).catch((e) => setError(e.message)),
      load(),
    ]).finally(() => setLoading(false));
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      await api.createRequest({
        itemType: form.itemType,
        qtyNeeded: Number(form.qtyNeeded),
        urgency: form.urgency,
        shelterId,
      });
      setForm({ itemType: '', qtyNeeded: '', urgency: 'NORMAL' });
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleEdit = async (req) => {
    const qty = prompt('New quantity needed:', req.qtyNeeded);
    if (qty === null) return;
    try {
      await api.updateRequest(req.requestId, { qtyNeeded: Number(qty), version: req.version });
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  if (loading) {
    return (
      <div className="page">
        <div className="loading-state">
          <span className="spinner" />
          Loading requests…
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="card">
        <h2 className="section-title">New request</h2>
        {error && <p className="error-banner">{error}</p>}
        <form onSubmit={handleCreate} className="form-row">
          <select className="select" required value={shelterId} onChange={(e) => setShelterId(e.target.value)}>
            <option value="">Select your shelter</option>
            {shelters.map((s) => <option key={s.placeId} value={s.placeId}>{s.name}</option>)}
          </select>
          <input className="input" placeholder="Item type (e.g. Blanket)" required
            value={form.itemType} onChange={(e) => setForm({ ...form, itemType: e.target.value })} />
          <input className="input" placeholder="Quantity needed" type="number" required
            value={form.qtyNeeded} onChange={(e) => setForm({ ...form, qtyNeeded: e.target.value })} />
          <select className="select" value={form.urgency} onChange={(e) => setForm({ ...form, urgency: e.target.value })}>
            <option value="LOW">Low</option>
            <option value="NORMAL">Normal</option>
            <option value="HIGH">High</option>
          </select>
          <button type="submit" className="btn">Create request</button>
        </form>
      </div>

      <div className="card">
        <h2 className="section-title">Requests</h2>
        {requests.length === 0 ? (
          <p className="empty-state">No requests yet</p>
        ) : (
          <ul className="list">
            {requests.map((r) => (
              <li key={r.requestId} className="list-item">
                <span>{r.itemType}: need {r.qtyNeeded}, committed {r.qtyCommitted}</span>
                <StatusBadge status={r.status} />
                <button className="btn-secondary" onClick={() => handleEdit(r)}>Edit</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
