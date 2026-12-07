# Editor route

The app loads this screen lazily for `#/n/<notebookId>`. The route reads the
notebook from B2 storage, mounts one engine, and supplies U1's editor chrome.
Toolbar commands use the action registry. The engine owns the writing surface,
input listeners, document references and canvases.

The route restores the most recent device-local camera state. An explicit
`?page=` takes precedence when it differs from the saved page. The library
observer closes the editor after trash or purge, including changes received
from another tab.

Feature owners add registrations in their blocks in `installs.ts` and mount
UI through the typed editor slots. E2E builds expose `window.__nen.editor`
with snapshot, stroke, pixel and contact probes.
