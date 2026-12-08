import { StrictMode, useSyncExternalStore, type JSX } from 'react';
import { createRoot } from 'react-dom/client';
import type { IconName } from '@/ui/icons';
import { Badge, Button, type StatusTone } from '@/ui/primitives';
import { SP1_COPY } from './copy';
import { SP1_DIST_MARKER } from './marker';
import { SP1_CHECKS, type Sp1Outcome, type Sp1Pass } from './report';
import type { Sp1Runner, Sp1View } from './runner';
import styles from './Sp1Page.module.css';

/** The SP1a check page (development only; see `index.ts`). Text is English only, like every dev tool page. */

const OUTCOME_BADGE: Readonly<
  Record<Sp1Outcome, { readonly icon: IconName; readonly tone: StatusTone; readonly label: string }>
> = {
  passed: { icon: 'circle-check', tone: 'success', label: 'Passed' },
  failed: { icon: 'circle-exclamation-point', tone: 'danger', label: 'Failed' },
  skipped: { icon: 'skip-forward', tone: 'neutral', label: 'Skipped' },
  info: { icon: 'info', tone: 'info', label: 'Info' },
};

const PASS_TITLES: Readonly<Record<Sp1Pass, string>> = {
  1: 'Pass 1: redirect sign-in, Drive and silent renewal',
  2: 'Pass 2: code + PKCE, refresh, DPoP and remove access',
  3: 'Pass 3: sign in again, old files, cleanup',
};

function titleOf(id: string): string {
  return SP1_CHECKS.find((check) => check.id === id)?.title ?? id;
}

export function statusText(view: Sp1View): string {
  switch (view.phase) {
    case 'loading':
      return 'Loading the check page…';
    case 'noClientId':
      return 'This build has no Google client id.';
    case 'ready':
      return 'Ready. Start pass 1 of 3.';
    case 'running':
      if (view.finishing) {
        return 'Finishing: deleting the test files and signing out…';
      }
      return view.current === null ? 'Running checks…' : `Running: ${titleOf(view.current)}…`;
    case 'navigating':
      return 'Going to Google…';
    case 'waitPass2':
      return 'Pass 1 is done. Start pass 2 of 3.';
    case 'waitPass3':
      return 'Pass 2 is done. Start pass 3 of 3.';
    case 'done': {
      const outcomes = SP1_CHECKS.map((check) => view.results[check.id]?.outcome ?? 'skipped');
      const count = (outcome: Sp1Outcome): number =>
        outcomes.filter((item) => item === outcome).length;
      return `Done: ${String(count('passed'))} passed, ${String(count('failed'))} failed, ${String(
        count('skipped'),
      )} skipped, ${String(count('info'))} info. Copy or download the report.`;
    }
    case 'error':
      return view.message ?? 'The check page stopped.';
  }
}

function copyLabel(view: Sp1View): string {
  switch (view.copyState) {
    case 'copied':
      return 'Report copied';
    case 'failed':
      return 'Copy failed: select the report text below';
    case 'idle':
      return 'Copy report';
  }
}

function Actions({ view, runner }: { view: Sp1View; runner: Sp1Runner }): JSX.Element {
  const finishButton = (
    <Button
      variant="secondary"
      disabled={view.finishing}
      onClick={() => {
        void runner.finishNow();
      }}
    >
      {view.finishing ? SP1_COPY.finishing : SP1_COPY.finishNow}
    </Button>
  );
  const exitButton = (
    <Button
      variant="ghost"
      onClick={() => {
        void runner.exit();
      }}
    >
      {SP1_COPY.exit}
    </Button>
  );
  const startOverButton = (
    <Button
      variant="ghost"
      icon="rotate-ccw"
      onClick={() => {
        void runner.startOver();
      }}
    >
      {SP1_COPY.startOver}
    </Button>
  );
  switch (view.phase) {
    case 'loading':
      return <></>;
    case 'noClientId':
      return exitButton;
    case 'ready':
      return (
        <>
          <Button
            variant="primary"
            onClick={() => {
              void runner.startPass1();
            }}
          >
            {SP1_COPY.startPass1}
          </Button>
          {finishButton}
          {exitButton}
        </>
      );
    case 'waitPass2':
      return (
        <>
          <Button
            variant="primary"
            onClick={() => {
              void runner.startPass2();
            }}
          >
            {SP1_COPY.startPass2}
          </Button>
          {finishButton}
        </>
      );
    case 'waitPass3':
      return (
        <>
          <Button
            variant="primary"
            onClick={() => {
              void runner.startPass3();
            }}
          >
            {SP1_COPY.startPass3}
          </Button>
          {finishButton}
        </>
      );
    case 'running':
    case 'navigating':
      return finishButton;
    case 'done':
      return (
        <>
          <Button
            variant="primary"
            icon="copy"
            onClick={() => {
              void runner.copyReport();
            }}
          >
            {copyLabel(view)}
          </Button>
          <Button
            variant="secondary"
            icon="download"
            onClick={() => {
              runner.downloadReport();
            }}
          >
            {SP1_COPY.download}
          </Button>
          {startOverButton}
          {exitButton}
        </>
      );
    case 'error':
      return (
        <>
          {startOverButton}
          {exitButton}
        </>
      );
  }
}

