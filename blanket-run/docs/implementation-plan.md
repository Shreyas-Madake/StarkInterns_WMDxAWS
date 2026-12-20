# Blanket Run — 3-Phase Implementation Plan

> **Execution Scope:** Complete all remaining **backend + frontend** work from the plan. The backend stack is **already deployed** on AWS by a teammate — after applying backend fixes in Phase 1, redeploy the SAM stack (`sam build && sam deploy`) and run the **frontend** (`npm run dev`) against the live API Gateway URL to test end-to-end.
>
> **Reference Docs:** [project-overview.md](./project-overview.md) · [plan.md](./plan.md) · [bugs-and-risks.md](./audit/bugs-and-risks.md) · [improvements.md](./audit/improvements.md) · [remaining-work.md](./audit/remaining-work.md)

---

## Phase 1: Critical Backend & Frontend Contract Fixes

**Goal:** Fix all confirmed bugs in the core flows (`claim` + `409`, `release`, `redirect`, `updateRequest` + `needsReview`) so the backend and frontend agree on every status code, payload, and DynamoDB permission.

### 1.1 Fix Missing IAM Policy on `ReleaseBundleFn`
- **File:** `blanket-run/backend/template.yaml` (around lines 80–94)
- **Why:** `bundleActions.release` executes a `TransactWriteItemsCommand` updating both `BundlesTable` and `RequestsTable`, but `ReleaseBundleFn` only grants `DynamoDBCrudPolicy` on `BundlesTable` (causing `AccessDeniedException` at runtime).
- **Change:** Under `ReleaseBundleFn.Properties.Policies`, add:
  ```yaml
  - DynamoDBCrudPolicy: { TableName: !Ref RequestsTable }
  ```

### 1.2 Align CORS Configuration
- **Files:** `blanket-run/backend/template.yaml` (lines 25–32), `blanket-run/backend/src/lib/http.mjs` (lines 4–9)
- **Why:** `template.yaml` sets `AllowCredentials: true` alongside explicit origins while `http.mjs` returns `Access-Control-Allow-Origin: "*"`. `client.js` uses `Authorization: Bearer ...` headers (no cookies), so credentials mode is unnecessary and `*` + `AllowCredentials: true` can cause browser CORS rejections.
- **Change:** Remove `AllowCredentials: true` from `template.yaml`'s `Api.Properties.CorsConfiguration`.

### 1.3 Fix `claimBundle.mjs` Alternatives Scan
- **File:** `blanket-run/backend/src/handlers/claimBundle.mjs` (lines 125–138)
- **Why:** DynamoDB evaluates `ScanCommand` `Limit: 5` **before** applying `FilterExpression`, so it can return 0 alternatives even when matching `AVAILABLE` bundles exist later in the table.
- **Change:** Remove `Limit: 5` from `ScanCommand` and slice in JS:
  ```js
  alternatives: (res.Items ?? []).slice(0, 5),
  ```

### 1.4 Fix `bundleActions.mjs` Rollback & `needsReview` Behaviour
- **File:** `blanket-run/backend/src/handlers/bundleActions.mjs`
- **Change 1 — `release` (lines 22–59):**
  - Fetch `oldRequest` (`TABLES.REQUESTS`, `bundle.requestId`) before building the transaction so we know its `qtyNeeded`, `qtyCommitted`, and `status`.
  - Compute `newQtyCommitted = Math.max(0, (oldRequest?.qtyCommitted ?? 0) - bundle.quantity)`.
  - Compute `newStatus`: if `oldRequest?.status === "CANCELLED"`, keep `"CANCELLED"`; else `newQtyCommitted >= oldRequest.qtyNeeded ? "FULFILLED" : newQtyCommitted > 0 ? "PARTIALLY_FULFILLED" : "OPEN"`.
  - Update the `REQUESTS` transaction item to set `qtyCommitted = qtyCommitted - :qty`, `#status = :newStatus`, and add `AND qtyCommitted >= :qty` to `ConditionExpression` (so `qtyCommitted` never goes negative).
- **Change 2 — `redirect` (lines 136–249):**
  - Apply the same `qtyCommitted >= :qty` guard and `newStatus` recalculation (`OPEN` / `PARTIALLY_FULFILLED` / `FULFILLED`) to `oldRequest` inside the transaction.
  - On `targetRequest`, use an atomic increment `SET qtyCommitted = if_not_exists(qtyCommitted, :zero) + :qty, #status = :newStatus, updatedAt = :now` instead of writing a pre-read absolute `:newQty`.
- **Change 3 — `updateStatus` (lines 61–93):**
  - Remove `needsReview = :false` from `UpdateExpression` when moving `CLAIMED → PICKED_UP` so a mid-route shelter edit is not silently dismissed before the volunteer chooses **Continue**, **Redirect**, or **Release**.

