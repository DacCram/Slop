# Cloud Architecture, Free-Tier Limits, and Deployment Guide

> **Recall Cloud Deployment & Synchronization Documentation** (Session 4B)
> **Stack**: Cloudflare Pages (Frontend PWA) + Cloudflare Worker & D1 (Edge SQLite Backend) + Scheduled Edge Cron Trigger (Google Drive Backups).

---

## 1. Free-Tier Quota & Headroom Calculations

The Recall synchronization engine is designed with zero ongoing operating costs (£0/month) and zero server dormancy/sleep pauses.

### Daily Profile: Heavy Study Day
* **Usage model**: 200 cards reviewed on mobile phone (e.g. morning commute) + 200 cards synced and reviewed on laptop (evening session), with 20 newly imported cards.
* **Write activity**:
  - 200 review logs (append-only immutable rows)
  - 200 card state updates (scheduling, reps, interval, ease factor)
  - 2 deck/folder counter updates
  - 20 new cards added
  - Total writes: **~422 to 800 row writes/day**.
* **Read activity**:
  - Delta high-water mark queries (`WHERE updated_at > ? OR synced_at > ?`): **~500 to 1,000 row reads/day**.
* **Request activity**:
  - Debounced background sync (2,000ms debounce interval): **~20 to 50 sync API calls/day**.

### Cloudflare Free Tier Comparison & Headroom

| Metric | Free Tier Quota | Heavy Day Usage | Headroom Remaining |
| :--- | :--- | :--- | :--- |
| **D1 Write Rows** | 100,000 writes / day | ~800 writes | **99.2% free headroom** |
| **D1 Read Rows** | 5,000,000 reads / day | ~1,000 reads | **>99.98% free headroom** |
| **D1 Storage** | 5 GB database storage | ~5 MB (10,000 cards) | **99.9% storage headroom** |
| **Worker Requests** | 100,000 requests / day | ~50 requests | **>99.9% request headroom** |
| **Cloudflare Pages** | Unlimited bandwidth & requests | Static assets | **Unlimited** |
| **Google Drive Quota** | 5 TB educational quota | ~15 MB (30 rolling daily snapshots) | **>99.999% Drive headroom** |

### Write Batching & Statement Limits
* D1 transactions enforce a statement batch limit. `worker/d1Store.ts` automatically chunks statement batches into atomic slices of **100 statements** (`BATCH_CHUNK = 100`).
* Writes are debounced locally in `CloudSyncAdapter` by 2,000ms, preventing per-keystroke or rapid review thrashing.
* Reviews are append-only with `INSERT OR IGNORE`, making repeated sync operations strictly idempotent.

---

## 2. Backup Runner Mechanism & Limits

### How Closed-App Backups Execute
* **Mechanism**: Autonomous Edge Cron Trigger (`0 3 * * *` = 03:00 UTC daily) configured in `wrangler.toml`.
* **Execution**: Runs directly inside Cloudflare Workers without requiring the phone, laptop, or browser to be active.
* **Token Renewal**: The Worker reads `user_meta.google_refresh_token` stored in D1 from the student's one-time desktop Google OAuth sign-in. It exchanges the refresh token with `https://oauth2.googleapis.com/token` for an ephemeral 1-hour access token.
* **Snapshot Generation**: Worker exports the complete user SQLite dataset, formats canonical JSON, computes a standard FIPS SHA-256 checksum, and creates an RFC 4180 CSV export.
* **Drive Upload**: Dispatched via multipart upload to Google Drive API v3 into a dedicated `Recall Backups` folder using the non-sensitive `https://www.googleapis.com/auth/drive.file` scope.
* **Retention**: Keeps rolling 30 daily snapshots, automatically pruning older files to preserve clean folder organization.

### Critical Google OAuth Limits to Know
* **The 7-Day Expiry Trap**: If your Google Cloud project consent screen is left in **"Testing"** status, Google unconditionally revokes refresh tokens after **7 days**, which breaks automated cron backups.
* **Resolution**: You **must** set your Google Cloud OAuth Consent Screen to **"In Production"** (see checklist below). Because Recall only requests the non-sensitive `drive.file` scope, **formal Google app verification is NOT required** for personal use (<100 users).

