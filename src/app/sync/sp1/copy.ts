/**
 * The SP1a check page's fixed text (development only). The page is built only with `VITE_NEN_SP1=1` and
 * `scripts/check-dist.ts` keeps it out of `dist/`, so its English text stays out of the shipped string catalog
 * (`src/ui/strings/en.ts`), like the other dev-only text in this folder.
 */
export const SP1_COPY = {
  title: 'SP1a check',
  subtitle:
    'Development only. This page checks Google sign-in and Drive from this browser; it never opens or changes your notes.',
  commit: 'Commit',
  startPass1: 'Start sign-in (pass 1 of 3)',
  startPass2: 'Start pass 2 of 3: code + PKCE sign-in',
  startPass3: 'Start pass 3 of 3: sign in again',
  finishing: 'Finishing…',
  finishNow: 'Finish now (skip the rest)',
  exit: 'Exit check page',
  startOver: 'Start over',
  download: 'Download report',
  running: 'Running…',
  notRunYet: 'Not run yet',
  evidence: 'Evidence',
  checks: 'Checks',
  report: 'Report',
  reportJson: 'Report (JSON)',
  noClientIdLead: 'Add a line',
  noClientIdLine: 'VITE_GOOGLE_CLIENT_ID=<your client id>',
  noClientIdTo: 'to',
  noClientIdFile: '.env.local',
  noClientIdThen: ', then build again with',
  noClientIdFlag: 'VITE_NEN_SP1=1',
} as const;
