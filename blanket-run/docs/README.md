# Blanket Run — Documentation

Central documentation for **Blanket Run** (Winter Hacks 2026 | Bharat Builds Tour | WeMakeDevs x AWS Builder Center).

> **Build Window:** Thu Dec 17, 2026 (8:00 AM IST) – Sun Dec 20, 2026 (midnight IST)  
> **Internal Target:** Sunday, Dec 20, 2026 — **6:00 PM IST**  
> **Team Size:** 4 members (`Member A`–`Member D`)

---

## Project Context & Plan

Sourced from `Blanket_Run_Plan.docx`:

| Document | Contents |
| :--- | :--- |
| [project-overview.md](./project-overview.md) | Hackathon context, judging criteria, problem statement, two failure cases, core concepts, MVP scope, race-safe claim & needs-change designs, AWS architecture, DynamoDB schema, and API contract |
| [plan.md](./plan.md) | Team roles & shared responsibilities, 4-day execution schedule & milestones, < 3-minute demo video plan, risk matrix & cut order, and submission checklist |

---

## Bugs, Improvements & Remaining Work Audit

Sourced from the `StarkInterns_WMDxAWS-main (2).zip` audit markdown and cross-checked against the current repository source files:

| Document | Contents |
| :--- | :--- |
| [audit/bugs-and-risks.md](./audit/bugs-and-risks.md) | Verified bugs and remaining runtime checks across API contract/`409` handling, `claimBundle.mjs`, `bundleActions.mjs` + IAM, `needsChange.mjs`, CORS/auth, and Amplify build compatibility |
| [audit/improvements.md](./audit/improvements.md) | High-value, low-effort improvements (`amplify.yml`, `README.md` sync, shared UI components, dead-code cleanup, demo polish) |
| [audit/remaining-work.md](./audit/remaining-work.md) | Incomplete/out-of-scope codebase items, mandatory external submission deliverables, and immediate pre-submission action plan |
| [implementation-plan.md](./implementation-plan.md) | Detailed, agent-ready 3-phase implementation spec covering Phase 1 (critical fixes), Phase 2 (UI polish & build), and Phase 3 (deploy, E2E verification & submission) |

---

## Current Repository Snapshot

The repository contains the full MVP file layout across:
- **Backend (AWS SAM + Lambda + DynamoDB):** `template.yaml`, `samconfig.toml`, `infra/dynamodb-tables.json`, `lib/` (`ddb.mjs`, `http.mjs`, `needsChange.mjs`), `handlers/` (`bundles.mjs`, `requests.mjs`, `places.mjs`, `claimBundle.mjs`, `bundleActions.mjs`), and `scripts/` (`seed.mjs`, `race-test.mjs`).
- **Frontend (React + Vite + AWS Amplify Auth):** `App.jsx`, `RoleRouter.jsx`, `api/client.js`, `components/` (`StatusBadge.jsx`, `shared.css`), `hooks/` (`usePolling.js`, `useRole.js`), and `pages/` (`RolePicker.jsx`, `CoordinatorView.jsx`, `ShelterView.jsx`, `VolunteerView.jsx`).
- **Top-level docs:** `blanket-run/README.md` *(needs sync with current implementation status)*.

> **Immediate Priority:** See the 3 critical/high confirmed bugs in [audit/bugs-and-risks.md](./audit/bugs-and-risks.md) (`ReleaseBundleFn` IAM policy, `409` swallowed in `client.js`, and `flaggedBundleIds` stripped in `updateRequest`) before recording the demo video.
