# Screen 08 — Google Drive Sync, Storage & System States

*Presentation: Centered/bottom `Sheet` (Drive Connect, Storage Full, Version History), Modal `Dialog` (Account Merge, Sign-Out Confirm), anchored `Popover` (Sync Status), non-modal `ReconnectChip` & `SafetyBanner` surfaces*  
*PRD IDs: `SYNC-1`, `SYNC-2`, `SYNC-3`, `SYNC-4` (P1), `SYNC-5` (P1), `APP-1`, `SET-2`*  
*Mockups: [`../mockups/sync.html`](../mockups/sync.html), [`../mockups/states.html`](../mockups/states.html)*

---

> Amended 2026-12-08 (B10 R7): the English HWR model download is ≈ 83 MB (model plus ONNX Runtime).

## 1. Google Drive Connect Sheet, Account Merge & Missing Permission (`SYNC-2`, `R2a`, `R2m`)

### 1.1 Drive Connect Sheet
- **When Shown:** Triggered from Settings → Sync & Storage (**Turn on sync**), Library first-run (**Restore from Google Drive**), or Library sidebar footer. Never forced on launch.
- **Plain-Language Trust Guarantees (Zero Jargon, `R8`):**
  - Headline: **"Sync with your Google Drive"**
  - Three concise bullets paired with `32×32` tinted icon badges (`folder-open`, `shield-check`, `cloud-off`):
    1. **Visible NotEnoughNotes folder** in your own Google Drive (with readable PDF exports inside). *(No monospace folder paths.)*
    2. **Only files this app creates** — NotEnoughNotes never sees or touches your other Google Drive files.
    3. **Works 100% offline** — every stroke saves to this iPad first and merges automatically when you're online.
- **Actions:** Single primary **`Connect Google Drive`** (`44 pt` filled CTA), secondary **`Not now — keep on this iPad`**.

### 1.2 Account Binding / Merge Dialog (`R2a`, ADR-0004 §10)
- **Trigger:** Signing in with a different Google account than the account previously bound to this library.
- **Dialog (`role="alertdialog"`, initial focus on `Cancel`):**
  - Title (verbatim): **`"Merge this iPad's notes into {email}'s Google Drive?"`**
  - Body: **`"Nothing is deleted. Choosing Cancel keeps sync turned off."`**
  - Actions (`44 pt` buttons): **`Merge`** (primary filled) / **`Cancel`** (secondary).
- **VoiceOver:** Polite announcement on confirm or cancel; never merges silently.

### 1.3 Missing Drive Folder Permission (`R2m`, ADR-0004 §13.1)
- **Trigger:** User signs in with Google but does not grant access to NotEnoughNotes' own Drive folder (`drive.file` granular consent unchecked).
- **UI (`SafetyBanner` / inline sheet card, `status.warning`):**
  - Title: **`"NotEnoughNotes needs access to its own Drive folder"`**
  - Body: `"It can only see files NotEnoughNotes creates, never the rest of your Drive."`
  - Primary Action (`44 pt` filled button): **`Try again`**.

---

## 2. Sync Status Contract, Popover & Non-Modal Reconnect (`SYNC-3`, `R1`, `R3`)

