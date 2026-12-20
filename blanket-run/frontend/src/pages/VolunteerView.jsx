import { useState, useEffect } from "react";
import { api } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import StatusBadge from "../components/StatusBadge";
import "../components/shared.css";

// Member B's lane (section 5). Three things here are explicitly "never cut"
// per section 8: the claim flow, the 409 ("someone just claimed this")
// handling, and the needs-change banner driven by bundle.needsReview.
export default function VolunteerView({ session }) {
  const bundlesPoll = usePolling(() => api.listBundles());
  const requestsPoll = usePolling(() => api.listRequests());
  const pickupsPoll = usePolling(() => api.myPickups(session.id));

  const [claimNotice, setClaimNotice] = useState(null);
  const [alternatives, setAlternatives] = useState([]);
  const [selectedRequestByBundle, setSelectedRequestByBundle] = useState({});
  const [redirectRequestByBundle, setRedirectRequestByBundle] = useState({});
  const [places, setPlaces] = useState([]);

  useEffect(() => {
    api.getPlaces().then(setPlaces).catch(() => {});
  }, []);

  const available = Array.isArray(bundlesPoll.data) ? bundlesPoll.data.filter((b) => b.status === "AVAILABLE") : ((bundlesPoll.data?.bundles ?? []).filter((b) => b.status === "AVAILABLE"));
  const requestsList = Array.isArray(requestsPoll.data) ? requestsPoll.data : (requestsPoll.data?.requests ?? []);
  const myPickups = Array.isArray(pickupsPoll.data) ? pickupsPoll.data : (pickupsPoll.data?.pickups ?? []);

  async function handleClaim(bundle) {
    const requestId = selectedRequestByBundle[bundle.bundleId];
    if (!requestId) {
      setClaimNotice({ type: "error", text: "Pick a request to claim this bundle for first." });
      return;
    }
    try {
      await api.claimBundle(bundle.bundleId, { requestId, volunteerId: session.id });
      setClaimNotice({ type: "ok", text: `Claimed ${bundle.itemType} × ${bundle.quantity}.` });
      setAlternatives([]);
      bundlesPoll.refetch();
      pickupsPoll.refetch();
    } catch (err) {
      if (err.status === 409 && err.data?.code === "BUNDLE_ALREADY_CLAIMED") {
        setClaimNotice({
          type: "error",
          text: `Someone just claimed this. Other ${err.data.itemType} bundles are listed below.`,
        });
        setAlternatives(err.data.alternatives ?? err.alternatives ?? []);
        bundlesPoll.refetch();
      } else {
        setAlternatives([]);
        setClaimNotice({ type: "error", text: err.message });
      }
    }
  }

  async function handleRelease(bundleId) {
    try {
      await api.releaseBundle(bundleId);
      setClaimNotice({ type: "ok", text: "Bundle released." });
      pickupsPoll.refetch();
      bundlesPoll.refetch();
    } catch (err) {
      setClaimNotice({ type: "error", text: err.message || "Release failed." });
    }
  }

  async function handleAdvanceStatus(bundle) {
    const next = bundle.status === "CLAIMED" ? "PICKED_UP" : "DELIVERED";
    try {
      await api.updateBundleStatus(bundle.bundleId, next);
      setClaimNotice({ type: "ok", text: `Bundle marked ${next.replace(/_/g, " ").toLowerCase()}.` });
      pickupsPoll.refetch();
    } catch (err) {
      setClaimNotice({ type: "error", text: err.message || "Status update failed." });
    }
  }

  async function handleContinue(bundle) {
    try {
      await api.acknowledgeBundle(bundle.bundleId, { volunteerId: session.id });
      pickupsPoll.refetch();
    } catch (err) {
      setClaimNotice({ type: "error", text: err.message });
    }
  }

  async function handleRedirect(bundle) {
    const targetRequestId = redirectRequestByBundle[bundle.bundleId];
    if (!targetRequestId) {
      setClaimNotice({ type: "error", text: "Select a target request to redirect this bundle to." });
      return;
    }
    try {
      await api.redirectBundle(bundle.bundleId, { targetRequestId, volunteerId: session.id });
      setClaimNotice({ type: "ok", text: "Bundle successfully redirected." });
      pickupsPoll.refetch();
      requestsPoll.refetch();
      bundlesPoll.refetch();
    } catch (err) {
      setClaimNotice({ type: "error", text: err.message || "Redirect failed." });
    }
  }

  return (
    <div className="page">
      <h1>Volunteer — {session.name}</h1>

      {claimNotice && (
        <div
          className={claimNotice.type === "error" ? "error-banner" : "card"}
          style={
            claimNotice.type === "ok"
              ? { background: "#dcfce7", color: "#166534", borderColor: "#86efac", padding: "10px 14px" }
              : undefined
          }
        >
          {claimNotice.text}
        </div>
      )}

      {alternatives.length > 0 && (
        <div
          style={{
            background: "#fffbeb",
            border: "1px solid #f59e0b",
            borderRadius: "8px",
            padding: "0.75rem 1rem",
            marginBottom: "1rem",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>Similar available bundles:</strong>
            <button className="btn-secondary" onClick={() => setAlternatives([])}>
              Dismiss
            </button>
          </div>
          <ul style={{ margin: "0.5rem 0 0", paddingLeft: "1.25rem" }}>
            {alternatives.map((alt) => (
              <li key={alt.bundleId}>
                <strong>{alt.itemType}</strong> × {alt.quantity} @{" "}
                {places.find((p) => p.placeId === alt.collectionPointId)?.name || alt.collectionPointId}
              </li>
            ))}
          </ul>
        </div>
      )}

      <section className="card">
        <h2 className="section-title">My pickups</h2>
        {pickupsPoll.loading && !pickupsPoll.data ? (
          <div className="loading-state">
            <span className="spinner" /> Loading pickups...
          </div>
        ) : myPickups.length === 0 ? (
          <p className="empty-state">No active pickups.</p>
        ) : null}
        {myPickups.map((b) => {
          const eligibleRequests = requestsList.filter((r) => {
            if (r.requestId === b.requestId) return false;
            if (r.itemType !== b.itemType) return false;
            if (r.status !== "OPEN" && r.status !== "PARTIALLY_FULFILLED") return false;
            const remaining = Number(r.qtyNeeded) - Number(r.qtyCommitted ?? 0);
            return remaining >= Number(b.quantity);
          });

          return (
            <div
              key={b.bundleId}
              style={{
                border: b.needsReview ? "2px solid #d97706" : "1px solid #eee",
                padding: "0.75rem",
                marginBottom: "0.75rem",
                borderRadius: "8px",
                background: b.needsReview ? "#fffbeb" : "#f9fafb",
              }}
            >
              {b.needsReview && (
                <div style={{ background: "#fef3c7", padding: "0.5rem", marginBottom: "0.5rem", borderRadius: "4px" }}>
                  <strong>This request changed.</strong> Decide: Continue, Redirect, or Release.
                </div>
              )}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                <span>
                  <strong>{b.itemType}</strong> × {b.quantity}
                </span>
                <StatusBadge status={b.status} />
              </div>
              <div style={{ marginTop: "0.5rem", display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
                {["CLAIMED", "PICKED_UP"].includes(b.status) && (
                  <button className="btn" onClick={() => handleAdvanceStatus(b)}>
                    Mark {b.status === "CLAIMED" ? "picked up" : "delivered"}
                  </button>
                )}
                {b.status === "CLAIMED" && (
                  <button className="btn-secondary" onClick={() => handleRelease(b.bundleId)}>
                    Release
                  </button>
                )}
                {b.needsReview && (
                  <>
                    <button
                      className="btn"
                      onClick={() => handleContinue(b)}
                      style={{ background: "#16a34a" }}
                    >
                      Continue
                    </button>
                    <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginTop: "0.5rem", width: "100%" }}>
                      <select
                        className="select"
                        value={redirectRequestByBundle[b.bundleId] ?? ""}
                        onChange={(e) =>
                          setRedirectRequestByBundle({ ...redirectRequestByBundle, [b.bundleId]: e.target.value })
                        }
                      >
                        <option value="">Select request to redirect...</option>
                        {eligibleRequests.map((r) => {
                          const shelter = places.find((p) => p.placeId === r.shelterId);
                          const shelterName = shelter ? shelter.name : r.shelterId;
                          return (
                            <option key={r.requestId} value={r.requestId}>
                              {r.itemType} — {r.qtyCommitted ?? 0}/{r.qtyNeeded} — {shelterName} ({r.urgency})
                            </option>
                          );
                        })}
                      </select>
                      <button
                        className="btn-secondary"
                        onClick={() => handleRedirect(b)}
                        disabled={eligibleRequests.length === 0 || !redirectRequestByBundle[b.bundleId]}
                      >
                        Redirect
                      </button>
                    </div>
                    {eligibleRequests.length === 0 && (
                      <p style={{ fontSize: "0.85rem", color: "#6b7280", margin: "2px 0 0" }}>
                        No other open matching requests available.
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </section>

      <section className="card">
        <h2 className="section-title">Available bundles</h2>
        {bundlesPoll.loading && !bundlesPoll.data ? (
          <div className="loading-state">
            <span className="spinner" /> Loading bundles...
          </div>
        ) : available.length === 0 ? (
          <p className="empty-state">No available bundles right now.</p>
        ) : (
          available.map((b) => (
            <div key={b.bundleId} className="list-item" style={{ marginBottom: "0.5rem" }}>
              <div style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span>
                  <strong>{b.itemType}</strong> × {b.quantity} @{" "}
                  {places.find((p) => p.placeId === b.collectionPointId)?.name || b.collectionPointId}
                </span>
                <StatusBadge status={b.status} />
              </div>
              <div style={{ display: "flex", gap: "0.5rem", width: "100%" }}>
                <select
                  className="select"
                  value={selectedRequestByBundle[b.bundleId] ?? ""}
                  onChange={(e) =>
                    setSelectedRequestByBundle({ ...selectedRequestByBundle, [b.bundleId]: e.target.value })
                  }
                >
                  <option value="">Claim for request...</option>
                  {requestsList
                    .filter((r) => r.itemType === b.itemType && (r.status === "OPEN" || r.status === "PARTIALLY_FULFILLED"))
                    .map((r) => {
                      const shelter = places.find((p) => p.placeId === r.shelterId);
                      const shelterName = shelter ? shelter.name : r.shelterId;
                      return (
                        <option key={r.requestId} value={r.requestId}>
                          {r.itemType} needed: {Number(r.qtyNeeded) - Number(r.qtyCommitted ?? 0)} more at {shelterName} ({r.urgency})
                        </option>
                      );
                    })}
                </select>
                <button className="btn" onClick={() => handleClaim(b)}>
                  Claim
                </button>
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
