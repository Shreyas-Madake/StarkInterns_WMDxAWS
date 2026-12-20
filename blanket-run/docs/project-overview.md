# Blanket Run — Project Overview

> **Event:** Winter Hacks 2026 | Bharat Builds Tour | WeMakeDevs x AWS Builder Center  
> **Build Window:** Thursday, Dec 17, 2026 (8:00 AM IST) – Sunday, Dec 20, 2026 (midnight IST) | **Internal Target:** 6:00 PM IST  
> **Team:** Team of 4 (second-year students; targeting the main AWS credit prize pool)  
> **Deliverables:** Public GitHub repo, written submission, live deployed URL, and demo video under 3 minutes (no live demo)

---

## 1. Hackathon Context & Judging Alignment

| Criterion | What Judges Look For | How Blanket Run Answers It |
| :--- | :--- | :--- |
| **Idea & impact** | Who it is for and why they would use it this season | Volunteer groups turning donated blankets and jackets into deliveries in cold months, matching what shelters actually asked for |
| **Built on AWS** | AWS services or open-source AWS tools (mandatory to win a prize) | Amplify Hosting, Cognito, API Gateway, Lambda, and DynamoDB |
| **Design & usability** | Clear enough for someone outside the team to use | Three role-based screens with one clear primary action each and seeded demo data |
| **Execution** | One complete working flow beats five partial ones | End-to-end flow (`stock → request → claim → deliver`) protected against double claims |
| **Demo video** | Under 3 minutes: problem, users, and where AWS fits | Scripted story centered on the two hard concurrency/consistency cases |

**Mandatory requirements:**
- Student verification on **AWS Builder Center** for all 4 team members.
- Use of an **AWS service or AWS open-source project** to qualify for prizes.

**Prizes (context):** AWS credits worth ~Rs 10 lakh across 8 winning projects (\$3,000 for 1st, \$1,000 each for 2nd–8th), certificates for all submitters, and wrap-up blog feature for top projects. *(The 10 Amazon fast-track interviews are limited to pre-final year 2028 and final year 2027 students, so our focus is the prize pool.)*

---

## 2. The Problem

Donation drives normally rely on phone calls and chat groups, causing three breakdowns:
1. **Nobody sees the whole stock** — items pile up across drop-off points with no single view.
2. **Shelter needs go stale** — requests change or get partly met while a volunteer is already in transit.
3. **Pickups collide or get missed** — two volunteers go for the same bundle, or nobody goes for another.

At any moment, the system must answer three questions:
- **What do we have, and where?**
- **What does each shelter need right now?**
- **Who is collecting what?**

### Two Failure Cases We Must Handle

| Case | Failure Without a Fix |
| :--- | :--- |
| **Double claim** | Two volunteers tap **Claim** on the same bundle simultaneously; both think they own it, one arrives at an empty point, and stock counts drift |
| **Needs change mid-route** | A shelter lowers or edits a request after a volunteer has already claimed/picked up a bundle; committed totals no longer add up and the volunteer carries the wrong items |

### Target Users

| User Role | Primary Need |
| :--- | :--- |
| **Collection point coordinator** | Record donated bundles as they arrive and view current stock per point |
| **Shelter contact** | Post shelter needs (item, quantity, urgency) and edit them when things change |
| **Volunteer driver** | Browse available bundles and open requests, claim pickups without colliding, and mark items picked up and delivered |

---

## 3. Given vs. Formulated

| Provided by Organisers | Formulated by the Team |
| :--- | :--- |
| Winter & festive season theme | Three role-based views and navigation |
| Blanket Run problem brief | Data model (`Bundles`, `Requests`, `Places`) and state flows |
| Stated hard parts (double claims, changing needs) | Double-claim protection via DynamoDB conditional transactions |
| Suggested AWS stack (Amplify, Lambda, DynamoDB) | Needs-change strategy (flag affected claims + alert volunteers) |
| Deliverables and judging criteria | MVP scope, API contract, architecture, team roles, 4-day plan, demo story, risk plan |

---

## 4. Solution Design

Blanket Run is a web app with **three role-based views** backed by one shared DynamoDB database.

### 4.1 Core Concepts

| Concept | Definition |
| :--- | :--- |
| **Bundle** | Unit of stock and claiming: one item type + quantity at one collection point |
| **Request** | A shelter's ask: item type, quantity needed, urgency, and `qtyCommitted` |
| **Claim** | A volunteer reserving a bundle for a specific request |
| **Bundle status** | `AVAILABLE` → `CLAIMED` → `PICKED_UP` → `DELIVERED` (a `CLAIMED` bundle can be released back to `AVAILABLE`) |
| **Request status** | `OPEN` → `PARTIALLY_FULFILLED` → `FULFILLED` (or `CANCELLED`) |

### 4.2 MVP Scope

