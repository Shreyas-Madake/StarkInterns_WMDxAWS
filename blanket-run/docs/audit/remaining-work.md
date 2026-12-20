# Remaining Work & Submission Deliverables

> **Deadline:** Sunday, Dec 20, 2026 — **6:00 PM IST** (internal target) | **midnight IST** (hard close)

---

## 1. Codebase Items: Incomplete or Out of Scope

| Item | Plan Priority | Current Repo Status | Recommendation Today |
| :--- | :--- | :--- | :--- |
| **Amazon Cognito / Full Auth Flow** | Must have (with role-picker fallback) | **Partially wired:** `App.jsx` uses `@aws-amplify/ui-react` (`withAuthenticator`) + `fetchAuthSession` with role-picker fallback when no `cognito:groups` claim exists; API Gateway has **no JWT authorizer** yet | Keep the current frontend Cognito login + role fallback working; skip wiring an API Gateway authorizer unless time permits and you re-verify `race-test.mjs` |
| **Over-Commit Alert for Coordinators** | Must have (section 4.4) | **Not implemented:** `needsChange.mjs` ignores `updatedRequest` and `CoordinatorView.jsx` does not surface over-committed requests (`qtyCommitted > qtyNeeded`) | Quick win if time permits; otherwise mention in writeup as known next step |
| **Stock Totals Dashboard** | Should have | **Minimal:** `CoordinatorView.jsx` groups bundles by collection point without item/status summary counts | Keep lightweight inside `CoordinatorView.jsx` (simple counts only) |
| **Best-Fit Hint (Nearest Request)** | Should have | **Not implemented** in `VolunteerView.jsx` | **Skip** — cut per plan risk matrix |
| **Map View of Points & Shelters** | Stretch | **Not implemented** | **Cut** — out of scope for remaining time |
| **Amazon SNS Urgent-Need Alerts** | Stretch | **Not implemented** | **Cut** — out of scope for remaining time |
| **CSV Donation Import** | Stretch | **Not implemented** | **Cut** — out of scope for remaining time |
| **LocalStack / Automated Unit Tests** | Optional | **Not implemented** | Rely on `backend/scripts/race-test.mjs` against the deployed API Gateway URL |

---

## 2. Mandatory Submission Deliverables (Outside Code)

- [ ] **Live deployed URL** on AWS Amplify Hosting verified in an incognito browser
- [ ] **Public GitHub repository** with updated `blanket-run/README.md`
- [ ] **Race-condition test run** (`backend/scripts/race-test.mjs`) confirmed passing (`201` + `409`) against the live API Gateway URL
- [ ] **Demo video (< 3 minutes)** uploaded (public or unlisted YouTube), showing:
  1. The problem and three roles
  2. Split-screen simultaneous claim (one wins, one gets `409` + similar bundles)
  3. Mid-route shelter request edit triggering `"This request changed."` and volunteer resolution
  4. Active AWS architecture (Amplify, API Gateway, Lambda, DynamoDB, Cognito)
- [ ] **Written submission** covering problem, solution, AWS services used, and any AI coding tools used
- [ ] **AWS Builder Center student verification** confirmed for all 4 team members

---

## 3. Immediate Pre-Submission Action Plan

1. **Fix the 3 critical/high confirmed bugs (15–20 min):**
   - Add `RequestsTable` IAM policy to `ReleaseBundleFn` in `backend/template.yaml`.
   - Fix `409` handling between `frontend/src/api/client.js` and `frontend/src/pages/VolunteerView.jsx` (and display `alternatives`).
   - Return `flaggedBundleIds` from `api.updateRequest` so `ShelterView.jsx` displays the flagged-pickup count.
2. **Test live end-to-end (20 min):**
   - Redeploy backend (`sam build && sam deploy`), run `npm run seed`, and run `API_BASE_URL=<url> node scripts/race-test.mjs <bundleId> <requestId>` (expect `201` + `409`).
   - Walk through all 4 flows in the browser: Coordinator add → Shelter request → two-tab race → Shelter edit & Volunteer Continue/Redirect/Release.
3. **Verify Amplify build (10 min):**
   - Run clean `npm ci && npm run build` in `blanket-run/frontend/`, commit `amplify.yml` at repo root if desired, and confirm deployed app loads data with zero CORS errors.
4. **Update `README.md` (10 min):**
   - Add live URL, architecture overview, accurate implementation status, and exact run commands.
5. **Record & submit (before midnight IST):**
   - Shoot the < 3-minute video (target ~2:40), confirm all 4 student verifications, and submit well ahead of the deadline (internal target: 6:00 PM IST).
