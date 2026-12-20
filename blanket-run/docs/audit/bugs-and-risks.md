# Bugs & Integration Risks

> **Source:** Cross-referenced from the `StarkInterns_WMDxAWS-main (2).zip` audit markdown **and** verified directly against the current repository source files.  
> **Status legend:** `Confirmed Bug` · `Risk / Verify at Runtime` · `Verified OK`

---

## Summary Table

| # | Area | Severity | Status | Primary Files |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `409 Conflict` swallowed by `client.js`, breaking `VolunteerView` race-loss UI | **Critical** | Confirmed Bug | `frontend/src/api/client.js`, `frontend/src/pages/VolunteerView.jsx` |
| 2 | Missing `RequestsTable` IAM policy on `ReleaseBundleFn` | **Critical** | Confirmed Bug | `backend/template.yaml`, `backend/src/handlers/bundleActions.mjs` |
| 3 | `updateRequest()` drops `flaggedBundleIds` in API client | **High** | Confirmed Bug | `frontend/src/api/client.js`, `frontend/src/pages/ShelterView.jsx` |
| 4 | Release/redirect rollback leaves `oldRequest.status` stale & lacks lower-bound guard | **High** | Confirmed Bug | `backend/src/handlers/bundleActions.mjs` |
| 5 | `claimBundle.mjs` computes `newStatus` from stale read & applies `Scan` `Limit: 5` before filter | **Medium** | Confirmed Bug | `backend/src/handlers/claimBundle.mjs` |
| 6 | Mid-route edit ignores over-commit delta & `updateStatus` silently clears `needsReview` | **Medium** | Confirmed Bug | `backend/src/lib/needsChange.mjs`, `backend/src/handlers/requests.mjs`, `backend/src/handlers/bundleActions.mjs` |
| 7 | API Gateway has no Cognito JWT authorizer; handlers trust body/query `volunteerId` | **Medium** | Risk / Verify at Runtime | `backend/template.yaml`, `frontend/src/App.jsx` |
| 8 | CORS header mismatch between `template.yaml` and `http.mjs` | **Medium** | Risk / Verify at Runtime | `backend/template.yaml`, `backend/src/lib/http.mjs` |
| 9 | New Amplify frontend dependencies need clean `npm ci && npm run build` check | **Low–Med** | Risk / Verify at Runtime | `frontend/package.json`, `frontend/package-lock.json` |

---

## 1. Frontend ↔ Backend API Contract & `409` Handling

- **Audit check:** Verify every endpoint path, HTTP method, body key, and response field called by `frontend/src/api/client.js` matches `backend/template.yaml` and Lambda handlers (`POST /bundles/{id}/claim`, `/release`, `/status`, `/acknowledge`, `/redirect`, `GET /me/pickups`).
- **Confirmed Bug #1 (`409` never reaches `catch`):**
  - `frontend/src/api/client.js` (lines 27–29) **returns** `{ ok: false, status: 409, error, alternatives, data }` on HTTP `409` instead of throwing an error.
  - `frontend/src/pages/VolunteerView.jsx` (`handleClaim`, lines 32–47) expects `api.claimBundle(...)` to **throw** on `409` (`catch (err) { if (err.status === 409 && err.data?.code === "BUNDLE_ALREADY_CLAIMED") ... }`).
  - **Impact:** A volunteer who loses the double-claim race sees the **green success message** (`"Claimed ..."`) instead of the conflict message and similar bundles.
  - **Fix:** Either throw the error on `409` (with `err.status = 409`, `err.data = data`, `err.alternatives = data.alternatives`) or check `if (!res.ok)` inside `handleClaim` and display `res.alternatives`.
- **Confirmed Bug #3 (`flaggedBundleIds` stripped):**
  - `frontend/src/api/client.js` (`updateRequest`, lines 79–82) returns `res.data.request ?? res.data`.
  - `frontend/src/pages/ShelterView.jsx` (`handleQtyEdit`, line 46) checks `res.flaggedBundleIds?.length`.
  - **Impact:** Shelters never see the confirmation `"Updated. X in-flight pickup(s) flagged for review."` even when the backend flags bundles.
  - **Fix:** Return `res.data` from `updateRequest` (or explicitly preserve `flaggedBundleIds`).
