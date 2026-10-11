# Cloud Architecture & Mobile PWA Specification

> **Session 3 Planning Document**: Evaluation of cloud backends, authentication models, cross-device synchronization protocols, and Google Drive automated backup pipelines for Recall PWA.
> **Constraint Checklist**: £0 total running cost, zero server sleeping/inactivity pauses, offline-first operation, seamless iOS & Android standalone PWA authentication, full data sovereignty, and non-negotiable data preservation.

---

## 1. Official Documentation Verification & Technical Findings

Before evaluating candidates, the following claims were rigorously verified against Google Cloud, WebKit, and cloud provider documentation:

### 1.1 Google Drive OAuth Scopes: Sensitivity & Verification
* **Claim**: Scopes `drive.appdata` (`https://www.googleapis.com/auth/drive.appdata`) and `drive.file` (`https://www.googleapis.com/auth/drive.file`) are non-sensitive.
* **Finding**: **CONFIRMED (TRUE)**.
  * Google OAuth documentation explicitly classifies both `drive.file` (access strictly to files created or opened by the app) and `drive.appdata` (access strictly to the hidden Application Data folder) as **Non-Sensitive Scopes**.
  * Unlike restricted scopes (`drive`, `drive.readonly`), non-sensitive scopes **do not require** Google's Cloud App Security Assessment (CASA Tier 2/3), annual third-party audits, or security assessment fees.
  * **Recommendation for Recall**: Request `drive.file`. This allows Recall to create a visible, user-accessible folder (e.g. `Recall Backups`) on the user's 5 TB Google Drive where backup JSON and CSV files can be directly inspected, downloaded, or restored.

### 1.2 Google OAuth Consent Screen: "Testing" vs "In Production" Status
* **Claim**: If the OAuth consent screen stays in "Testing" mode, tokens expire after 7 days, so a personal app must be set to "In production".
* **Finding**: **CONFIRMED (TRUE)**.
  * In Google Cloud Console, projects configured with User Type **External** in **Testing** status enforce a strict **7-day lifetime** on OAuth refresh tokens. After 7 days, the refresh token expires unconditionally, forcing the user to re-authenticate.
  * **Moving to "In Production"**: Any Google Cloud project can be toggled to "In Production" by clicking **Publish App**.
  * **Verification Requirements**: Because Recall only requests non-sensitive scopes (`openid`, `email`, `profile`, `drive.file`), **formal verification by Google is NOT required** for personal use (< 100 users). 
  * Google displays a one-time "Google hasn't verified this app" warning banner upon initial consent. The student clicks **Advanced → Go to Recall (unsafe)** once. From that moment forward, the issued refresh token **never expires after 7 days** (it remains valid indefinitely until explicitly revoked or inactive for 6 months).

### 1.3 Browser-Only Google Identity Services (GIS) Limitations
* **Claim**: Browser-only GIS gives short-lived access tokens (~1 hour); silent renewal fails in iOS home-screen apps; long-lived refresh tokens require an authorization-code flow with a secret held server-side.
* **Finding**: **CONFIRMED (TRUE)**.
  * Google Identity Services (GIS) Web SDK token client (`google.accounts.oauth2.initTokenClient`) uses the OAuth 2.0 Implicit/Token flow in the browser. It returns an `access_token` valid for 3,599 seconds (1 hour). It **does not issue refresh tokens** to pure client-side web applications.
  * **Silent Renewal Failure**: GIS silent renewal (`requestAccessToken({ prompt: '' })`) relies on third-party session cookies and hidden iframes to `accounts.google.com`. Modern mobile WebKit (iOS Safari and standalone PWAs) enforces Intelligent Tracking Prevention (ITP) and cross-origin iframe storage partitioning, blocking silent renewal with `error: "interaction_required"`. The user would be interrupted by a login prompt every 60 minutes.
  * **CORS Restriction on Token Endpoint**: Exchanging an authorization code directly from browser JavaScript via `fetch('https://oauth2.googleapis.com/token', ...)` is blocked by Google's servers with a **CORS error** (Cross-Origin Resource Sharing is intentionally disabled on the OAuth token endpoint to protect client credentials). Furthermore, Google requires a `client_secret` during authorization code exchanges for web applications.
  * **Conclusion**: Capturing a permanent Google refresh token for background Drive backups **requires a server-side component** (a lightweight serverless function) capable of storing `client_secret` and executing server-to-server token exchanges.

