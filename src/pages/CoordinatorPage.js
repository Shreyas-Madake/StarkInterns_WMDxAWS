import { useEffect, useState } from 'react';
import { api } from '../api';
import StatusBadge from '../components/StatusBadge';
import '../components/shared.css';

export default function CoordinatorPage() {
  const [places, setPlaces] = useState([]);
  const [bundles, setBundles] = useState([]);
  const [form, setForm] = useState({ itemType: '', quantity: '', collectionPointId: '' });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      const [p, b] = await Promise.all([
        api.getPlaces('collection_point'),
        api.getBundles(),
      ]);
      setPlaces(p);
      setBundles(b);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      await api.addBundle({
        itemType: form.itemType,
        quantity: Number(form.quantity),
        collectionPointId: form.collectionPointId,
      });
      setForm({ itemType: '', quantity: '', collectionPointId: '' });
      loadData();
    } catch (e) {
      setError(e.message);
    }
  };

  const stockByPoint = places.map((place) => ({
    place,
    items: bundles.filter((b) => b.collectionPointId === place.placeId),
  }));

  if (loading) {
    return (
      <div className="page">
        <div className="loading-state">
          <span className="spinner" />
          Loading stock…
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="card">
        <h2 className="section-title">Add a bundle</h2>
        {error && <p className="error-banner">{error}</p>}
        <form onSubmit={handleSubmit} className="form-row">
          <input className="input" placeholder="Item type (e.g. Blanket)" required
            value={form.itemType} onChange={(e) => setForm({ ...form, itemType: e.target.value })} />
          <input className="input" placeholder="Quantity" type="number" required
            value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          <select className="select" required value={form.collectionPointId}
            onChange={(e) => setForm({ ...form, collectionPointId: e.target.value })}>
            <option value="">Select collection point</option>
            {places.map((p) => <option key={p.placeId} value={p.placeId}>{p.name}</option>)}
          </select>
          <button type="submit" className="btn">Add bundle</button>
        </form>
      </div>

      <div className="card">
        <h2 className="section-title">Stock by collection point</h2>
        {stockByPoint.map(({ place, items }) => (
          <div key={place.placeId} className="point-block">
            <h3 className="point-title">{place.name}</h3>
            {items.length === 0 ? (
              <p className="empty-state">No stock yet at this point</p>
            ) : (
              <ul className="list">
                {items.map((b) => (
                  <li key={b.bundleId} className="list-item">
                    <span>{b.itemType} × {b.quantity}</span>
                    <StatusBadge status={b.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
