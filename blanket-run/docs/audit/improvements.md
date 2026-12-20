# Recommended Improvements (High Value, Low Effort)

Prioritized quick wins that visibly help judges during the < 3-minute demo and reduce deployment surprises.

---

## 1. Deployment & Repository Hygiene

- **Commit `amplify.yml` at the repository root** *(currently missing)*
  - Because the React app lives inside `blanket-run/frontend/`, committing a root `amplify.yml` with `appRoot: blanket-run/frontend` guarantees reproducible builds instead of relying solely on manual Amplify Console settings.
- **Sync `blanket-run/README.md`** *(still reflects the initial boilerplate snapshot)*
  - Note: `README.md` still states that Cognito auth, place dropdowns, and redirect are stubbed/unimplemented, whereas the repo now implements them.
  - Update `README.md` with:
    - The live **AWS Amplify Hosting URL**
    - A concise **architecture diagram** (`Amplify → API Gateway → Lambda → DynamoDB`, plus `Cognito`)
    - Exact setup commands including the Amplify frontend packages, `npm run seed`, and `npm run test:race`
    - Clear explanation of how double claims (`TransactWriteItems` + `409`) and mid-route edits (`version` + `byRequest` GSI + `needsReview`) are solved
    - Links to `docs/`

---

## 2. Frontend Polish & Cleanup

- **Wire up existing shared UI components**
  - `frontend/src/components/StatusBadge.jsx` and `frontend/src/components/shared.css` exist in the repository but are not currently imported by `CoordinatorView.jsx`, `ShelterView.jsx`, or `VolunteerView.jsx` (all three use inline styles).
  - Verify crisp visual contrast for `AVAILABLE`, `CLAIMED`, `PICKED_UP`, `DELIVERED`, and `needsReview` alert banners, plus clear empty states and loading indicators.
- **Clean up duplicate / unused auth files**
  - `frontend/src/App.jsx` defines its own inline `RoleRouter` and `RolePicker`, leaving `frontend/src/RoleRouter.jsx`, `frontend/src/pages/RolePicker.jsx`, and `frontend/src/hooks/useRole.js` unused/diverged.
  - Keep one canonical source of truth to avoid confusion during bug fixes.
- **Show similar bundle alternatives directly in the `409` UI**
  - Once Bug #1 in [bugs-and-risks.md](./bugs-and-risks.md) is fixed, render the `alternatives` array returned by `POST /bundles/{id}/claim` inside `VolunteerView.jsx` so the split-screen race demo visibly highlights fallback bundles.
- **Remove hardcoded Cognito fallback IDs (when time permits)**
  - `frontend/src/App.jsx` contains fallback `userPoolId` and `userPoolClientId` strings. Moving them strictly to env vars (`VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID`) is cleaner after confirming Amplify Console has them configured.

---

## 3. Demo Readiness

- **Re-seed fresh demo data right before recording**
  - Run `npm run seed` inside `blanket-run/backend/` so the 3 collection points, 4 shelters, ~12 bundles, and 4 open requests start clean for the split-screen race take.
- **Add a lightweight stock totals summary in `CoordinatorView.jsx`** *(Should-have, optional)*
  - Simple counts per `itemType` / `status` make the coordinator screen immediately scannable in the first 30 seconds of the demo.
- **Record a backup take**
  - Per the risk plan, keep a clean recorded take of both hard scenes (double-claim race + mid-route edit & redirect).
