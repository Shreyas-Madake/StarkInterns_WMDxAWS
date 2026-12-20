import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { usePolling } from "../hooks/usePolling";
import "./VolunteerView.css";

const formatStatus = (status = "") =>
  String(status)
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());

const getId = (item) => item?.bundleId || item?.id;
const getRequestId = (request) => request?.requestId || request?.id;
const getRemaining = (request) =>
  Math.max(
    0,
    Number(request?.qtyNeeded ?? request?.quantityNeeded ?? request?.quantity ?? 0) -
      Number(request?.qtyCommitted ?? 0)
  );

const unwrapList = (data, key) => {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.[key])) return data[key];
  return [];
};

function StatusBadge({ status }) {
  return (
    <span className={`vr-status vr-status--${String(status || "default").toLowerCase()}`}>
      {formatStatus(status || "Available")}
    </span>
  );
}

function EmptyState({ icon = "📦", title, description }) {
  return (
    <div className="vr-empty">
      <span className="vr-empty__icon">{icon}</span>
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  );
}

function ErrorState({ message, onRetry }) {
  return (
    <div className="vr-error">
      <div>
        <strong>We couldn't load this information</strong>
        <p>{message || "Please try again."}</p>
      </div>
      <button className="vr-button vr-button--light" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

// The shared API client returns a result object for HTTP 409 instead of
// throwing. Convert unsuccessful results into errors so the UI never reports
// a failed claim/action as successful.
function ensureRequestSucceeded(result) {
  if (result?.ok === false || result?.status === 409) {
    const error = new Error(
      result.error || result.data?.error || "The request could not be completed."
    );
    error.status = result.status;
    error.data = result.data || result;
    throw error;
  }
  return result;
}

export default function VolunteerView({ session }) {
  const bundlesPoll = usePolling(() => api.listBundles());
  const requestsPoll = usePolling(() => api.listRequests());
  const pickupsPoll = usePolling(() => api.myPickups(session?.id));

  const [search, setSearch] = useState("");
  const [itemFilter, setItemFilter] = useState("ALL");
  const [pickupFilter, setPickupFilter] = useState("ALL");
  const [sort, setSort] = useState("DEFAULT");
  const [selectedRequest, setSelectedRequest] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState("");
  const [places, setPlaces] = useState([]);

  useEffect(() => {
    let active = true;
    api
      .getPlaces()
      .then((result) => {
        if (active) setPlaces(Array.isArray(result) ? result : []);
      })
      .catch(() => {
        if (active) setPlaces([]);
      });

    return () => {
      active = false;
    };
  }, []);

  const bundles = unwrapList(bundlesPoll.data, "bundles");
  const requests = unwrapList(requestsPoll.data, "requests");
  const pickups = unwrapList(pickupsPoll.data, "pickups");

  const placeName = (placeId) =>
    places.find((place) => place.placeId === placeId)?.name || placeId || "To be confirmed";

  const available = useMemo(
    () => bundles.filter((bundle) => String(bundle.status).toUpperCase() === "AVAILABLE"),
    [bundles]
  );

  const openRequests = useMemo(
    () =>
      requests.filter((request) => {
        const status = String(request.status || "").toUpperCase();
        return (
          !["FULFILLED", "CANCELLED", "CLOSED"].includes(status) &&
          getRemaining(request) > 0
        );
      }),
    [requests]
  );

  const filteredBundles = useMemo(() => {
    let list = available.filter((bundle) => {
      const collectionPoint = placeName(bundle.collectionPointId);
      const text =
        `${bundle.itemType || ""} ${bundle.collectionPointName || ""} ${collectionPoint} ${bundle.collectionPointId || ""}`.toLowerCase();

      return (
        text.includes(search.toLowerCase()) &&
        (itemFilter === "ALL" || String(bundle.itemType).toUpperCase() === itemFilter)
      );
    });

    if (sort === "LOW") {
      list = [...list].sort((a, b) => Number(a.quantity) - Number(b.quantity));
    }
    if (sort === "HIGH") {
      list = [...list].sort((a, b) => Number(b.quantity) - Number(a.quantity));
    }
    return list;
  }, [available, search, itemFilter, sort, places]);

  const filteredPickups = pickups.filter((pickup) => {
    const status = String(pickup.status || "").toUpperCase();
    if (pickupFilter === "ACTIVE") return status !== "DELIVERED";
    if (pickupFilter === "DELIVERED") return status === "DELIVERED";
    return true;
  });

  async function refreshAll() {
    await Promise.all([
      bundlesPoll.refetch(),
      requestsPoll.refetch(),
      pickupsPoll.refetch(),
    ]);
  }

  async function runAction(id, action, successMessage) {
    setBusyId(id);
    setError("");
    setNotice(null);

    try {
      const result = await action();
      ensureRequestSucceeded(result);
      setNotice(successMessage);
      await refreshAll();
    } catch (actionError) {
      setError(
        actionError.status === 409
          ? "This bundle or shelter request has just changed. The latest information has been refreshed; please try again."
          : actionError.message || "The action couldn't be completed."
      );
      await refreshAll();
    } finally {
      setBusyId(null);
    }
  }

  function claim(bundle) {
    const id = getId(bundle);
    const requestId = selectedRequest[id];

    if (!requestId) {
      setError("Choose a matching shelter request before claiming.");
      return;
    }

    runAction(
      id,
      () => api.claimBundle(id, { requestId, volunteerId: session?.id }),
      "Bundle claimed successfully. It has been added to My Pickups."
    );
  }

  function release(bundle) {
    const id = getId(bundle);
    if (!window.confirm("Release this bundle? It will become available to other volunteers.")) {
      return;
    }
    runAction(id, () => api.releaseBundle(id), "Bundle released and made available again.");
  }

  function advance(bundle) {
    const id = getId(bundle);
    const currentStatus = String(bundle.status || "").toUpperCase();
    const next = currentStatus === "CLAIMED" ? "PICKED_UP" : "DELIVERED";

    if (!window.confirm(`Mark this pickup as ${formatStatus(next)}?`)) return;

    runAction(
      id,
      () => api.updateBundleStatus(id, next),
      `Pickup marked ${formatStatus(next)}.`
    );
  }

  function acknowledge(bundle) {
    const id = getId(bundle);
    runAction(
      id,
      () => api.acknowledgeBundle(id, { volunteerId: session?.id }),
      "Change acknowledged. You can continue with this pickup."
    );
  }

  function redirect(bundle) {
    const id = getId(bundle);
    const targetRequestId = selectedRequest[`redirect-${id}`];

    if (!targetRequestId) {
      setError("Choose another eligible shelter request first.");
      return;
    }

    runAction(
      id,
      () => api.redirectBundle(id, { targetRequestId, volunteerId: session?.id }),
      "Pickup redirected to the selected shelter."
    );
  }

  const loading = bundlesPoll.loading || requestsPoll.loading || pickupsPoll.loading;
  const firstError = bundlesPoll.error || requestsPoll.error || pickupsPoll.error;

  return (
    <div className="volunteer-portal">
      <header className="vr-topbar">
        <div className="vr-brand">
          <div className="vr-brand__mark">❄</div>
          <div>
            <div className="vr-brand__name">Blanket Run</div>
            <div className="vr-brand__tagline">WARMTH IN EVERY DELIVERY</div>
          </div>
        </div>
        <div className="vr-topbar__right">
          <span className="vr-live"><i /> Live dashboard</span>
          <div className="vr-user">
            <span className="vr-user__avatar">
              {(session?.name || "V").charAt(0).toUpperCase()}
            </span>
            <div>
              <small>Volunteer</small>
              <strong>{session?.name || "Volunteer"}</strong>
            </div>
          </div>
        </div>
      </header>

      <main className="vr-main">
        <section className="vr-welcome">
          <div>
            <p className="vr-eyebrow">VOLUNTEER WORKSPACE</p>
            <h1>Good to see you, {session?.name || "Volunteer"}.</h1>
            <p>Help move essential supplies to the people who need them.</p>
          </div>
          <button className="vr-button vr-button--dark" onClick={refreshAll}>
            ↻ Refresh data
          </button>
        </section>

        {notice && (
          <div className="vr-notice">
            ✓ {notice}
            <button onClick={() => setNotice(null)} aria-label="Dismiss notice">×</button>
          </div>
        )}
        {error && (
          <div className="vr-alert">
            {error}
            <button onClick={() => setError("")} aria-label="Dismiss error">×</button>
          </div>
        )}
        {firstError && <ErrorState message={String(firstError)} onRetry={refreshAll} />}

        <section className="vr-stats">
          <article className="vr-stat">
            <span>AVAILABLE BUNDLES</span>
            <strong>{available.length}</strong>
            <small>Ready for collection</small>
          </article>
          <article className="vr-stat">
            <span>MY PICKUPS</span>
            <strong>{pickups.filter((pickup) => pickup.status !== "DELIVERED").length}</strong>
            <small>Active assignments</small>
          </article>
          <article className="vr-stat">
            <span>DELIVERED</span>
            <strong>{pickups.filter((pickup) => pickup.status === "DELIVERED").length}</strong>
            <small>Completed pickups</small>
          </article>
        </section>

        <section className="vr-section">
          <div className="vr-section__heading">
            <div>
              <p className="vr-eyebrow">FIND A PICKUP</p>
              <h2>Available bundles</h2>
              <p>Choose a bundle and match it with an open shelter request.</p>
            </div>
            <span className="vr-count">{filteredBundles.length} available</span>
          </div>

          <div className="vr-toolbar">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search item or collection point…"
            />
            <select value={itemFilter} onChange={(event) => setItemFilter(event.target.value)}>
              <option value="ALL">All item types</option>
              <option value="BLANKET">Blankets</option>
              <option value="CLOTHES">Clothes</option>
              <option value="FOOD">Food</option>
              <option value="OTHER">Other</option>
            </select>
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="DEFAULT">Default order</option>
              <option value="LOW">Quantity: low to high</option>
              <option value="HIGH">Quantity: high to low</option>
            </select>
          </div>

          {loading && !bundlesPoll.data ? (
            <div className="vr-loading">Loading available bundles…</div>
          ) : filteredBundles.length === 0 ? (
            <EmptyState
              title="No matching bundles"
              description="Try changing your search or filters. Check back soon for new donations."
            />
          ) : (
            <div className="vr-grid">
              {filteredBundles.map((bundle, index) => {
                const id = getId(bundle);
                const matches = openRequests.filter(
                  (request) =>
                    String(request.itemType).toUpperCase() ===
                      String(bundle.itemType).toUpperCase() &&
                    getRequestId(request) !== bundle.requestId
                );

                return (
                  <article className="vr-card" key={id || index}>
                    <div className="vr-card__top">
                      <span className="vr-item-icon">📦</span>
                      <StatusBadge status="AVAILABLE" />
                    </div>
                    <h3>{formatStatus(bundle.itemType || "Supply bundle")}</h3>
                    <p className="vr-card__muted">
                      Collection point:{" "}
                      {bundle.collectionPointName || placeName(bundle.collectionPointId)}
                    </p>
                    <div className="vr-quantity">
                      <strong>{bundle.quantity ?? "—"}</strong>
                      <span>units available</span>
                    </div>
                    <label className="vr-field">
                      Shelter request
                      <select
                        value={selectedRequest[id] || ""}
                        onChange={(event) =>
                          setSelectedRequest((old) => ({ ...old, [id]: event.target.value }))
                        }
                      >
                        <option value="">Select matching request</option>
                        {matches.map((request, requestIndex) => (
                          <option
                            key={getRequestId(request) || requestIndex}
                            value={getRequestId(request)}
                          >
                            {placeName(request.shelterId)} ·{" "}
                            {getRemaining(request)} needed
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="vr-button vr-button--primary vr-button--full"
                      disabled={busyId === id || !matches.length}
                      onClick={() => claim(bundle)}
                    >
                      {busyId === id
                        ? "Processing…"
                        : matches.length
                          ? "Claim bundle"
                          : "No matching requests"}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="vr-section">
          <div className="vr-section__heading">
            <div>
              <p className="vr-eyebrow">YOUR ASSIGNMENTS</p>
              <h2>My pickups</h2>
              <p>Track collection and delivery progress.</p>
            </div>
          </div>

          <div className="vr-tabs">
            {[
              ["ALL", "All pickups"],
              ["ACTIVE", "Active"],
              ["DELIVERED", "Delivered"],
            ].map(([value, label]) => (
              <button
                key={value}
                className={pickupFilter === value ? "is-active" : ""}
                onClick={() => setPickupFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredPickups.length === 0 ? (
            <EmptyState
              icon="🧤"
              title="No pickups here yet"
              description="Claim an available bundle to see your assignments here."
            />
          ) : (
            <div className="vr-pickup-list">
              {filteredPickups.map((pickup, index) => {
                const id = getId(pickup);
                const needsReview = Boolean(pickup.needsReview);
                const candidates = openRequests.filter((request) => {
                  const status = String(request.status || "").toUpperCase();
                  return (
                    getRequestId(request) !== pickup.requestId &&
                    String(request.itemType).toUpperCase() ===
                      String(pickup.itemType).toUpperCase() &&
                    ["OPEN", "PARTIALLY_FULFILLED"].includes(status) &&
                    getRemaining(request) >= Number(pickup.quantity)
                  );
                });

                return (
                  <article className="vr-pickup" key={id || index}>
                    <div className="vr-pickup__main">
                      <div className="vr-item-icon">🧤</div>
                      <div>
                        <h3>{formatStatus(pickup.itemType || "Supply bundle")}</h3>
                        <p>
                          {pickup.quantity ?? "—"} units ·{" "}
                          {pickup.collectionPointName || placeName(pickup.collectionPointId)}
                        </p>
                        <small>Request: {pickup.requestId || "Not specified"}</small>
                      </div>
                    </div>

                    <div className="vr-pickup__actions">
                      <StatusBadge status={pickup.status} />

                      {needsReview && (
                        <div className="vr-review">
                          <strong>Request changed</strong>
                          <p>
                            The shelter updated its requirements. Choose how to proceed.
                          </p>
                          <button
                            className="vr-button vr-button--light"
                            disabled={busyId === id}
                            onClick={() => acknowledge(pickup)}
                          >
                            Continue with pickup
                          </button>
                          <div className="vr-redirect">
                            <select
                              value={selectedRequest[`redirect-${id}`] || ""}
                              onChange={(event) =>
                                setSelectedRequest((old) => ({
                                  ...old,
                                  [`redirect-${id}`]: event.target.value,
                                }))
                              }
                            >
                              <option value="">Choose another shelter</option>
                              {candidates.map((request, requestIndex) => (
                                <option
                                  key={getRequestId(request) || requestIndex}
                                  value={getRequestId(request)}
                                >
                                  {formatStatus(request.itemType)} —{" "}
                                  {request.qtyCommitted ?? 0}/{request.qtyNeeded} —{" "}
                                  {placeName(request.shelterId)}
                                  {request.urgency ? ` (${request.urgency})` : ""}
                                </option>
                              ))}
                            </select>
                            <button
                              className="vr-button vr-button--light"
                              disabled={busyId === id || !candidates.length}
                              onClick={() => redirect(pickup)}
                            >
                              Redirect
                            </button>
                          </div>
                          {candidates.length === 0 && (
                            <small>No other open matching requests have enough remaining capacity.</small>
                          )}
                        </div>
                      )}

                      {!needsReview && pickup.status === "CLAIMED" && (
                        <>
                          <button
                            className="vr-button vr-button--primary"
                            disabled={busyId === id}
                            onClick={() => advance(pickup)}
                          >
                            Mark picked up
                          </button>
                          <button
                            className="vr-link-button"
                            disabled={busyId === id}
                            onClick={() => release(pickup)}
                          >
                            Release
                          </button>
                        </>
                      )}

                      {!needsReview && pickup.status === "PICKED_UP" && (
                        <button
                          className="vr-button vr-button--primary"
                          disabled={busyId === id}
                          onClick={() => advance(pickup)}
                        >
                          Mark delivered
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <footer className="vr-footer">
          Every pickup brings warmth a little closer. Thank you for volunteering.
        </footer>
      </main>
    </div>
  );
}
