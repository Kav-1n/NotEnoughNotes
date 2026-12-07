/**
 * `NotEnoughNotes/README.txt` (ADR-0004 §3, B11 Deliverable 3). Written once when the root folder
 * is created. It carries no `appProperties`, so sync never reads or rewrites it.
 */
export const README_TEXT = [
  'NotEnoughNotes — Made by Kav1n',
  'This folder holds your NotEnoughNotes backup and sync data.',
  'Exports/ has readable PDF copies of your notebooks.',
  'sync/ is machine data: do not edit, move or delete files inside it.',
  'To restore, install NotEnoughNotes, choose Restore from Google Drive and sign in with this Google account.',
].join('\n');

export const README_NAME = 'README.txt';