| Priority | Features |
| :--- | :--- |
| **Must have** | Role-based sign-in (Cognito with role-picker fallback); Coordinator add-bundle & stock view; Shelter create/edit request; Volunteer browse, claim, My Pickups, status updates, release; double-claim protection; needs-change alert; 10s polling (no WebSockets); seeded data (3 collection points, 4 shelters, ~12 bundles) |
| **Should have** | Best-fit hint (nearest open matching request); stock totals dashboard & clear status colors |
| **Stretch** | Map view of points/shelters; Amazon SNS urgent-need alerts; CSV donation import |
| **Out of scope** | Payments, native mobile apps, route optimization, WebSockets, multi-city support |

### 4.3 Preventing Double Claims (Section 4.3)

1. Volunteer calls `POST /bundles/{id}/claim` with `{ requestId }`.
2. Lambda runs a single DynamoDB `TransactWriteItems` call that sets the bundle to `CLAIMED` **conditioned on** `status = AVAILABLE`.
3. In the same atomic transaction, the request's `qtyCommitted` is incremented **conditioned on** `qtyCommitted + bundle.quantity <= qtyNeeded` and `status <> CANCELLED`.
4. If either condition fails, DynamoDB aborts the entire transaction (`TransactionCanceledException`). The API returns **`409 Conflict`** with similar available bundles so the losing volunteer can pick an alternative.

### 4.4 Handling Mid-Route Needs Changes (Section 4.4)

- Editing a request (`PUT /requests/{id}`) increments its `version` (with optimistic concurrency check).
- Lambda queries every `CLAIMED` or `PICKED_UP` bundle linked to that request via the `byRequest` GSI and sets `needsReview = true`.
- On the next 10-second poll, the volunteer sees `"This request changed."` and chooses **Continue**, **Redirect**, or **Release**.
- If `qtyNeeded < qtyCommitted`, the extra committed amount should be surfaced so the coordinator can reassign it.

---

## 5. Architecture on AWS

```mermaid
flowchart LR
    U["Users (Coordinator / Shelter / Volunteer)"] --> A["AWS Amplify Hosting (React + Vite)"]
    U --> C["Amazon Cognito (User Pool + Groups)"]
    A --> G["Amazon API Gateway (HTTP API)"]
    G --> L["AWS Lambda (Node.js 20)"]
    L --> D["Amazon DynamoDB (On-Demand)"]
    L -. "Stretch" .-> S["Amazon SNS (Urgent Alerts)"]
```

| Layer | AWS Service | Role in Blanket Run |
| :--- | :--- | :--- |
| **Frontend** | AWS Amplify Hosting | Hosts the React + Vite app and redeploys on push |
| **Auth** | Amazon Cognito | User sign-in and role groups (`coordinator`, `shelter`, `volunteer`) |
| **API & Compute** | Amazon API Gateway + AWS Lambda | REST HTTP API executing claim, release, redirect, status, and request logic |
| **Database** | Amazon DynamoDB (on-demand) | Stores `Bundles`, `Requests`, and `Places`; conditional transactions protect stock |
| **Local testing (optional)** | SAM CLI / LocalStack | Test Lambda and DynamoDB locally without cloud cost |
| **Stretch** | Amazon SNS | Urgent-need notifications (cut for hackathon MVP) |

---

## 6. Data Model

| Table | Primary Key | Global Secondary Indexes | Main Attributes |
| :--- | :--- | :--- | :--- |
| `BlanketRun-Bundles` | `bundleId` (S) | `byCollectionPoint` (`collectionPointId`), `byRequest` (`requestId`), `byClaimedBy` (`claimedBy`) | `itemType`, `quantity`, `status`, `claimedBy`, `requestId`, `claimId`, `needsReview`, `createdAt`, `updatedAt` |
| `BlanketRun-Requests` | `requestId` (S) | `byShelter` (`shelterId`) | `itemType`, `qtyNeeded`, `qtyCommitted`, `urgency`, `status`, `version`, `createdAt`, `updatedAt` |
| `BlanketRun-Places` | `placeId` (S) | — | `type` (`collection_point` \| `shelter`), `name`, `address`, `latitude`, `longitude`, `contact` |

---

## 7. API Contract

| Endpoint | Purpose |
| :--- | :--- |
| `GET /bundles`, `POST /bundles` | List stock (optionally filtered by `collectionPointId`) and add a bundle |
| `GET /requests`, `POST /requests`, `PUT /requests/{id}` | List, create, and edit shelter requests (edits trigger `needsReview` flagging) |
| `POST /bundles/{id}/claim` | Race-safe transactional claim (`201` on win, `409` on conflict) |
| `POST /bundles/{id}/release` | Release a `CLAIMED` bundle back to `AVAILABLE` |
| `POST /bundles/{id}/status` | Advance bundle status (`PICKED_UP` or `DELIVERED`) |
| `POST /bundles/{id}/acknowledge` *(added in implementation)* | Clear `needsReview` when volunteer chooses **Continue** |
| `POST /bundles/{id}/redirect` *(added in implementation)* | Atomically redirect a `CLAIMED`/`PICKED_UP` bundle to another open request |
| `GET /me/pickups` | Return a volunteer's current claims including `needsReview` flags |
| `GET /places` | List collection points and shelters |