### 1.5 Recalculate Request Status & Over-Commit Delta on Edit
- **File:** `blanket-run/backend/src/handlers/requests.mjs` (`update`, lines 73–137)
- **Change:**
  - When `body.qtyNeeded !== undefined` and `body.status === undefined` and `existing.Item.status !== "CANCELLED"`, compute the updated `status` from `existing.Item.qtyCommitted ?? 0` vs `body.qtyNeeded` (`FULFILLED`, `PARTIALLY_FULFILLED`, or `OPEN`) and include it in the `UpdateCommand`.
  - Include `overCommittedBy: Math.max(0, (updatedRequest.qtyCommitted ?? 0) - updatedRequest.qtyNeeded)` in the `ok(...)` response so `ShelterView` / `CoordinatorView` can surface over-committed requests.

### 1.6 Fix `409 Conflict` & `flaggedBundleIds` in Frontend API Client
- **File:** `blanket-run/frontend/src/api/client.js`
- **Change 1 — Throw on `409` (lines 25–34):**
  Currently, `request()` returns `{ ok: false, status: 409, ... }` instead of throwing, which breaks `try/catch` in `VolunteerView.jsx`. Replace the `409` branch so all non-OK responses throw an `Error` with `error.status`, `error.data`, and `error.alternatives`:
  ```js
  if (!res.ok) {
    const error = new Error(data.error || `Request failed (${res.status})`);
    error.status = res.status;
    error.data = data;
    error.alternatives = data.alternatives;
    throw error;
  }
  ```
- **Change 2 — Preserve `flaggedBundleIds` in `updateRequest` (lines 79–82):**
  Currently returns `res.data.request ?? res.data`, which strips `flaggedBundleIds` expected by `ShelterView.jsx`. Update to return `res.data` (which contains `{ request, flaggedBundleIds }`):
  ```js
  updateRequest: async (requestId, body) => {
    const res = await request(`/requests/${requestId}`, { method: "PUT", body });
    return res.data;
  },
  ```

### 1.7 Render `409` Alternative Bundles in `VolunteerView.jsx`
- **File:** `blanket-run/frontend/src/pages/VolunteerView.jsx` (around lines 27–49)
- **Why:** When a volunteer loses the race (`409` with `code === "BUNDLE_ALREADY_CLAIMED"`), `claimBundle.mjs` returns `alternatives` (matching `AVAILABLE` bundles). Displaying them immediately makes the split-screen race demo clear even before the next 10s poll.
- **Change:**
  - Add state `const [alternatives, setAlternatives] = useState([]);` (cleared on successful claim).
  - In `handleClaim` `catch (err)`: when `err.status === 409 && err.data?.code === "BUNDLE_ALREADY_CLAIMED"`, set `alternatives` to `err.data.alternatives ?? []` alongside `setClaimNotice(...)`.
  - Render a compact notice box when `alternatives.length > 0` listing each alternative's `itemType`, `quantity`, and collection point name.

### 1.8 Verify Frontend Environment Configuration
- **Files:** `blanket-run/frontend/.env`, `blanket-run/frontend/.env.example`
- **Check:** Confirm `VITE_API_BASE_URL` in `frontend/.env` points to the deployed API Gateway URL.

### Phase 1 Verification Gate
- Run `sam validate` and `sam build` in `blanket-run/backend/` and `node --check` on modified `.mjs` files.
- Start frontend locally (`npm run dev` in `blanket-run/frontend/`) and confirm zero console/syntax errors.

---

## Phase 2: Frontend Polish, Cleanup & Build Verification

**Goal:** Ensure all three role views use the shared styling and status badges, clean up unused/duplicate auth files, add a root `amplify.yml`, and verify a clean production frontend build.

### 2.1 Wire `StatusBadge` & `shared.css` into Role Views
- **Files:**
  - `blanket-run/frontend/src/components/shared.css`
  - `blanket-run/frontend/src/components/StatusBadge.jsx`
  - `blanket-run/frontend/src/pages/CoordinatorView.jsx`
  - `blanket-run/frontend/src/pages/ShelterView.jsx`
  - `blanket-run/frontend/src/pages/VolunteerView.jsx`
- **Change:**
  - Import `"../components/shared.css"` and `StatusBadge` in all three page components.
  - Replace raw `<em>{status}</em>` text with `<StatusBadge status={b.status} />` / `<StatusBadge status={r.status} />`.
  - Apply `.page`, `.card`, `.section-title`, `.list`, `.list-item`, `.btn`, `.btn-secondary`, `.input`, `.select`, `.empty-state`, and `.loading-state` classes so all screens share consistent spacing, focus states, and status badge colors (`AVAILABLE`, `CLAIMED`, `PICKED_UP`, `DELIVERED`, `OPEN`, `PARTIALLY_FULFILLED`, `FULFILLED`, `CANCELLED`).
  - Show `.loading-state` when `loading && !data` on initial poll so screens never flash empty before first fetch.

