# P0 Demo Guide

## 1. Purpose

This guide provides a repeatable demonstration of the integrated P0 Travel Planner application using three independent users.

It covers authentication, Trip management, Membership, Activities, Proposals, voting, adoption, realtime collaboration, and Trip lifecycle operations.

## 2. Environment Setup

Follow the [project README](../../README.md) for the application setup.

For an isolated demo environment, follow the startup instructions in the [Browser E2E guide](../../e2e/README.md).

- Standard application: https://localhost:8443
- Isolated E2E application: https://localhost:9443

Use the real backend and PostgreSQL database. Do not enable Activity API mocks for the demo.

Verify that PostgreSQL, backend, and frontend services are healthy and that the migration service has completed successfully.

## 3. Prepare Demo Accounts

Register three independent local test accounts.

| User | Username | Email | Role |
|---|---|---|---|
| A | demo-owner | demo-owner@example.com | Owner |
| B | demo-bob | demo-bob@example.com | Member |
| C | demo-carol | demo-carol@example.com | Member |

Choose a test-only password. Do not use real account credentials.

Use three independent browser sessions, such as separate browser profiles, a private window, or separate browsers. Ordinary tabs in the same browser session share authentication cookies.

If these accounts already exist, use a unique suffix for each new demo.

## 4. Demo Data

Create a Trip with the following information:

- Title: Paris Weekend
- Destination: Paris
- Start date: a future date
- End date: two days after the start date

Prepare the following example content during the demonstration:

- Direct Activity: Visit Notre-Dame, Day 1, 09:00–10:00.
- Proposal: Visit the Louvre.
- Adopted Activity: Visit the Louvre, Day 1, 10:30–12:30.

## 5. Demo Sequence

### Step 1 — Authentication

Register and sign in as users A, B, and C.

Expected:

- Each browser maintains its own authenticated user.
- Refreshing the page restores the session.

### Step 2 — Create a Trip

User A creates Paris Weekend.

Expected:

- A becomes the Owner.
- Three itinerary days are generated.
- B and C cannot access the Workspace before joining.

### Step 3 — Invitations and Membership

A invites B and C.

B rejects the first invitation. A invites B again. Both B and C accept their invitations.

Expected:

- Pending invitations do not grant Workspace access.
- Re-invitation after rejection succeeds.
- All three users can access the same Workspace after acceptance.
- The member list contains one Owner and two Members.

### Step 4 — Direct Activity and Realtime Updates

A creates Visit Notre-Dame.

Keep B and C inside the Workspace without refreshing.

B edits the Activity.

Expected:

- The Activity appears for all connected participants.
- Changes are synchronized without a page reload.
- Creator and editor information is updated correctly.

### Step 5 — Proposal and Voting

C creates the Proposal Visit the Louvre.

A votes Agree. C votes Reject. B then votes Agree.
C changes the vote from Reject to Agree.

Expected:

- All participants see the Proposal and updated voting summary.
- With three current participants, two Agree votes are sufficient for a strict majority.
- The Proposal remains pending until manually adopted.

### Step 6 — Adoption

A or another current participant opens the Proposal and selects Adopt proposal.

Schedule the Activity on Day 1, from 10:30 to 12:30.

Expected:

- The Proposal becomes Accepted.
- Exactly one linked Activity appears in the itinerary.
- Voting is closed for the accepted Proposal.
- All connected participants see the updated state.

### Step 7 — Reopening

Delete the Activity created through adoption.

Expected:

- The linked Activity is removed.
- The Proposal returns to Pending.
- Existing votes are preserved.
- The Proposal can be adopted again when the current majority requirement is satisfied.

### Step 8 — Refresh and Reconnect

Refresh one participant's Workspace. Optionally interrupt and restore the browser's network connection.

Expected:

- The authenticated session and persisted data remain available.
- The Workspace reconnects and synchronizes current data.

### Step 9 — Leave a Trip

C leaves the Trip.

Expected:

- C loses Workspace access.
- The Proposal created by C remains available to A and B.
- C's vote is removed.
- The participant count changes from three to two, and the Agree count changes from three to two.
- The voting majority is recalculated based on current membership.
- A and B retain their access.

### Step 10 — Delete the Trip

A deletes the Trip and confirms the action.

Expected:

- The Trip disappears from the remaining participants' trip lists after synchronization or refresh.
- The deleted Workspace cannot be accessed.
- User accounts and unrelated Trips remain intact.

## 6. Cleanup

Delete only the demo Trip or stop the isolated demo environment.

Follow the relevant cleanup instructions in the [project README](../../README.md) or [Browser E2E guide](../../e2e/README.md).

Do not reset or remove the normal development database.

## 7. Acceptance References

- Product-wide P0 acceptance: #103
- Reproducible setup and demo documentation: #104
- [Frozen technical contracts](../contracts/README.md)
- [Database design](../database/p0-database-erd.md)

This demonstration covers P0 only. P1 features and public deployment are outside its scope.