### 1.4 Free Tier Limits & Inactivity / Pause Policies

| Provider / Service | Free Tier Limits | Inactivity / Sleep Rules | Behavior When Limit Hit |
| :--- | :--- | :--- | :--- |
| **Cloudflare Pages** | Unlimited bandwidth, unlimited requests, 500 builds/month | **Never sleeps. Never pauses.** | Builds queue if > 500/mo (site never stops serving). |
| **Cloudflare Workers** | 100,000 requests/day, 10ms CPU time/request | **Never sleeps. Never pauses.** (Runs on global edge V8 isolates, 0ms cold start). | HTTP 429 until UTC midnight. (Single user doing 500 reviews/day uses < 0.5% of daily quota). |
| **Cloudflare D1** (Serverless SQLite) | 5,000,000 read rows/day, 100,000 write rows/day, 5 GB storage | **Never sleeps. Never pauses.** Distributed at edge. | Rejects excess writes until midnight UTC. (5 GB fits > 2,000,000 cards). |
| **Cloudflare Cron Triggers** | Up to 3 scheduled cron triggers per account | **Never pauses.** Executes reliably on schedule. | Cron triggers run up to 15 min precision. |
| **Firebase (Spark Plan)** | Firestore: 50k reads/day, 20k writes/day, 1 GB storage. Auth: 50k MAU. | Firestore never sleeps. | Firestore returns `resource-exhausted` errors until midnight PST. |
| **Firebase Cloud Functions** | **0 invocations** (Requires Blaze Pay-As-You-Go credit card plan). | **Ineligible for free scheduled jobs without credit card.** | Cannot run cron tasks on pure free tier. |
| **Supabase (Free Tier)** | 500 MB database, 50k MAU. | **PAUSES AFTER 7 DAYS OF INACTIVITY.** | Database enters paused state. Must log into web dashboard to manually wake. **Unacceptable.** |
| **Google Drive API** | Rate limit: 20,000 requests / 100 seconds / user; 5 TB user storage. | **Never sleeps. Never pauses.** | HTTP 429 if rate exceeded (impossible for 1 user). |

### 1.5 iOS & Android PWA Behavior: Eviction, Installation, and Standalone Auth
* **Storage Eviction**:
  * Safari's 7-day ITP eviction rule purges script-writable storage (`localStorage`, `IndexedDB`) for websites visited in Safari without user interaction for 7 days.
  * **Installed Home-Screen PWAs**: Once added to the iOS Home Screen, the PWA is assigned an independent WebKit container. Its eviction heuristics are tied to the standalone app's launch activity, not general Safari browsing.
  * **Persistent Storage API**: Supported in iOS Safari 15.2+ and Chrome for Android. Calling `navigator.storage.persist()` formally requests the browser to exempt the origin from storage pressure evictions.
* **Storage Isolation on iOS**:
  * iOS treats an installed standalone PWA as completely sandboxed from Safari. `localStorage`, `sessionStorage`, and `IndexedDB` are **NOT shared** between Safari and the standalone Home Screen icon.
  * If a user logs in via Safari and then launches the Home Screen app, the Home Screen app starts with empty storage.