### 2.2 Add Lightweight Stock Totals & Over-Commit Alert in `CoordinatorView.jsx`
- **File:** `blanket-run/frontend/src/pages/CoordinatorView.jsx`
- **Change:**
  - Derive summary totals from `bundles` (total units `AVAILABLE` vs `CLAIMED`/`PICKED_UP`/`DELIVERED` per `itemType`) and render a compact summary card at the top.
  - Poll `api.getRequests()` and render a warning banner if any request has `qtyCommitted > qtyNeeded` (`"Over-committed request: <shelter> needs <qtyNeeded>, <qtyCommitted> committed — coordinate reassignment."`).

### 2.3 Consolidate Duplicate Auth / Role-Routing Files
- **Files:**
  - `blanket-run/frontend/src/App.jsx` (active entry point with inline `RoleRouter` and `RolePicker`)
  - `blanket-run/frontend/src/RoleRouter.jsx` *(unused)*
  - `blanket-run/frontend/src/pages/RolePicker.jsx` *(unused)*
  - `blanket-run/frontend/src/hooks/useRole.js` *(unused)*
- **Change:**
  - Remove the unused duplicate files (`RoleRouter.jsx`, `pages/RolePicker.jsx`, `hooks/useRole.js`) so `App.jsx` is the single source of truth for auth & role routing (preserving `localStorage.getItem("blanketrun_id_token")`).

### 2.4 Add Root `amplify.yml` & Verify Clean Frontend Build
- **New File:** `amplify.yml` at repository root (`c:\Om\Hackathons\AWS_winter\StarkInterns_WMDxAWS\amplify.yml`):
  ```yaml
  version: 1
  applications:
    - appRoot: blanket-run/frontend
      frontend:
        phases:
          preBuild:
            commands:
              - npm ci
          build:
            commands:
              - npm run build
        artifacts:
          baseDirectory: dist
          files:
            - '**/*'
        cache:
          paths:
            - node_modules/**/*
  ```
- **Verification Gate:** Run `npm ci && npm run build` inside `blanket-run/frontend/` and confirm `dist/` builds with zero errors.

---

## Phase 3: Redeploy Backend, Run Frontend E2E Tests, Docs Sync & Submission

**Goal:** Push the Phase 1 backend fixes to the already-deployed AWS stack, run the frontend against it to verify all 4 demo flows, run `race-test.mjs`, sync `README.md`, and complete submission deliverables.

### 3.1 Redeploy Backend Updates & Seed Demo Data
- In `blanket-run/backend/` (or via the teammate with AWS CLI credentials):
  1. `sam build && sam deploy` (updates the already-deployed stack with Phase 1 fixes; `ApiUrl` stays the same if updating existing stack).
  2. Run `npm run seed` if needed to refresh the 3 collection points, 4 shelters, ~12 `AVAILABLE` bundles, and 4 `OPEN` requests.

### 3.2 Run `race-test.mjs` & Frontend E2E Browser Check
- Run `API_BASE_URL=<deployed-ApiUrl> node scripts/race-test.mjs <bundleId> <requestId>` from `blanket-run/backend/`.
  - **Expected:** `✅ PASS: exactly one claim succeeded, the other got a 409.` (`201` + `409`).
- Start the frontend locally (`npm run dev` inside `blanket-run/frontend/`) pointing to the deployed `VITE_API_BASE_URL` (and also verify the live Amplify URL in incognito once pushed), with DevTools Network/Console open:
  1. **Coordinator:** Add a bundle → appears in stock list with `AVAILABLE` badge and updates summary totals.
  2. **Shelter:** Post a request → appears with `OPEN` badge.
  3. **Two-tab Volunteer race:** Open two tabs as Volunteer, select the same bundle & request, click **Claim** simultaneously → one wins (`CLAIMED`), one gets `"Someone just claimed this."` + alternative bundles.
  4. **Mid-route needs change:** Shelter edits quantity on the claimed request → sees flagged pickup count; Volunteer tab polls (≤ 10s), shows `"This request changed."` banner, and **Continue**, **Redirect**, and **Release** all work cleanly with zero `403`/`500`/CORS errors.

### 3.3 Sync `blanket-run/README.md`
- **File:** `blanket-run/README.md`
- **Change:**
  - Replace outdated boilerplate notes (which still claim Cognito, place dropdowns, and redirect are stubbed).
  - Add: live **Amplify Hosting URL**, concise **AWS architecture overview** (Amplify, Cognito, API Gateway, Lambda, DynamoDB), explanation of double-claim & mid-route change handling, exact backend/frontend/test commands, and links to [docs/README.md](./README.md).

### 3.4 Pre-Submission Finalization
- Re-run `npm run seed` right before recording so demo data is clean.
- Record the < 3-minute demo video (target ~2:40) following [plan.md](./plan.md#3-demo-video-plan--3-minutes).
- Confirm all 4 team members have completed **AWS Builder Center student verification**.
- Submit repo, writeup, live URL, and video link before **midnight IST** (target **6:00 PM IST**).
