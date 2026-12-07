# C1 — Clipboard rules (coordinator ruling, 2026-12-07)

`docs/notes/server-handoff.md` §5 item 2 names "the full C1 clipboard rules" for `B3s.md`; they were never written
down. This ruling writes them. It extends S3 and I4 in `rulings-B6-B8.md`, `B3s.md` §8 (internal clipboard, T18) and
ADR-0005 §4 (paste in text boxes) without changing them. B3s owns every rule unless a rule names another task.

1. **Listeners.** While an editor is mounted, B3s listens for `copy`, `cut` and `paste` on `document` in the capture
   phase and removes the listeners on unmount. When the event target is inside an editable element (a B5 box's
   ProseMirror, `input`, `textarea`, any `contenteditable`), B3s leaves the event alone (no `preventDefault`, no
   `stopPropagation`), except `paste` in a focused B5 box (rule 6). Elsewhere: `copy` with a selection runs rule 2;
   `cut` runs rule 2, then deletes in the same history run; `paste` runs rule 4. Each calls `preventDefault`. Without
   a selection, copy and cut do nothing.
2. **Copy and the marker.** Each copy or cut mints a `clipId` (random, URL-safe, 8 to 64 characters) and stores it in
   the internal clipboard (the §8 shape gains `clipId` and `copiedAt`). The system clipboard gets the marker
   `<span data-nen-clip="{clipId}"></span>` as `text/html` and no `text/plain`:
   - in a native `copy` or `cut` event through `event.clipboardData.setData('text/html', marker)`;
   - in the same user gesture through `navigator.clipboard.write([new ClipboardItem({ 'image/png': <promise of the
     §8 transparent PNG>, 'text/html': <Blob of the marker> })])`. A failed write stays silent (§8).
   Paste finds the marker in any `text/html` with the pattern `data-nen-clip="([A-Za-z0-9_-]{8,64})"`. Foreign HTML
   is never parsed into the DOM.
3. **Freshness.** The internal copy is fresh from the copy until the tab is hidden (`visibilitychange` to `hidden`),
   the window blurs (`blur`), or a `copy` or `cut` that B3s leaves alone fires (text copied in an editable element).
   Any of these marks it stale. A stale copy stays usable at step 4 of rule 4. `resetClipboard()` clears both.
4. **Paste order.** For a native `paste` event (its `clipboardData`) or the items of `navigator.clipboard.read()`,
   the first match wins:
   1. A fresh internal copy: paste it without reading the clipboard data.
   2. `text/html` carries the marker and its id equals the internal `clipId`: paste the internal copy.
   3. A file whose type a registered paste source accepts (first match in registration order; B6 registers PNG, JPEG,
      WebP, HEIC and HEIF): that source's `paste(files, target)` with `besideItemId: null` and `at` at `ctx.point`
      (menu) or the viewport centre (keyboard).
   4. The internal clipboard is not empty (a stale copy, and nothing newer NotEnoughNotes can use): paste it.
   5. Nothing usable: announce `selection.nothingToPaste` in the polite live region; write nothing.
   Foreign text and HTML pasted on the canvas are not used in v1 and fall through to step 4 or 5 (KNOWN_ISSUES).
5. **Menu Paste** (`edit.paste` from the selection bar, a context menu or the radial palette, `source` other than
   `keyboard`): step 1 makes no clipboard read. Otherwise, when `navigator.clipboard.read` exists, B3s reads inside
   the user gesture (iPadOS may show its Paste callout) and applies steps 2 to 5. A rejected or dismissed read goes to
   step 4, then 5. Without `navigator.clipboard.read`, steps 4 and 5 apply.
6. **Focused B5 box.** ProseMirror pastes all text and HTML. B5's schema has no image node, so no inline image appears
   (ADR-0005 §4). B3s never calls `preventDefault` or `stopPropagation` there and routes only what ProseMirror cannot
   use. Our own copy (steps 1 and 2) is pasted on the page beside the box. An accepted image file (step 3) goes to the
   paste source with `besideItemId` set to the box's item id: the `data-item-id` of the closest `.text-layer` host,
   which B1b's `pageView` sets. Steps 4 and 5 do not apply in a box.
7. **Keyboard dedupe (B3s with B12).** B12 keeps ⌘C, ⌘X and ⌘V in the keymap for the help sheet and
   `aria-keyshortcuts`, and runs `edit.copy`, `edit.cut` and `edit.paste` with `source: 'keyboard'`. It never calls
   `preventDefault` on these chords, so the native event can follow. WebKit may not fire it when nothing editable is
   focused. One keystroke performs one operation:
   - B3s stamps each copy, cut or paste with its kind and `performance.now()`. Of a keymap action and a native event
     of the same kind, the second to arrive within 500 ms is not performed again. A native `copy` or `cut` that
     arrives second still calls `preventDefault` and writes the same marker.
   - A keyboard `edit.paste` waits one macrotask (`setTimeout(0)`) before it acts, so a native `paste` that follows
     the keydown claims the keystroke with its `clipboardData`. If none does, the action takes the menu path (rule 5)
     at the viewport centre.
   - Inside an editable element the keymap does not run these three actions (they are not `inEditable`); the native
     events belong to the editor.
8. **`edit.paste` enabled** (S3): writable, and either the internal clipboard is not empty, or a paste source is
   registered and `navigator.clipboard.read` exists. Read-only disables it; copy still works (`B3s.md` §15).
9. **Tests (B3s).**
   - Unit: the marker round trip and pattern; freshness after blur, hide and an editable copy; steps 1 to 5 with
     synthetic `ClipboardEvent`s; a fresh copy makes no `clipboard.read` (spy); a stale copy loses to a newer external
     image; nothing to paste announces politely; the keyboard dedupe in both orders (keymap first, native first)
     pastes once; the B5-box branch against a fake `.text-layer` host.
   - E2E (Chromium, clipboard permission granted): copy then ⌘V pastes the vectors once; menu Paste of an external
     PNG through a test paste source.
   - B6's review probes the image cases end to end (`reviews/B6-review.md`), including a real B5 box.