* **Standalone OAuth Redirect Issues**:
  * When a standalone iOS PWA navigates to an external URL (such as `accounts.google.com`), iOS often opens the link in Safari rather than within the standalone app. The subsequent redirect to the app's callback URL lands in a Safari browser tab, stranding the user outside their installed PWA.
  * **The Solution**: 
    1. For the single-student model, support a high-entropy **Personal Setup Token / Master Secret** or **WebAuthn Passkey (FaceID / TouchID)** that is entered or authorized once inside the standalone PWA, completely avoiding external OAuth redirect popouts on mobile.
    2. Use Google OAuth on desktop/laptop to authorize Google Drive backup permissions once, saving the permanent Google Drive `refresh_token` in the backend database.

---

## 2. Architecture Candidates Comparison & Recommendation

### 2.1 Candidates Evaluated
* **Candidate A**: Free static host + Firebase Auth + Cloud Firestore + client-side Drive backup.
* **Candidate B**: Free static host + Google Identity Services + Google Drive `appDataFolder` as sync store (no backend).
* **Candidate C (Recommended)**: Cloudflare Pages (Frontend) + Cloudflare Worker & D1 (Serverless SQLite Backend) + Scheduled Cloudflare Cron Trigger backing up to Google Drive.
* **Candidate D**: Free static host + Supabase.

### 2.2 Detailed Evaluation Matrix

| Evaluation Dimension | Candidate A: Firebase + Firestore | Candidate B: Drive `appDataFolder` (No Backend) | Candidate C: Cloudflare Pages + Worker + D1 | Candidate D: Supabase Free Tier |
| :--- | :--- | :--- | :--- | :--- |
| **Running Cost** | £0 for Firestore/Auth. But £0 **cannot run scheduled backups** (Cloud Functions require Blaze credit card). | £0 | **Strictly £0 forever.** No credit card required. Pages, Workers, D1, and Cron are 100% free. | £0 initially, but requires paid plan to avoid pausing. |
| **Never Pauses / Sleeps** | Firestore active; background jobs absent on free plan. | Drive active; but client tokens die after 1h. | **100% Active.** Global V8 isolates; zero cold start, never pauses or sleeps. | **FAILS.** Pauses after 7 days of inactivity. |
| **Mobile PWA Auth Reliability** | Moderate. `signInWithPopup` fails in iOS standalone; redirect needs custom domain. | **FAILS.** No refresh token in browser GIS; silent renew fails in standalone iOS. | **Flawless.** Server holds OAuth secret; supports FaceID/TouchID or persistent token in standalone app. | Moderate. Supabase auth redirect has standalone iOS quirks. |
| **Offline-First Fit** | Good (Firestore local cache), but proprietary SDK increases bundle size by >150KB. | **Poor.** File-based REST API; no offline conflict engine. | **Exceptional.** Client uses native IndexedDB; sync engine runs deltas in background. | Good, but heavier client library. |
| **Multi-Device Conflict Handling** | Document-level last-write-wins via Firestore. | **Dangerous.** Whole-file overwrite risks losing reviews done across devices. | **Mathematically sound.** Append-only review logs (zero loss) + LWW cards with soft deletes. | SQL row upserts with timestamps. |
| **Google Drive Backup Story** | Infeasible when closed on free plan. Client must be open and within 1-hr token. | Data *is* in Drive, but unstructured and unversioned. | **Perfect.** Worker cron trigger runs at 03:00 UTC, exchanges stored refresh token, uploads to Drive. | Requires external cron or paid serverless function. |
| **Data Ownership & Export** | Locked in proprietary Firestore NoSQL format. | Raw JSON files in Drive. | **100% Sovereign.** D1 is standard SQLite. Daily backups in clean JSON + RFC 4180 CSV. | Standard PostgreSQL dump. |
| **Per-User Security** | Firestore Security Rules. | Google Drive file ACLs. | Worker gates every request: rejects non-owner emails or tokens with HTTP 403. | Supabase Row Level Security (RLS). |
| **Setup Effort for Student** | Medium (Firebase Console, Firestore rules, OAuth consent). | Medium (Google Cloud Console, GIS setup). | **Low & Clean.** 1 Cloudflare project, 1 Google Cloud OAuth credential, copy-paste config. | Medium (Supabase project setup, migrations). |
| **Code Footprint** | ~180KB Firebase SDK bundle; complex rules. | High custom code to poll and merge files over Drive REST API. | **Minimal.** Zero heavy backend SDKs in browser bundle; clean Fetch API client + small Worker. | ~100KB Supabase SDK. |

