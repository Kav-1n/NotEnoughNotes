# Screen 08 — Google Drive Sync, Storage & System States

*Presentation: Centered/bottom `Sheet` (Drive Connect, Restore, Storage Full, Version History), anchored `Popover` (Sync Status), non-modal `ReconnectChip` & `SafetyBanner` surfaces*  
*PRD IDs: `SYNC-1`, `SYNC-2`, `SYNC-3`, `SYNC-4` (P1), `SYNC-5` (P1), `APP-1`, `SET-2`*  
*Mockups: [`../mockups/sync.html`](../mockups/sync.html), [`../mockups/states.html`](../mockups/states.html)*

---

## 1. Google Drive Connect Sheet (`SYNC-2`)

- **When Shown:** Triggered from Library sidebar footer (*"Connect Google Drive"*), Settings → Sync & Storage, or optionally after completing/skipping Welcome on a new device. Never forced on launch.
- **Plain-Language Trust Guarantees (Zero Jargon):**
  - Headline: **"Sync with your Google Drive"**
  - Three concise bullets paired with `32×32` tinted icon badges (`folder`, `shield-check`, `cloud-off`):
    1. **Visible `NotEnoughNotes/` folder** in your own Google Drive (with readable PDF exports in `Exports/`).
    2. **Only files this app creates** — NotEnoughNotes never sees or touches your other Drive files (`drive.file` non-sensitive scope).
    3. **Works 100% offline** — every stroke commits to this iPad first and merges automatically with zero silent overwrites.
- **Actions:** Single primary **`Connect Google Drive`** CTA (`accent.solid`, initiates redirect OAuth in PWA / `ASWebAuthenticationSession` in Capacitor), calm secondary **`Not now — keep local only`**, and quiet link **`Restoring onto a new iPad?`** (explains signing in automatically discovers `NotEnoughNotes/` and downloads your library).

---

## 2. Sync Status Indicator, Popover & Non-Modal Reconnect Chip (`SYNC-3`)

### 2.1 Indicator Placement
- **Library Sidebar Footer:** Interactive pill (`Synced · 1m ago`, `Syncing 3 changes…`, `Offline · 4 saved locally`, `Reconnect Drive`, or `Sync paused`).
- **Editor Top-Left Document Pill:** Compact sync icon beside the notebook title (expands into the non-modal **`ReconnectChip`** pill when the 1-hour PWA token expires!).

### 2.2 Sync Status Popover (`width: 320 pt`, Lavender Glass)
- **Header:** Account email (`maya.patel@gmail.com`) + semantic status badge (`icon + text`, never color alone).
- **Details Card:**
  - Last synced timestamp (`"2 minutes ago"`)
  - Pending changes (`"0 pending"` or `"4 changes saved on this iPad"`)
  - Drive folder location (`"My Drive / NotEnoughNotes"`)
  - Storage persistence pill (`Protected` in `status.success` vs `May be cleared` in `status.warning`)
- **Reconnect State Banner (when 1h PWA token expires):** Calm `status.warningBg` block inside popover: *"Google Drive session expired — your notes keep saving locally on this iPad. Tap Reconnect when you're ready to upload 4 waiting changes."* + **`Reconnect Google Drive`** button.
- **Footer Actions (`44×44+`):** **`Sync now`** (`refresh-cw`), **`Export PDF Backups`**, **`Version History…`** (`P1`), **`Sync Settings`**.

### 2.3 Non-Modal Reconnect Chip (`ReconnectChip`, `components.md §D2.5`)
- Appears quietly in the Editor left cluster or Library footer when the PWA's 1-hour access token expires and an idle silent redirect could not run (`SYNC-3`).
- **Never** steals focus, **never** opens a modal dialog, **never** blocks writing or local IndexedDB saving.

---

## 3. Restore on a New Device & Version History (`SYNC-4`, P1)

- **New Device Restore:** Signing in on an empty iPad detects an existing `NotEnoughNotes/sync/v1/` folder and shows a calm progress card (*"Restoring 14 notebooks from Google Drive · 8 of 14 ready"*) — notebooks open as soon as their metadata lands, fetching heavy PDF/image blobs lazily (`ADR-0003 §6`).
- **Version History ("Restore as Copy", `SYNC-4`):**
  - Lists local snapshots (last 20 + 7 daily) and Drive snapshots with timestamps and device names (*"Today, 3:40 PM · iPad Air"*).
  - Primary action is always **`Restore as copy`** (creates `"MATH 204 (restored Dec 6, 3:40 PM)"` with new IDs) — never overwrites the live notebook.

---

## 4. Complete States Board (`mockups/states.html`)

Demonstrates all 9 critical system states side by side in both Light and Dark themes (full matrix in [`ia.md §4`](../ia.md)):
1. **Offline** (`cloud-off`, `status.warning`): *"Offline · 4 changes saved locally"*
2. **Syncing** (`refresh-cw`, `status.info`): *"Syncing 3 changes…"*
3. **Sync Error** (`cloud-exclamation-point`, `status.danger`): *"Couldn't sync with Drive"* + `Retry`
4. **Can't Save (CRITICAL)** (`triangle-exclamation-point`, `status.danger`, `role="alert"`): *"Changes aren't saving to this iPad — your recent edits are still in memory."* + **`Export notebook`** (from memory) + `Retry`
5. **Storage Full** (`hard-drive`, `status.danger`): *"Storage is full — NotEnoughNotes never deletes your notes automatically."* + `Manage storage` + `Export .nen`
6. **Read-Only Newer Schema** (`lock`, `status.info`): *"Opened read-only — update NotEnoughNotes to edit this notebook."* + `Export PDF`
7. **Update Available (Idle-Only)** (`refresh-cw`, Lavender Glass): *"Update ready"* + `Reload` + `×` (strictly suppressed mid-stroke and while recording)
8. **Recovered Notebook** (`cloud-backup`, `status.info`): *"Recovered from this iPad — your unsynced edits were kept safe."* + `Move to folder…`
9. **Import Failure & HWR Downloading** (`circle-exclamation-point` `status.danger` for corrupt/unsupported PDF + determinate `ProgressIndicator` for ~60 MB on-device English HWR download with `Cancel`).