---

## 3. Deployment Guide

### Deployment Architecture
* **Frontend**: Built via `npm run build` with `sourcemap: false`, deployed to **Cloudflare Pages**.
* **Backend API**: Hosted on **Cloudflare Workers** with **Cloudflare D1**.
* **Routing**: Cloudflare Pages routes `/api/*` to the Worker backend.

### Security Headers & CSP
Security headers are enforced in `public/_headers`:
* `Content-Security-Policy`: Restricts scripts to `'self'`, frames to `'none'` (clickjacking prevention), and outbound connections strictly to origin and Google OAuth endpoints.
* `X-Frame-Options: DENY`
* `X-Content-Type-Options: nosniff`
* `Referrer-Policy: strict-origin-when-cross-origin`
* `Permissions-Policy: camera=(), microphone=(), geolocation=()`

---

## 4. Student Setup Checklist (Items Only You Can Do)

Please complete the following steps in your Google Cloud and Cloudflare accounts:

### Step 1: Configure Google Cloud OAuth
1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project named `Recall Flashcards`.
2. Navigate to **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
3. Navigate to **APIs & Services → OAuth consent screen**:
   - Choose User Type: **External**.
   - App Name: `Recall`.
   - User Support Email: your email.
   - Developer Contact: your email.
   - Scopes: Click **Add or Remove Scopes** and add `https://www.googleapis.com/auth/drive.file`.
   - **Crucial**: Under **Publishing status**, click **Publish App** (switches status from "Testing" to "In Production"). This prevents the 7-day token expiration.
4. Navigate to **APIs & Services → Credentials**:
   - Click **Create Credentials → OAuth client ID**.
   - Application type: **Web application**.
   - Name: `Recall Web Client`.
   - Authorized JavaScript origins: Add `https://<your-pages-subdomain>.pages.dev` and `http://localhost:5173`.
   - Authorized redirect URIs: Add `https://<your-worker-subdomain>.workers.dev/api/auth/google/callback` and `http://localhost:5173/api/auth/google/callback`.
   - Copy your **Client ID** and **Client Secret**.

### Step 2: Initialize Cloudflare D1 Database
1. In your local terminal, ensure you are logged into Wrangler:
   ```powershell
   npx wrangler login
   ```
2. Create your serverless SQLite D1 database:
   ```powershell
   npx wrangler d1 create recall-db
   ```
3. Copy the output `database_id` and paste it into `wrangler.toml` under `[[d1_databases]]`:
   ```toml
   database_name = "recall-db"
   database_id = "your-actual-d1-database-id-here"
   ```
4. Run the schema migration on remote D1:
   ```powershell
   npx wrangler d1 execute recall-db --file=./worker/schema.sql
   ```

### Step 3: Set Worker Secrets
Run the following commands in PowerShell to store your secrets securely in Cloudflare's encrypted vault:
```powershell
npx wrangler secret put GOOGLE_CLIENT_ID
# (Paste your Google Client ID)

npx wrangler secret put GOOGLE_CLIENT_SECRET
# (Paste your Google Client Secret)

npx wrangler secret put APP_MASTER_KEY
# (Generate and paste a random 64-character token; you will also use this to connect your mobile PWA)

npx wrangler secret put STUDENT_EMAIL
# (Paste your authorized Google account email)
```

### Step 4: Deploy Backend Worker & Frontend Pages
1. Deploy the Worker:
   ```powershell
   npx wrangler deploy
   ```
2. Build and deploy the frontend:
   ```powershell
   npm run build
   npx wrangler pages deploy dist --project-name=recall
   ```
3. Open the resulting Pages URL (e.g. `https://recall.pages.dev`), open the **Account** modal in the sidebar footer, and click **Sign in with Google** or enter your **Personal Setup Token**!
