const BASE_URL = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") || "/api";

function getAuthHeader() {
  const token = localStorage.getItem("blanketrun_id_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function request(path, { method = "GET", body, params } = {}) {
  const isLocal = BASE_URL === "/api";
  const url = new URL(BASE_URL + path, isLocal ? window.location.origin : undefined);

  if (params) {
    Object.entries(params).forEach(([k, v]) => v != null && url.searchParams.set(k, v));
  }

  const res = await fetch(url.toString(), {
    method,
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeader(),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 409) {
        return { ok: false, status: 409, error: data.error, alternatives: data.alternatives, data };
    }
    const error = new Error(data.error || `Request failed (${res.status})`);
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return { ok: true, data };
}

function dedupePlaces(places, type) {
  const filtered = type ? places.filter((p) => p.type === type) : places;
  const byKey = new Map();
  for (const place of filtered) {
    const nameKey = (place.name || "").trim().toLowerCase();
    const key = `${place.type || ""}:${nameKey}`;
    const existing = byKey.get(key);
    const isCanonical = /^(cp|sh)_/.test(place.placeId || "");
    const existingCanonical = /^(cp|sh)_/.test(existing?.placeId || "");
    if (!existing || (isCanonical && !existingCanonical)) {
      byKey.set(key, place);
    }
  }
  return Array.from(byKey.values());
}

export const api = {
  getBundles: async (collectionPointId) => {
    const res = await request("/bundles", { params: { collectionPointId } });
    return res.ok ? (res.data.bundles || []) : (Array.isArray(res.data) ? res.data : []);
  },
  listBundles: async (collectionPointId) => {
    const res = await request("/bundles", { params: { collectionPointId } });
    return res.ok ? (res.data.bundles || []) : (Array.isArray(res.data) ? res.data : []);
  },
  addBundle: async (body) => {
    const res = await request("/bundles", { method: "POST", body });
    return res.ok ? (res.data.bundle ?? res.data) : res;
  },
  createBundle: async (body) => {
    const res = await request("/bundles", { method: "POST", body });
    return res.ok ? (res.data.bundle ?? res.data) : res;
  },
  claimBundle: (bundleId, body) => request(`/bundles/${bundleId}/claim`, { method: "POST", body }),
  releaseBundle: (bundleId) => request(`/bundles/${bundleId}/release`, { method: "POST" }),
  updateBundleStatus: (bundleId, status) =>
    request(`/bundles/${bundleId}/status`, { method: "POST", body: { status } }),
  acknowledgeBundle: (bundleId, body) =>
    request(`/bundles/${bundleId}/acknowledge`, { method: "POST", body }),
  redirectBundle: (bundleId, body) =>
    request(`/bundles/${bundleId}/redirect`, { method: "POST", body }),
  myPickups: async (volunteerId) => {
    const res = await request("/me/pickups", { params: { volunteerId } });
    return res.ok ? (res.data.pickups || []) : (Array.isArray(res.data) ? res.data : []);
  },
  getRequests: async (shelterId) => {
    const res = await request("/requests", { params: { shelterId } });
    return res.ok ? (res.data.requests || []) : (Array.isArray(res.data) ? res.data : []);
  },
  listRequests: async (shelterId) => {
    const res = await request("/requests", { params: { shelterId } });
    return res.ok ? (res.data.requests || []) : (Array.isArray(res.data) ? res.data : []);
  },
  createRequest: async (body) => {
    const res = await request("/requests", { method: "POST", body });
    return res.ok ? (res.data.request ?? res.data) : res;
  },
  updateRequest: async (requestId, body) => {
    const res = await request(`/requests/${requestId}`, { method: "PUT", body });
    return res.ok ? (res.data.request ?? res.data) : res;
  },
  getPlaces: async (type) => {
    const res = await request("/places");
    const places = res.ok ? (res.data.places || []) : (Array.isArray(res.data) ? res.data : []);
    return dedupePlaces(places, type);
  },
  listPlaces: async (type) => {
    const res = await request("/places");
    const places = res.ok ? (res.data.places || []) : (Array.isArray(res.data) ? res.data : []);
    return dedupePlaces(places, type);
  },
};