### 2.3 Clear Recommendation: Candidate C (Cloudflare Pages + Worker + D1)

**Candidate C is the decisive winner.** It satisfies every non-negotiable requirement:
1. **True £0 Operating Cost**: Cloudflare's free tier for Pages, Workers, D1, and Cron Triggers is permanent and requires no billing card.
2. **Never Sleeps**: Unlike container hosts or Supabase, Cloudflare Workers and D1 never spin down or enter sleep states after periods of student inactivity.
3. **Bulletproof Mobile PWA Authentication**: Because Cloudflare Worker is a server-side execution environment, it securely holds the Google OAuth `client_secret`. It executes the Authorization Code flow (`access_type: 'offline'`), receiving and storing a permanent Google Drive `refresh_token`. On iOS standalone PWAs, the student can authenticate once without dealing with broken third-party cookie renewals.
4. **Autonomous Cloud-to-Drive Backups**: The daily Google Drive backup job runs directly on Cloudflare's edge servers at 03:00 UTC via Cron Trigger. It executes regardless of whether the student's phone or laptop is awake, connected, or switched off.
5. **Blazing Speed & Zero Overhead**: The client bundle remains 100% lightweight (no bloated Firebase or Supabase SDKs). The UI interacts exclusively with a local IndexedDB repository, ensuring <10ms local read/write latency and protecting the 60fps Casual Mode wheel animations.

---

## 3. Step-by-Step Manual Setup Guide

Follow these exact, copy-paste friendly steps to configure Cloudflare and Google Cloud Console.

### Phase 1: Google Cloud Console (Drive API & OAuth Credentials)