- **Verified OK:** Endpoint paths and methods in `client.js` match `template.yaml` routes (`/bundles`, `/bundles/{id}/claim`, `/bundles/{id}/release`, `/bundles/{id}/status`, `/bundles/{id}/acknowledge`, `/bundles/{id}/redirect`, `/me/pickups`, `/requests`, `/requests/{id}`, `/places`).

---

## 2. Double-Claim Transaction Edge Cases (`claimBundle.mjs`)

- **Audit check:** Transaction atomically checks both `bundle.status == AVAILABLE` and `qtyCommitted + qty <= qtyNeeded`, returns HTTP `409` (not `500`) on `TransactionCanceledException`, and returns similar available bundles.
- **Verified OK:**
  - `backend/src/handlers/claimBundle.mjs` uses one `TransactWriteItemsCommand` conditioning on `attribute_exists(bundleId) AND #status = :available` and `attribute_exists(requestId) AND qtyCommitted <= :maxAllowed AND #status <> :cancelled`.
  - Returns HTTP `201` on win and HTTP `409` on `TransactionCanceledException` (differentiating `BUNDLE_ALREADY_CLAIMED` vs `REQUEST_OVER_COMMITTED`).
- **Confirmed Bug #5a (Stale `newStatus` calculation):**
  - `:newStatus` (`FULFILLED` vs `PARTIALLY_FULFILLED`) is computed from the pre-read `request.qtyCommitted` before the transaction commits. If two different bundles claim against the same request concurrently, both pass `qtyCommitted <= maxAllowed` if they both fit, yet the request status could be written incorrectly as `PARTIALLY_FULFILLED`.
- **Confirmed Bug #5b (`Scan` `Limit: 5` applied before `FilterExpression`):**
  - When returning `alternatives` on `BUNDLE_ALREADY_CLAIMED`, `ScanCommand` sets `Limit: 5` alongside `FilterExpression`. DynamoDB evaluates `Limit` **before** filtering, so it can return **0 alternatives** even when matching `AVAILABLE` bundles exist later in the table.
  - **Fix:** Remove `Limit: 5` (acceptable for a small hackathon table) or filter/slice to 5 items in JS after reading.

---

## 3. Release & Redirect Rollback Accuracy (`bundleActions.mjs` & `template.yaml`)

- **Audit check:** Releasing or redirecting a bundle atomically updates `qtyCommitted` on old and new requests without negative counts or orphaned states, and invalid state transitions return `400`/`409`.
- **Confirmed Bug #2 (Missing IAM permission — runtime `AccessDeniedException`):**
  - `release` in `backend/src/handlers/bundleActions.mjs` (lines 31–54) executes a `TransactWriteItemsCommand` that updates **both** `TABLES.BUNDLES` and `TABLES.REQUESTS`.
  - `ReleaseBundleFn` in `backend/template.yaml` (lines 80–94) only has `DynamoDBCrudPolicy: { TableName: !Ref BundlesTable }` and **omits `RequestsTable`**.
  - **Impact:** Releasing a claim fails at runtime in AWS with `AccessDeniedException`.
  - **Fix:** Add `- DynamoDBCrudPolicy: { TableName: !Ref RequestsTable }` under `ReleaseBundleFn.Properties.Policies`.
- **Confirmed Bug #4 (Missing lower-bound check & stale `status` on old request):**
  - Both `release` and `redirect` decrement `qtyCommitted = if_not_exists(qtyCommitted, :zero) - :qty` without asserting `qtyCommitted >= :qty` (risk of negative values if out of sync).
  - Neither `release` nor `redirect` re-evaluates `oldRequest.status`. If a request was `FULFILLED` and a volunteer releases/redirects a bundle away from it, it remains stuck at `FULFILLED` and blocks future claims or redirects back into it.
  - Also note: `redirect` updates `targetRequest` using `qtyCommitted = :newQty` (absolute value computed from pre-read) instead of an atomic increment `qtyCommitted + :qty`.
