/**
 * External links the sync UI opens (B11w Deliverable 5). Each opens in a new browsing context without
 * `window.opener` or a referrer, so the app keeps running and Google never learns which page linked to it.
 */

/** Google One's storage page, where a full Drive is managed (`sync.driveFullCta`). */
export const DRIVE_STORAGE_URL = 'https://one.google.com/storage';

/** Spread onto an `<a>` that opens a new browsing context. */
export const NEW_CONTEXT_LINK = { target: '_blank', rel: 'noopener noreferrer' } as const;