function CheckRow({
  id,
  view,
}: {
  id: (typeof SP1_CHECKS)[number]['id'];
  view: Sp1View;
}): JSX.Element {
  const result = view.results[id];
  const running = view.current === id;
  const badge = result === undefined ? null : OUTCOME_BADGE[result.outcome];
  return (
    <li
      className={styles.check}
      data-check-id={id}
      data-outcome={result?.outcome ?? (running ? 'running' : 'pending')}
    >
      <div className={styles.checkHead}>
        <span className={styles.checkTitle}>{titleOf(id)}</span>
        {badge === null ? (
          <span className={styles.pending}>{running ? SP1_COPY.running : SP1_COPY.notRunYet}</span>
        ) : (
          <Badge icon={badge.icon} tone={badge.tone}>
            {badge.label}
          </Badge>
        )}
      </div>
      {result?.note === null || result?.note === undefined ? null : (
        <p className={styles.note}>{result.note}</p>
      )}
      {result === undefined ? null : (
        <details className={styles.evidence}>
          <summary>{SP1_COPY.evidence}</summary>
          <pre>{JSON.stringify(result.evidence, null, 2)}</pre>
        </details>
      )}
    </li>
  );
}

export function Sp1Page({ runner }: { runner: Sp1Runner }): JSX.Element {
  const view = useSyncExternalStore(
    (listener) => runner.subscribe(listener),
    () => runner.getSnapshot(),
  );
  const passes: readonly Sp1Pass[] = [1, 2, 3];
  return (
    <main id={SP1_DIST_MARKER} className={styles.page} data-sp1-state={view.phase}>
      <header className={styles.header}>
        <h1 className={styles.title}>{SP1_COPY.title}</h1>
        <p className={styles.subtitle}>{SP1_COPY.subtitle}</p>
        <p className={styles.meta}>
          {SP1_COPY.commit} {view.commit}
        </p>
      </header>
      <p className={styles.status} role="status" aria-live="polite" data-sp1-state={view.phase}>
        {statusText(view)}
      </p>
      {view.notice === null ? null : <p className={styles.notice}>{view.notice}</p>}
      {view.phase === 'noClientId' ? (
        <div className={styles.notice}>
          <p>
            {SP1_COPY.noClientIdLead} <code>{SP1_COPY.noClientIdLine}</code> {SP1_COPY.noClientIdTo}{' '}
            <code>{SP1_COPY.noClientIdFile}</code>
            {SP1_COPY.noClientIdThen} <code>{SP1_COPY.noClientIdFlag}</code>.
          </p>
        </div>
      ) : null}
      <div className={styles.actions}>
        <Actions view={view} runner={runner} />
      </div>
      <section className={styles.checks} aria-labelledby="sp1-checks-title">
        <h2 id="sp1-checks-title" className={styles.sectionTitle}>
          {SP1_COPY.checks}
        </h2>
        {passes.map((pass) => (
          <section key={pass} className={styles.pass} aria-labelledby={`sp1-pass-${String(pass)}`}>
            <h3 id={`sp1-pass-${String(pass)}`} className={styles.passTitle}>
              {PASS_TITLES[pass]}
            </h3>
            <ol className={styles.list}>
              {SP1_CHECKS.filter((check) => check.pass === pass).map((check) => (
                <CheckRow key={check.id} id={check.id} view={view} />
              ))}
            </ol>
          </section>
        ))}
      </section>
      {view.reportJson === null ? null : (
        <section className={styles.report} aria-labelledby="sp1-report-title">
          <h2 id="sp1-report-title" className={styles.sectionTitle}>
            {SP1_COPY.report}
          </h2>
          <label className={styles.reportLabel}>
            {SP1_COPY.reportJson}
            <textarea className={styles.reportText} readOnly value={view.reportJson} rows={16} />
          </label>
        </section>
      )}
    </main>
  );
}

export function mountSp1Page(root: HTMLElement, runner: Sp1Runner): void {
  createRoot(root).render(
    <StrictMode>
      <Sp1Page runner={runner} />
    </StrictMode>,
  );
}