Follows [`ia.md §4.1`](../ia.md#41-google-drive-sync-status-contract-adr-0004-14-d2f-r1) (`off | syncing | synced | offline | reconnect | error`, precedence **`error > reconnect > offline > syncing > synced`**):
- **"Saved"** = committed on this iPad; **"Backed up"** = confirmed on Google Drive. Never mix these two words.
- **Editor placement by width class (exact rows in [`toolbar-rows.json`](../toolbar-rows.json)):**
  - `off`: no chip anywhere in the editor (Library sidebar footer renders the **`Turn on sync`** (`sync.turnOn`) row; Settings → Sync shows `"Sync is off"` (`sync.off`) + **`Turn on sync`**).
  - `≥ 1366 pt`: full text + icon chip (`"Synced"`, `"Syncing…"`, `"Offline"`, `"Reconnect Google Drive"`, `"Sync needs attention"`).
  - `912–1365 pt`: short text + icon chip (`"Synced"`, `"Syncing…"`, `"Offline"`, `"Reconnect"` with `aria-label="Reconnect, Google Drive"`, `"Sync issue"` with `aria-label="Sync issue, sync needs attention, sync details"`).
  - `507–911 pt`: `44×44` icon-only status button with a distinct icon shape per state (`cloud-check`, `refresh-cw`, `cloud-off`, `cloud-exclamation-point`, `triangle-exclamation-point`) and accessible name starting with the state text (`"Synced, sync details"`, `"Reconnect Google Drive"`).
  - `compact` (`320–506 pt`): no chip — the More button shows a badge for `reconnect` and `error` only (never `off` or `syncing`), and the first row of the More sheet displays the current state with its action.
- **Sync Status Popover (`width: 348 pt`, `max-height: 60vh` scrollable, Lavender Glass — `ADR-0004 §14`):**
  - Account email (`maya.patel@gmail.com`) + semantic status badge (`icon + text`).
  - Reassurance + timestamps: **`"All changes saved on this iPad"`** and **`"Backed up to Google Drive {time}"`**.
  - Pending changes & files count, current activity, and any active **problems with `44 pt` filled action buttons** (never text links):
    - `reconnect`: *"Google Drive needs you to sign in again. Your notes stay saved on this iPad — tap below whenever you're ready to resume backup."* + **`Reconnect Google Drive`** (`44 pt` filled).
    - `error` — **Google Drive full (`R2b`):** *"Your Google Drive is full"* / *"Your notes stay safe on this iPad."* + **`Manage Google Drive storage`** (`44 pt` filled). Retried every 30 min. Distinct from iPad Storage full!
    - `error` — **Folder trashed / deleted:** *"Your NotEnoughNotes folder is in Google Drive's trash"* (**`Restore it`** / **`Use a new folder`**) or deleted (**`Use a new folder`**).
    - Per-notebook problems listed cleanly as rows (read-only newer schema, newer sync format, quarantined file with **`Retry now`**).
  - Footer actions: **`Sync now`** (`44 pt`), **`Version history`**, **`Sync settings`**.
- **VoiceOver:** Transitions to `error`, `reconnect`, and `offline` announce through the app's single **polite** live region; `syncing` flicker is never announced.

---

## 3. Version History (`SYNC-4`, P1, `R13`)

Version History sheet splits snapshots cleanly into **two explicit sections** so local and cloud retention are never mixed:
1. **On this iPad** *(ADR-0003 §10: last 20 snapshots + 7 daily)* — works 100% offline.
2. **On Google Drive** *(ADR-0004 §11: latest + 7 daily + 8 weekly + 12 monthly)* — fetched on demand when online.
- Every snapshot row shows date/time and device name (*"Today, 3:40 PM · iPad Air"*) and one primary action: **`Restore as copy`** (creates `"MATH 204 (restored Dec 6, 3:40 PM)"` with new IDs — never overwrites the live notebook).

---

## 4. Complete System States Board (`mockups/states.html`, `R2`)

All system states use plain language (zero developer badges, zero error codes, zero internal jargon) and are covered on the States Board and dedicated shots:
1. **Can't save (`R2l`)** — persistent banner after 2 s of save errors + **`Export notebook`** from memory + **`Retry`** (writing stays possible).
2. **iPad storage is full (`R2l`)** — dedicated sheet (`"iPad storage is full"`) with guidance + **`Empty Trash`** / **`Remove handwriting model`** / **`Export notebook`** (user data is never deleted to make room).
3. **Google Drive is full (`R2b`)** — problem card (*"Your notes stay safe on this iPad."*) + **`Manage Google Drive storage`**.
4. **Sync needs attention (`R1`)** — ADR-0004 §14 error state (folder trashed/deleted, Drive full, update needed, >30 min failure).
5. **Offline (`R1`)** — `"Offline · 4 changes saved on this iPad"` + **`View pending`**.
6. **Syncing (`R1`)** — `"Syncing…"` (plain language: *"Backing up 3 notebooks to Google Drive."*).
7. **Per-notebook & library read-only badges (`R2c`)** — Read-only newer schema (per-notebook `"Update NotEnoughNotes to edit this notebook"`, `state.readOnlyBanner`; library-level `"Update NotEnoughNotes to edit your library"`, `library.readOnlyLibrary`), newer sync format (`"Update NotEnoughNotes to sync this notebook"`), and quarantined file (`"Nothing on this iPad was lost. NotEnoughNotes will retry automatically."`, `sync.quarantinedBody` + **`Retry now`**).
8. **Another tab updated (`R2e`)** — persistent banner `"NotEnoughNotes was updated in another tab"` + **`Reload`**.
9. **Update available (idle-only, `APP-1`)** — `"Update ready"` + **`Reload`** / **`Later`**.
10. **Resume recording (`R2f`)** — non-modal `"Recording paused when you left the app"` / `"Everything up to that point is saved."` + **`Resume recording`** / **`Dismiss`**.
11. **Moved to Trash on another device (`R2d`)** — one-time toast `"{title} was moved to Trash on another device"` + **`Restore`** (`≥ 8 s`, pauses on hover/focus).
12. **Recovered content (`R2h`)** — `"Recovered {title}"`, `"Recovered notebook"`, `"Recovered recording – {date}"` + **`Move to folder…`** / **`Keep`**.
13. **Missing-blob placeholders (`R2g`)** — `"Downloading…"`, `"Available when online"`, `"Not uploaded yet from {device}"`.
14. **Import error (`PDF-1`)** — `"Couldn't import 'Scan_09.pdf' — the file appears damaged or unsupported."` *(separate from handwriting model download!)*.
15. **Handwriting model download & recognition (`R2n`)** — dedicated card (*"Downloading English handwriting model · 38 of 83 MB · Runs on this iPad"* + **`Cancel`**; *"Recognizing handwriting · 4 of 8 pages"*).