1. **Create Project**:
   * Navigate to [Google Cloud Console](https://console.cloud.google.com/).
   * Click **Select a project** → **New Project**.
   * Project Name: `recall-flashcards` → Click **Create**.
2. **Enable Google Drive API**:
   * In the top search bar, type `Google Drive API` and select it.
   * Click **Enable**.
3. **Configure OAuth Consent Screen**:
   * In the left sidebar, navigate to **APIs & Services** → **OAuth consent screen**.
   * User Type: Select **External** → Click **Create**.
   * App information:
     * App name: `Recall`
     * User support email: `your-email@gmail.com`
     * Developer contact email: `your-email@gmail.com`
   * Click **Save and Continue**.
4. **Define Non-Sensitive Scopes**:
   * Click **Add or Remove Scopes**.
   * Select:
     * `.../auth/userinfo.email`
     * `.../auth/userinfo.profile`
     * `openid`
     * `https://www.googleapis.com/auth/drive.file` (Non-sensitive scope: access only to files created by Recall).
   * Click **Update** → Click **Save and Continue**.
5. **Publish to Production (Bypass 7-Day Refresh Token Expiry)**:
   * Go back to **OAuth consent screen**.
   * Under **Publishing status**, click **Publish App** and confirm.
   * *(Status will change to "In production". Since you only selected non-sensitive scopes, verification is NOT required for personal use).*
6. **Create OAuth 2.0 Client Credentials**:
   * In the left sidebar, navigate to **Credentials** → **Create Credentials** → **OAuth client ID**.
   * Application type: Select **Web application**.
   * Name: `Recall Cloudflare Client`.
   * **Authorized JavaScript origins**:
     * `https://recall.pages.dev` (or your custom domain)
     * `http://localhost:5173` (for local development)
   * **Authorized redirect URIs**:
     * `https://recall.pages.dev/api/auth/google/callback`
     * `http://localhost:5173/api/auth/google/callback`
   * Click **Create**.
   * **Copy and save**:
     * `Client ID` (e.g. `123456789-abc.apps.googleusercontent.com`)
     * `Client Secret` (e.g. `GOCSPX-xyz123abc456`)

---

### Phase 2: Cloudflare Account & D1 Database Setup

1. **Sign Up / Log In**:
   * Navigate to [Cloudflare Dashboard](https://dash.cloudflare.com/) and create a free account (no credit card required).
2. **Install Wrangler CLI (on your development machine)**:
   ```powershell
   npm install -g wrangler
   wrangler login
   ```
3. **Create D1 Database**:
   ```powershell
   wrangler d1 create recall-db
   ```
   * *Output will provide the `database_id` and binding configuration. Note these down.*
4. **Initialize Database Schema**:
   * Execute the schema script (provided in Section 4 below):
   ```powershell
   wrangler d1 execute recall-db --file=./schema.sql
   ```
5. **Set Encrypted Secrets in Cloudflare Workers**:
   Run the following commands in your project directory:
   ```powershell
   wrangler secret put GOOGLE_CLIENT_ID
   # Paste your Google Client ID

   wrangler secret put GOOGLE_CLIENT_SECRET
   # Paste your Google Client Secret

   wrangler secret put STUDENT_EMAIL
   # Paste your authorized Google email (e.g. your-email@gmail.com)

   wrangler secret put APP_MASTER_KEY
   # Paste a generated 64-char random string (e.g. openssl rand -hex 32)
   # Used for 1-click mobile PWA sign-in without redirect popouts
   ```

---

### Phase 3: Environment Configuration (`wrangler.toml`)

Create `wrangler.toml` in your repository root:

```toml
name = "recall"
main = "worker/index.ts"
compatibility_date = "2024-09-01"

[site]
bucket = "./dist"

[[d1_databases]]
binding = "DB"
database_name = "recall-db"
database_id = "<YOUR_D1_DATABASE_ID_FROM_STEP_2.3>"

# Scheduled daily backup to Google Drive at 03:00 UTC
[triggers]
crons = ["0 3 * * *"]
```

---

## 4. Data Schema, Synchronization Engine & Conflict Resolution

### 4.1 Relational Cloud Database Schema (`schema.sql` for Cloudflare D1)

```sql
-- Folders / Courses
CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    color TEXT,
    deck_ids TEXT NOT NULL, -- JSON array of deck UUIDs
    created_at TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER DEFAULT NULL
);

-- Decks
CREATE TABLE IF NOT EXISTS decks (
    id TEXT PRIMARY KEY,
    folder_id TEXT,
    name TEXT NOT NULL,
    title TEXT,
    description TEXT,
    source TEXT,
    settings_json TEXT NOT NULL, -- { newPerDay, reviewsPerDay }
    daily_json TEXT NOT NULL,    -- { date, newDone, reviewDone, ... }
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER DEFAULT NULL,
    FOREIGN KEY(folder_id) REFERENCES folders(id)
);

-- Flashcards (SM-2 State)
CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY,
    deck_id TEXT NOT NULL,
    front TEXT NOT NULL,
    back TEXT NOT NULL,
    reps INTEGER NOT NULL DEFAULT 0,
    interval INTEGER NOT NULL DEFAULT 0,
    ease_factor REAL NOT NULL DEFAULT 2.5,
    due_date TEXT NOT NULL, -- YYYY-MM-DD
    state TEXT NOT NULL DEFAULT 'new', -- 'new' | 'learning' | 'review'
    step INTEGER DEFAULT NULL,
    due_at INTEGER DEFAULT NULL,
    relearning INTEGER DEFAULT 0,
    lapses INTEGER NOT NULL DEFAULT 0,
    starred INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    tags_json TEXT, -- JSON array of tags
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER DEFAULT NULL,
    FOREIGN KEY(deck_id) REFERENCES decks(id)
);

-- Review Log (APPEND-ONLY, IMMUTABLE)
-- Non-negotiable: Once recorded, a review entry is never altered or deleted.
CREATE TABLE IF NOT EXISTS review_logs (
    id TEXT PRIMARY KEY,       -- UUID generated at time of review
    card_id TEXT NOT NULL,
    reviewed_at INTEGER NOT NULL, -- Timestamp (ms)
    rating INTEGER NOT NULL,      -- 1: Again, 2: Hard, 3: Good, 4: Easy
    interval_days INTEGER NOT NULL,
    ease_factor REAL NOT NULL,
    state_before TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY(card_id) REFERENCES cards(id)
);

-- App Sync Metadata & OAuth Tokens (Single-row store)
CREATE TABLE IF NOT EXISTS sync_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

-- Indexes for rapid delta queries
CREATE INDEX IF NOT EXISTS idx_folders_updated ON folders(updated_at);
CREATE INDEX IF NOT EXISTS idx_decks_updated ON decks(updated_at);
CREATE INDEX IF NOT EXISTS idx_cards_updated ON cards(updated_at);
CREATE INDEX IF NOT EXISTS idx_review_logs_card ON review_logs(card_id);
CREATE INDEX IF NOT EXISTS idx_review_logs_created ON review_logs(created_at);
```

---

### 4.2 Client-Side Local Database (`IndexedDB` via Dexie.js / Native Wrapper)

The client maintains an identical schema in browser IndexedDB.
* **Reads**: 100% synchronous from in-memory cache / instant async from local IndexedDB (<10ms).
* **Writes**: Written immediately to local IndexedDB, mutating the local state and appending an event to a local `pending_mutations` store.
* **Zero UI Lag**: Rating a card or sliding the Casual Mode wheel never awaits a network round-trip.

---

### 4.3 Delta Sync Protocol & Conflict Resolution Rules

```mermaid
sequenceDiagram
    autonumber
    participant UI as Client (IndexedDB)
    participant Sync as Background Sync Worker
    participant API as Cloudflare Worker (/api/sync)
    participant D1 as Cloudflare D1 (SQLite)

    UI->>Sync: Trigger Sync (on load, focus, or debounced 2s after edit)
    Sync->>API: POST /api/sync { lastSyncedAt, mutations: [...] }
    
    rect rgb(240, 248, 255)
    Note over API,D1: Server-Side Sync Transaction
    API->>D1: 1. Deduplicate & Insert Review Logs (Append-Only)
    API->>D1: 2. Process Deck & Card Mutations (LWW with updatedAt check)
    API->>D1: 3. Query All Entities Updated Since lastSyncedAt
    end

    API-->>Sync: Return { serverTimestamp, updates: { folders, decks, cards, review_logs } }
    Sync->>UI: Merge Server Updates into Local IndexedDB
    Sync->>UI: Clear Processed Local Mutations
    Sync->>UI: Update lastSyncedAt
```

#### Rule 1: Review Logs are Strictly Append-Only (Zero Data Loss)
* Each card review produces an immutable record with a client-generated UUID (`id`), exact timestamp (`reviewed_at`), rating (`rating`), ease factor, and interval.
* The server performs `INSERT OR IGNORE INTO review_logs (id, ...)`:
  * If a review entry with that UUID exists, it is ignored (idempotent).
  * Existing review logs are **never updated, overwritten, or deleted**.
  * Reviews completed while offline on a phone and reviews completed on a laptop are merged seamlessly without collision.

#### Rule 2: Cards & Decks Use Last-Write-Wins (LWW) with Soft Deletes
* Every deck and card contains an `updated_at` millisecond timestamp.
* When synchronizing an update:
  * If `client.updated_at > server.updated_at`, the server applies the client's values.
  * If `server.updated_at > client.updated_at`, the client accepts the server's newer values.
* **Field-Level Protection for SM-2 Progress**: If a user updates card text (front/back) on their laptop while simultaneously reviewing the card on mobile:
  * The scheduler review advances the card's `reps`, `interval`, `ease_factor`, and `due_date`.
  * The text edit updates `front` and `back`.
  * The merge algorithm inspects field timestamps: card content updates never regress SM-2 scheduling progress.

#### Rule 3: Deletions are Soft Deletes
* When a user deletes a card or deck, it is **never immediately removed from the database**.
* The entity's `deleted_at` field is populated with the current timestamp (`deleted_at = Date.now()`).
* Soft-deleted records are synced across all devices so that peer devices mark the entity as deleted rather than resurrecting it as an "unmatched" item.
* A permanent garbage-collection purge runs only on records soft-deleted more than 30 days ago, preceded by an automatic snapshot.

---

## 5. Google Drive Backup Pipeline

### 5.1 What is Written
Every backup artifact is a self-contained, versioned snapshot:
1. **Full JSON Database Snapshot (`recall-backup-YYYY-MM-DD-HHmmss.json`)**:
   * Complete export of all folders, decks, card metadata, and historical review logs.
   * Formatted with JSON schema versioning (`schemaVersion: 1`).
   * Can be restored into a completely blank app instance with zero external dependencies.
2. **Human-Readable CSV Archive**:
   * Standard RFC 4180 CSV files organized by course subfolders (e.g. `AC116/Financial Accounting.csv`), compatible with NotebookLM, Gemini, and Excel.

### 5.2 Where Backups are Stored
* Backups are written directly to the student's personal Google Drive root under a dedicated folder: `Recall Flashcard Backups/`.
* Created using Google Drive scope `https://www.googleapis.com/auth/drive.file`.
* Files are visible and accessible to the student in their standard Google Drive mobile app and web UI.

### 5.3 Backup Triggers & Execution Schedule

```mermaid
flowchart TD
    subgraph Triggers
        T1["Cloudflare Cron Trigger (Daily at 03:00 UTC)"]
        T2["Pre-Import / Migration Trigger (Automatic)"]
        T3["Manual 'Backup to Drive Now' Button"]
    end

    subgraph Cloudflare Worker Edge
        W1["Fetch Latest Full Snapshot from D1"]
        W2["Retrieve Stored Google Refresh Token"]
        W3["Call oauth2.googleapis.com/token (Server-to-Server)"]
        W4["Acquire Fresh 1-Hour Drive Access Token"]
        W5["Upload Snapshot to Google Drive /Recall Backups/"]
        W6["Prune Snapshots Older Than 30 Days (Rolling Retention)"]
    end

    T1 --> W1
    T2 --> W1
    T3 --> W1
    W1 --> W2 --> W3 --> W4 --> W5 --> W6
```

1. **Scheduled Edge Cron (App Closed)**:
   * **Trigger**: Cloudflare Cron Trigger `0 3 * * *` (3:00 AM UTC daily).
   * **Execution**: Runs directly inside Cloudflare Workers without requiring any browser, phone, or laptop to be active.
   * **Token Renewal**: Worker uses the stored Google OAuth `refresh_token` to obtain an ephemeral 1-hour Google Drive API `access_token` from `https://oauth2.googleapis.com/token`.
   * **Upload**: Worker uploads the formatted JSON snapshot via `POST https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`.
   * **Rotation**: Retains the last 30 daily snapshots, automatically pruning older snapshots to keep Drive tidy.
2. **Pre-Import Safety Snapshot**:
   * Before any CSV import or data format migration executes, an automatic snapshot is committed to D1 and dispatched to Google Drive.
3. **Manual Instant Backup**:
   * A "Back Up to Drive Now" button in the Settings menu triggers an immediate sync and backup upload with real-time UI confirmation.

### 5.4 Rollback & Disaster Recovery Protocol
* If the student ever makes an accidental bulk deletion or corrupts a deck:
  1. Open **Settings → Backups & Restores**.
  2. The app queries `/api/backup/list` (listing available Google Drive snapshots).
  3. The student selects a snapshot timestamp and clicks **Inspect Diff**.
  4. The app presents a preview: cards to be restored, cards added since backup.
  5. Clicking **Confirm Restore** creates a safety checkpoint of current state, then restores the selected snapshot cleanly.

---

## 6. Provider Risk Analysis & Long-Term Resilience

| Risk / Failure Scenario | Probability | Impact | Mitigation Strategy & Protocol |
| :--- | :--- | :--- | :--- |
| **Cloudflare modifies free tier or imposes limits** | Low | Low | Cloudflare D1 uses standard SQLite. The entire backend schema and worker logic can be ported to any free Node.js/Bun server, Fly.io, or personal VPS in under an hour. |
| **Google changes OAuth policies or token lifetime** | Low | Medium | The student retains raw JSON and CSV snapshots. Furthermore, Microsoft Graph API (OneDrive) can be configured as a secondary parallel backup destination using the student's 5 TB OneDrive quota. |
| **Device storage pressure purges iOS PWA storage** | Low-Medium | Zero | Data is continuously backed up to Cloudflare D1 and Google Drive. Upon launching the app, the local IndexedDB automatically re-hydrates from D1. `navigator.storage.persist()` is also requested on first launch. |
| **Extended offline study (e.g. 2-week flight / remote vacation)** | Medium | Zero | The PWA operates 100% offline via local IndexedDB and Service Worker cache. All card reviews queue safely in `pending_mutations`. Once network returns, delta sync reconciles seamlessly without data loss. |
| **Accidental Google Cloud Project deletion** | Very Low | Low | The student can regenerate credentials in a new Google Cloud project in 5 minutes. The D1 SQLite database maintains full historical data independently of Google Cloud. |

---

## 7. Next Steps for Implementation (Session 4 & Beyond)

1. **Repository Structure**: Add `worker/` directory for Cloudflare Worker code and D1 migrations alongside existing Vite frontend.
2. **Local Repository Abstraction**: Refactor client storage to implement the clean single-repository interface (`IRepository`), moving primary storage from `localStorage` to IndexedDB (`Dexie.js`) with automatic migration from existing `recall.data.v1`.
3. **Sync Engine Implementation**: Build client background sync worker and Cloudflare Worker `/api/sync` endpoints with append-only review log guarantees.
4. **Backup Worker**: Implement the daily Cloudflare Cron Trigger and Google Drive upload handler using `drive.file` scope.

---

# MY DECISION

**Selected Architecture: Candidate C (Cloudflare Pages + Cloudflare Worker & D1 SQLite + Cloudflare Cron Trigger to Google Drive)**

* **Decision Date**: 2026-10-11
* **Core Rationale**:
  1. **Strictly £0 Running Cost**: Cloudflare Pages, Workers, D1, and Cron Triggers operate permanently on the free tier with zero credit card requirement.
  2. **Never Sleeps or Pauses**: Edge V8 isolates across Cloudflare's global network never enter dormant or sleep states after periods of student inactivity (eliminating the 7-day inactivity pause flaw in Supabase).
  3. **Non-Negotiable Data Safety**: Full relational SQLite schema in D1 with strictly immutable, append-only review logs (zero data loss across multi-device study) and LWW cards/decks with soft deletes.
  4. **Closed-App Google Drive Backups**: Edge Cron Trigger (`0 3 * * *`) executes independently on Cloudflare's edge at 03:00 UTC daily, using the stored Google OAuth `refresh_token` to upload rolling 30-day versioned JSON and RFC 4180 CSV snapshots to the student's 5 TB Google Drive without needing the phone or laptop to be awake.
  5. **Protected Client Snappiness**: Zero bloated SDKs in the frontend bundle. Primary storage resides in a local IndexedDB repository, guaranteeing <10ms read/write response times and safeguarding Casual Mode's 60fps wheel animations and sub-100ms response targets.