- **Verified OK:** Invalid transitions (`AVAILABLE` → `DELIVERED`, releasing non-`CLAIMED` bundles, redirecting non-`CLAIMED`/`PICKED_UP` bundles, mismatched `itemType`) return `400` or `409`.

---

## 4. Mid-Route Needs-Change Flagging (`requests.mjs`, `needsChange.mjs`, `VolunteerView.jsx`)

- **Audit check:** Request edits increment `version`, query in-flight `CLAIMED`/`PICKED_UP` bundles via the `byRequest` GSI, set `needsReview = true`, surface over-committed deltas if `qtyNeeded < qtyCommitted`, and clear the banner after **Continue**, **Redirect**, or **Release**.
- **Verified OK:**
  - `requests.mjs:update` increments `version` with optimistic locking (`ConditionExpression: "version = :expectedVersion"`), then calls `flagAffectedBundles`.
  - `needsChange.mjs` queries the `byRequest` GSI for `CLAIMED`/`PICKED_UP` bundles and sets `needsReview = true`.
  - **Continue** (`acknowledge`), **Redirect** (`redirect`), and **Release** (`release`) all clear/remove `needsReview`.
- **Confirmed Bug #6a (Over-commit delta not surfaced):**
  - `needsChange.mjs` receives `updatedRequest` but ignores it — it never flags or stores an over-committed delta when `qtyNeeded < qtyCommitted`. `requests.mjs:update` also does not recalculate request `status` when `qtyNeeded` changes.
  - `CoordinatorView.jsx` has no over-commit warning banner for reassigning extra committed items (plan section 4.4).
- **Confirmed Bug #6b (`updateStatus` silently clears `needsReview`):**
  - `bundleActions.mjs:updateStatus` always sets `needsReview = false` when marking `PICKED_UP` or `DELIVERED`, even if the volunteer never acknowledged or redirected the changed request. Confirm whether this is intentional.

---

## 5. Auth, CORS & Environment Variables

- **Audit check:** Verify CORS config in `http.mjs` and `template.yaml`, `OPTIONS` handling, and `VITE_` env var consistency in `frontend/.env.example`.
- **Verified OK:**
  - `frontend/.env.example` documents `VITE_API_BASE_URL`, matching `import.meta.env.VITE_API_BASE_URL` in `frontend/src/api/client.js` (which strips any trailing slash via `.replace(/\/$/, "")`).
- **CORS Mismatch (Verify in browser):**
  - `backend/template.yaml` configures `AllowOrigins: ["https://starkinterns-wmdxaws.amplify.app", "http://localhost:5173", "http://localhost:3000"]` with `AllowCredentials: true`.
  - `backend/src/lib/http.mjs` returns `Access-Control-Allow-Origin: "*"` (and capitalized `Allow-Headers`), which conflicts with `AllowCredentials: true` if credentials are ever enabled in `fetch`. Align both to use the exact Amplify/localhost origin or remove `AllowCredentials: true`.
- **Auth Authorizer Gap (Verify security posture):**
  - `frontend/src/App.jsx` integrates Amazon Cognito (`withAuthenticator` + `fetchAuthSession`) with hardcoded fallback `userPoolId` and `userPoolClientId`, and stores the ID token in `localStorage`.
  - However, `backend/template.yaml` does **not** define a Cognito JWT authorizer on API Gateway, so `event.requestContext?.authorizer?.jwt?.claims?.sub` is always undefined and handlers fall back to body/query `volunteerId`. Acceptable for the hackathon demo if documented, though not hardened for production.

---

## 6. Frontend Build Compatibility (New Amplify Dependencies)

- **Audit check:** `frontend/package.json` and `frontend/package-lock.json` grew substantially (+83 KB lockfile jump) due to adding `@aws-amplify/ui-react` (`^6.15.8`) and `aws-amplify` (`^6.22.3`).
- **Action required (not yet executed):**
  - Run a clean `npm ci && npm run build` inside `blanket-run/frontend/`.
  - Confirm AWS Amplify Hosting uses the same Node.js version (Node 20 recommended) and builds cleanly without peer-dependency or bundler errors.
  - Also confirm `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID`, and `VITE_API_BASE_URL` are set in Amplify Console environment variables.
