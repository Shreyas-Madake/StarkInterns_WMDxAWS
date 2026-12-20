# Blanket Run — Execution Plan & Delivery Strategy

This document captures the team roles, 4-day execution schedule, demo plan, risk mitigations, and submission checklist from `Blanket_Run_Plan.docx`.

---

## 1. Team Roles & Ownership

All four team members started at the same level and new to AWS. Each owns one vertical lane, completed Day 1 AWS basics together, reviews a teammate's PRs, and agreed on the API contract up front so frontend and backend could run in parallel.

| Member | Role | Owns | Done When |
| :--- | :--- | :--- | :--- |
| **Member A** | Backend & Data Lead | DynamoDB tables & indexes; Lambda handlers for bundles, requests, claim, release, status; transactional claim logic; needs-change flagging; seed script | Claim is race-safe, request edits flag affected claims, and all endpoints match the contract |
| **Member B** | Volunteer Experience Lead (Frontend) | Volunteer screens (available bundles, open requests, claim flow); My Pickups & status actions; needs-change banner & redirect options; polling & `409` error states | A volunteer can claim, move a pickup to delivered, and react to a changed request |
| **Member C** | Coordinator & Shelter Lead (Frontend + Auth) | Coordinator add-bundle & stock view; Shelter create/edit request; Cognito sign-in & role routing (with role-picker fallback); shared UI components & styling | Coordinators and shelters manage data and each role lands on the right screen |
| **Member D** | Cloud, Integration & Delivery Lead | AWS account, IAM users, billing alert, credits; API Gateway & Amplify Hosting pipeline; frontend↔API integration; race-condition test script; README, writeup, demo video, submission; tracking student verifications | Live link works, race test passes, and submission is in before the deadline |

### Shared Responsibilities
- **Onboarding:** All 4 verify as students on AWS Builder Center (Day 1), complete Day 1 AWS basics, join WeMakeDevs Discord, and attend daily check-ins.
- **Pairing:** A + D pair on AWS setup & API; B + C pair on shared frontend components. Swap pairs for code reviews (Friday & Saturday).
- **Demo video roles:** **D** directs & finalizes script · **B** records screens · **C** does voice-over & editing · **A** runs the live two-volunteer race scene.
- **Working rules:** Separate `frontend/` and `backend/` folders, small PRs, pull before push, and flag blockers within 30 minutes.

---

## 2. Four-Day Schedule

| Day | A: Backend | B: Volunteer UI | C: Coordinator / Shelter UI | D: Cloud & Delivery |
| :--- | :--- | :--- | :--- | :--- |
| **Thu Dec 17 (Day 1)**<br>Setup & skeleton | Create DynamoDB tables; first Lambda (list bundles); draft seed script | React app scaffold; volunteer screen on mock data | Cognito sign-in & role routing; add-bundle form on mock data | AWS account, IAM, billing alert; Amplify Hosting from repo; API Gateway skeleton; agree API contract with A |
| **Fri Dec 18 (Day 2)**<br>Core flow | Claim, release & status endpoints with transaction; create & edit requests | Claim flow & My Pickups; `409` handling | Stock view per point; shelter request form | Connect UI to real API; load seed data; race-condition test script |
| **Sat Dec 19 (Day 3)**<br>Hard part & polish | Needs-change flagging; edge cases & error codes | Alert banner & redirect; status colors | Empty states & polish; best-fit hint (if time) | Bug triage; writeup draft & demo script; **feature freeze at 6 PM**; record video in the evening |
| **Sun Dec 20 (Day 4)**<br>Submit *(current day)* | Bug fixes only; clean up unused AWS resources post-submission | Bug fixes only; re-record any scenes | Bug fixes only; final video edit | Final README & writeup; **submit by 6 PM IST** (hard close: midnight IST); confirm all 4 verifications |

**Key milestones:**
- **End of Thursday:** Deployed URL shows live data from DynamoDB through the API.
- **End of Friday:** Happy path works end-to-end from adding a bundle to delivery.
- **Saturday 6:00 PM IST:** Feature freeze (anything not working by Friday night is cut).
- **Sunday 6:00 PM IST:** Internal submission target (6 hours buffer before midnight IST hard close).

---

## 3. Demo Video Plan (< 3 Minutes)

Target duration: **~2 minutes 40 seconds** (public or unlisted YouTube).

| Timestamp | Scene |
| :--- | :--- |
| **0:00 – 0:20** | **The problem:** Winter cold, donated blankets piling up, shelters coordinating over chat, volunteers colliding |
| **0:20 – 0:50** | **Shared live picture:** Coordinator adds bundles at two collection points; shelter posts a request; everyone sees the same state |
| **0:50 – 1:40** | **Key scene (Double-claim race):** Two volunteers on split screen claim the same bundle at once; one wins, the other gets a friendly `409` message and similar bundle options |
| **1:40 – 2:15** | **Key scene (Mid-route change):** Shelter edits its request while the volunteer is en route; volunteer sees `"This request changed."` and redirects the bundle |
| **2:15 – 2:40** | **AWS architecture & impact:** One slide covering Amplify, API Gateway, Lambda, DynamoDB, and Cognito, plus a closing line on winter impact |

---

## 4. Risk Matrix & Cut Order

| Risk | Mitigation Plan |
| :--- | :--- |
| Team is new to AWS | Start with a Builder Center workshop / free sandbox; stay within 5 AWS services |
| Unexpected AWS cost | Free tier + up to \$200 credits, billing alert, DynamoDB on-demand, delete unused resources after submission |
| Auth slows progress | Fall back to simple role picker and add Cognito later if time allows |
| Frontend ↔ backend mismatch | Agree API contract on Day 1, build on mocks, integrate Friday morning |
| Merge conflicts | Separate folders, small PRs, pull before push |
| Demo breaks live | Seeded data, rehearsed script, and a recorded backup take |
| Over-investing in polish | Judges reward working execution over polish |

**Cut order if running short on time:**
1. Map view
2. Amazon SNS alerts
3. Best-fit hint
4. Cognito (fall back to role picker)

**Never cut:**
- Race-safe transactional claim (`409` + alternatives)
- Mid-route needs-change alert & resolution flow

---

## 5. Submission Checklist

- [ ] Public GitHub repository with updated `README.md` (what it is, who it is for, how to run, architecture)
- [ ] Written submission covering problem, solution, AWS services used, and any AI coding tools used
- [ ] Demo video under 3 minutes uploaded and accessible (public or unlisted)
- [ ] Live link to the deployed app on AWS Amplify Hosting verified in incognito
- [ ] Race-condition test (`backend/scripts/race-test.mjs`) verified passing against the live API
- [ ] All 4 team members verified as students on AWS Builder Center
- [ ] Submitted before the deadline (target: **6:00 PM IST**, hard close: **midnight IST**, Sun Dec 20, 2026)

> For current bugs, improvements, and remaining tasks against this plan, see the [Audit Index](./README.md#bugs-improvements--remaining-work-audit).
