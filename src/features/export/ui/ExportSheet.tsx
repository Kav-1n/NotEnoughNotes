import {
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
} from 'react';
import { Icon, type IconName } from '@/ui/icons';
import { ProgressIndicator, Sheet } from '@/ui/overlays';
import { Button, SegmentedControl, Switch, TextField } from '@/ui/primitives';
import { formatBytes, t, tPlural } from '@/ui/strings';
import '@/ui/strings/registerEditor';
import { isAbortError } from '../client';
import { hasEncryptedSource, notebookTitle, readNotebook } from '../plan';
import { ExportCapError, type ExportStyle } from '../protocol';
import { formatRange } from '../ranges';
import type {
  ExportIdleBlocker,
  ExportRequestState,
  ExportRuntimeDeps,
  ExportServices,
} from '../runtime';
import { exportNotebookPdf, exportSelection, PDF_MIME_TYPE } from '../session';
import {
  initialSheetState,
  reduceSheet,
  selectedPageIds,
  SELECTION_CHOICES,
  type ExportChoices,
  type ExportFormat,
  type RangeMode,
  type ReadyFile,
} from '../state';
import styles from './ExportSheet.module.css';

export const EXPORT_BLOCKER_ID = 'b7.export';

export interface ExportSheetProps {
  readonly request: ExportRequestState;
  readonly deps: ExportRuntimeDeps;
  /** Resolves once the host holds the editor installs (item kinds' `exportPart`). */
  readonly installsReady: () => Promise<void>;
  readonly onClose: () => void;
}

interface NotebookInfo {
  readonly id: string;
  readonly title: string;
  readonly pageCount: number;
}

interface SheetInfo {
  readonly notebooks: readonly NotebookInfo[];
  /** The single notebook's live page ids in order; null for several notebooks (always all pages). */
  readonly pageIds: readonly string[] | null;
}

function busyBlocker(): ExportIdleBlocker & { end(): void } {
  let busy = true;
  const listeners = new Set<() => void>();
  return {
    id: EXPORT_BLOCKER_ID,
    isBusy: () => busy,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    end() {
      busy = false;
      for (const listener of [...listeners]) listener();
    },
  };
}

/** Whether this browser shares these files (`navigator.canShare`, 09 §1); never throws. */
export function canShareFiles(files: readonly File[]): boolean {
  if (typeof navigator === 'undefined' || !('canShare' in navigator)) return false;
  try {
    return navigator.canShare({ files: [...files] });
  } catch {
    return false;
  }
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * The export sheet (B7 item 10, `09-export.md`): step 1 chooses the format, the appearance, paper lines and the page
 * range; Prepare runs the plan and the `export` worker with a determinate progress; step 2 offers Share (in that
 * tap's activation, only where `navigator.canShare` accepts the files) and Save to Files. Cancel or Close while
 * preparing terminates the worker and returns to step 1 with every choice kept. With `request.selection` (C2, *Share
 * as image*) it exports the selection as one cropped PNG (preselected; always the print look), SVG or PDF file: no
 * page range, paper lines off at first, and Appearance for SVG and PDF only.
 */
export function ExportSheet({
  request,
  deps,
  installsReady,
  onClose,
}: ExportSheetProps): JSX.Element {
  const ids = useId();
  const [info, setInfo] = useState<SheetInfo | null>(null);
  const [encryptedSource, setEncryptedSource] = useState(false);
  const [shareRefused, setShareRefused] = useState(false);
  const [readyPages, setReadyPages] = useState(0);
  const [state, dispatch] = useReducer(reduceSheet, undefined, () =>
    initialSheetState(request.selection != null ? SELECTION_CHOICES : {}),
  );
  const abortRef = useRef<AbortController | null>(null);
  const { choices, phase } = state;
  const services = deps.services;
  const selectionTarget = request.selection ?? null;
  const selectionMode = selectionTarget !== null;

  // Reads the notebook (title, pages) once; several notebooks use their library entries only.
  useEffect(() => {
    let live = true;
    // A function, not the variable: the cleanup can run during the awaits below.
    const isLive = (): boolean => live;
    const selectionPageId = request.selection?.pageId ?? null;
    const load = async (): Promise<void> => {
      const current = services();
      const [only] = request.notebookIds;
      if (request.notebookIds.length === 1 && only !== undefined) {
        const { title, pages } = await readNotebook(current, only);
        if (!isLive()) return;
        const pageIds = pages.map((page) => page.id);
        setInfo({ notebooks: [{ id: only, title, pageCount: pages.length }], pageIds });
        if (request.pageIds !== null) {
          const wanted = new Set(request.pageIds);
          const numbers = pageIds.flatMap((id, index) => (wanted.has(id) ? [index + 1] : []));
          if (numbers.length > 0) {
            dispatch({
              type: 'choose',
              patch: { range: 'custom', customText: formatRange(numbers) },
            });
          }
        }
        // A selection exports one page: only that page's source PDF matters.
        const encrypted = await hasEncryptedSource(
          current,
          selectionPageId === null ? pages : pages.filter((page) => page.id === selectionPageId),
        );
        if (isLive()) setEncryptedSource(encrypted);
        return;
      }
      setInfo({
        notebooks: request.notebookIds.map((id) => ({
          id,
          title: notebookTitle(current.library, id),
          pageCount: current.library.accessor.notebooks.get(id)?.pageCount ?? 0,
        })),
        pageIds: null,
      });
    };
    load().catch((error: unknown) => {
      console.warn('[b7.export] the export sheet could not read the notebook', error);
      if (isLive()) setInfo({ notebooks: [], pageIds: [] });
    });
    return () => {
      live = false;
    };
  }, [request, services]);

  // Closing the sheet (or a new request) stops a running export.
  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const pageIds = info?.pageIds ?? null;
  const currentIndex =
    pageIds !== null && request.currentPageId !== null
      ? pageIds.indexOf(request.currentPageId)
      : -1;
  const selection =
    pageIds === null ? null : selectedPageIds(choices, pageIds, request.currentPageId);
  const customInvalid =
    choices.range === 'custom' && choices.customText.trim() !== '' && selection === null;

  const isPdf = choices.format === 'pdf';
  const single = info !== null && info.pageIds !== null;
  // A selection's SVG and PDF are vector (Appearance, selectable text); its PNG is the print look only.
  const vector = choices.format === 'pdf' || choices.format === 'svg';
  const showAppearance = selectionMode ? vector : isPdf;
  const showOptions = selectionMode || isPdf;
  const showEncrypted = isPdf && encryptedSource && (!selectionMode || choices.includeLines);
  const canPrepare =
    info !== null &&
    info.notebooks.length > 0 &&
    (selectionMode
      ? info.notebooks.length === 1 && (choices.format !== 'png' || request.renderSelection != null)
      : !isPdf || !single || (selection !== null && selection.length > 0));
  const preparing = phase.kind === 'preparing';

  const choose = (patch: Partial<ExportChoices>): void => {
    dispatch({ type: 'choose', patch });
  };

  const cancel = (): void => {
    abortRef.current?.abort();
    abortRef.current = null;
    dispatch({ type: 'cancel' });
  };

  const close = (): void => {
    if (preparing) {
      cancel();
      return;
    }
    onClose();
  };

  const prepare = (): void => {
    if (info === null || !canPrepare || preparing) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    const current: ExportServices = services();
    const blocker = busyBlocker();
    const offBlocker = current.idle.registerBlocker(blocker);
    const notebooks = info.notebooks;
    const run = async (): Promise<void> => {
      if (selectionTarget !== null) {
        const [notebook] = notebooks;
        const format = choices.format;
        if (notebook === undefined || format === 'nen') return;
        const render = request.renderSelection ?? null;
        dispatch({ type: 'start', total: 1 });
        await installsReady();
        // A cancel during the wait reaches `exportSelection` through `signal` (it rejects with an AbortError).
        const result = await exportSelection(
          { services: current, createWorker: deps.createWorker, requestBlob: deps.requestBlob },
          {
            notebookId: notebook.id,
            selection: selectionTarget,
            format,
            options: { style: choices.style, includeLines: choices.includeLines },
            // Only the PNG draws through the editor (`canPrepare` needs it there).
            renderSelection:
              render ?? (() => Promise.reject(new Error('The editor cannot draw this selection'))),
            signal,
            onProgress: (done, total) => {
              dispatch({ type: 'progress', done, total });
            },
          },
        );
        if (signal.aborted) return;
        setReadyPages(1);
        setShareRefused(false);
        dispatch({ type: 'ready', files: [result.file], skipped: result.skipped });
        return;
      }
      if (choices.format === 'nen') {
        dispatch({ type: 'start', total: notebooks.length });
        let done = 0;
        for (const notebook of notebooks) {
          if (signal.aborted) return;
          await current.exportNotebook(notebook.id);
          done += 1;
          dispatch({ type: 'progress', done, total: notebooks.length });
        }
        if (!signal.aborted) onClose();
        return;
      }
      const pages = single ? (selection ?? []) : null;
      const estimates = notebooks.map((notebook) => notebook.pageCount);
      if (pages !== null) estimates[0] = pages.length;
      dispatch({ type: 'start', total: sum(estimates) });
      await installsReady();
      const files: ReadyFile[] = [];
      let skipped = 0;
      let offset = 0;
      let encrypted = false;
      for (const [index, notebook] of notebooks.entries()) {
        if (signal.aborted) return;
        const pdf = await exportNotebookPdf(
          { services: current, createWorker: deps.createWorker, requestBlob: deps.requestBlob },
          {
            notebookId: notebook.id,
            pageIds: pages,
            options: { style: choices.style, includeLines: choices.includeLines },
            signal,
            onProgress: (done, total) => {
              estimates[index] = total;
              dispatch({ type: 'progress', done: offset + done, total: sum(estimates) });
            },
          },
        );
        offset += estimates[index] ?? 0;
        files.push(pdf.file);
        skipped += pdf.skipped;
        encrypted ||= pdf.encrypted;
      }
      if (signal.aborted) return;
      if (encrypted) setEncryptedSource(true);
      setReadyPages(offset);
      setShareRefused(false);
      dispatch({ type: 'ready', files, skipped });
    };
    run()
      .catch((error: unknown) => {
        if (signal.aborted || isAbortError(error)) return;
        if (error instanceof ExportCapError) {
          dispatch({ type: 'failed', tooLarge: true });
          return;
        }
        console.warn('[b7.export] the export failed', error);
        dispatch({ type: 'failed' });
      })
      .finally(() => {
        blocker.end();
        offBlocker();
        if (abortRef.current === controller) abortRef.current = null;
      });
  };

  const readyFiles = phase.kind === 'ready' ? phase.files : null;
  const shareFiles = useMemo(
    () =>
      readyFiles?.map(
        (file) => new File([file.blob], file.name, { type: file.blob.type || PDF_MIME_TYPE }),
      ) ?? null,
    [readyFiles],
  );
  const shareable = shareFiles !== null && !shareRefused && canShareFiles(shareFiles);

  const share = (): void => {
    if (shareFiles === null) return;
    const [only] = info?.notebooks ?? [];
    const data =
      info?.notebooks.length === 1 && only !== undefined
        ? { files: shareFiles, title: only.title }
        : { files: shareFiles };
    // Called in the tap itself: the bridge calls `navigator.share` before its first await (user activation).
    services()
      .bridge.share(data)
      .then((result) => {
        // `cancelled` (AbortError) stays on step 2; a refusal leaves Save to Files.
        if (result === 'unsupported') setShareRefused(true);
      })
      .catch((error: unknown) => {
        console.warn('[b7.export] sharing failed', error);
        setShareRefused(true);
      });
  };

  const save = (): void => {
    if (readyFiles === null) return;
    const { bridge } = services();
    const saveAll = async (): Promise<void> => {
      for (const file of readyFiles) await bridge.saveFile(file.blob, file.name);
    };
    saveAll().catch((error: unknown) => {
      console.warn('[b7.export] saving failed', error);
    });
  };

  const subtitle = (() => {
    if (selectionMode) return t('export.selectionSubtitle');
    if (info === null) return null;
    const [only] = info.notebooks;
    if (info.notebooks.length === 1 && only !== undefined) {
      return tPlural(
        only.pageCount,
        { one: 'export.subtitleOne', other: 'export.subtitle' },
        { title: only.title },
      );
    }
    return t('export.subtitleNotebooks', { count: info.notebooks.length });
  })();

  const rangeOptions: { value: RangeMode; label: string }[] = [
    { value: 'all', label: t('export.rangeAll', { count: pageIds?.length ?? 0 }) },
  ];
  if (currentIndex >= 0) {
    rangeOptions.push({
      value: 'current',
      label: t('export.rangeCurrent', { page: currentIndex + 1 }),
    });
  }
  rangeOptions.push({ value: 'custom', label: t('export.rangeCustom') });

  const footer = (() => {
    switch (phase.kind) {
      case 'preparing':
        return (
          <Button variant="secondary" pill onClick={cancel}>
            {t('common.cancel')}
          </Button>
        );
      case 'ready':
        return (
          <>
            <Button
              variant={shareable ? 'secondary' : 'primary'}
              pill
              icon="download"
              onClick={save}
            >
              {t('export.saveCta')}
            </Button>
            {shareable ? (
              <Button variant="primary" pill icon="share" onClick={share}>
                {t('export.shareCta')}
              </Button>
            ) : null}
          </>
        );
      case 'choose':
      case 'failed':
        return (
          <Button variant="primary" pill onClick={prepare} disabled={!canPrepare}>
            {t('export.prepareCta')}
          </Button>
        );
    }
  })();

  return (
    <Sheet open onClose={close} title={t('export.title')} detent="large" footer={footer}>
      <div
        className={styles.body}
        data-testid="export-sheet"
        data-phase={phase.kind}
        data-export-scope={selectionMode ? 'selection' : undefined}
      >
        {subtitle !== null ? <p className={styles.subtitle}>{subtitle}</p> : null}
        <fieldset className={styles.choices} disabled={preparing}>
          <section className={styles.section}>
            <h3 className={styles.overline} id={`${ids}-format`}>
              {t('export.formatLabel')}
            </h3>
            <SegmentedControl<ExportFormat>
              label={t('export.formatLabel')}
              value={choices.format}
              onChange={(format) => {
                choose({ format });
              }}
              options={
                selectionMode
                  ? [
                      // Text only: the icon set has no image or vector glyph to tell PNG from SVG.
                      { value: 'png', label: t('export.formatPng') },
                      { value: 'svg', label: t('export.formatSvg') },
                      { value: 'pdf', label: t('export.formatPdf') },
                    ]
                  : [
                      { value: 'pdf', label: t('export.formatPdf'), icon: 'file-text' },
                      { value: 'nen', label: t('export.formatNen'), icon: 'file-archive' },
                    ]
              }
            />
          </section>
          {showAppearance ? (
            <section className={styles.section}>
              <h3 className={styles.overline} id={`${ids}-appearance`}>
                {t('export.appearanceLabel')}
              </h3>
              <StyleCards
                value={choices.style}
                labelledBy={`${ids}-appearance`}
                onChange={(style) => {
                  choose({ style });
                }}
              />
            </section>
          ) : null}
          {showOptions ? (
            <div className={styles.card}>
              {single && !selectionMode ? (
                <div className={styles.rangeRow}>
                  <span className={styles.rowTitle} id={`${ids}-range`}>
                    {t('export.rangeLabel')}
                  </span>
                  <SegmentedControl<RangeMode>
                    label={t('export.rangeLabel')}
                    value={choices.range}
                    onChange={(range) => {
                      choose({ range });
                    }}
                    options={rangeOptions}
                  />
                  {choices.range === 'custom' ? (
                    <div className={styles.customRange}>
                      <TextField
                        label={t('export.customRangeField')}
                        placeholder={t('export.customRangePlaceholder')}
                        inputMode="numeric"
                        autoComplete="off"
                        value={choices.customText}
                        onChange={(event) => {
                          choose({ customText: event.currentTarget.value });
                        }}
                        {...(customInvalid ? { error: t('export.rangeInvalid') } : {})}
                      />
                      <p className={styles.caption} aria-live="polite">
                        {selection !== null && selection.length > 0
                          ? tPlural(selection.length, {
                              one: 'export.rangeCountOne',
                              other: 'export.rangeCount',
                            })
                          : null}
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className={styles.switchRow}>
                <div className={styles.rowText}>
                  <span className={styles.rowTitle} id={`${ids}-lines`}>
                    {t('export.includeLines')}
                  </span>
                  <span className={styles.caption}>{t('export.includeLinesDesc')}</span>
                </div>
                <Switch
                  checked={choices.includeLines}
                  labelledBy={`${ids}-lines`}
                  onChange={(includeLines) => {
                    choose({ includeLines });
                  }}
                />
              </div>
            </div>
          ) : null}
        </fieldset>
        {showEncrypted ? (
          <p className={styles.note}>
            <Icon name="lock" size={16} className={styles.noteIcon ?? ''} />
            <span>{t('export.encryptedNote')}</span>
          </p>
        ) : null}
        {(selectionMode ? vector : isPdf) ? (
          <p className={styles.caption}>{t('export.noWatermarkNote')}</p>
        ) : null}
        {phase.kind === 'preparing' ? (
          <div className={styles.progress} role="status">
            {isPdf || selectionMode ? (
              <ProgressIndicator
                showLabel
                label={t('export.progress', {
                  done: Math.min(phase.done + 1, Math.max(phase.total, 1)),
                  total: Math.max(phase.total, 1),
                })}
                value={phase.total > 0 ? Math.round((phase.done / phase.total) * 100) : 0}
              />
            ) : (
              // The spinner has no visible label of its own, so the sheet shows one beside it.
              <div className={styles.progressRow}>
                <ProgressIndicator label={t('export.preparingNen')} />
                <span className={styles.progressText}>{t('export.preparingNen')}</span>
              </div>
            )}
          </div>
        ) : null}
        {phase.kind === 'ready' ? (
          <ReadyCard
            files={phase.files}
            pages={readyPages}
            skipped={phase.skipped}
            selection={selectionMode}
          />
        ) : null}
        {phase.kind === 'failed' ? (
          <p className={styles.error} role="alert">
            {phase.tooLarge === true ? t('export.selectionTooLarge') : t('export.failed')}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}

interface StyleOption {
  readonly value: ExportStyle;
  readonly title: string;
  readonly description: string;
  readonly icon: IconName;
}

function StyleCards({
  value,
  labelledBy,
  onChange,
}: {
  readonly value: ExportStyle;
  readonly labelledBy: string;
  readonly onChange: (style: ExportStyle) => void;
}): JSX.Element {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const options: readonly StyleOption[] = [
    {
      value: 'asShown',
      title: t('export.styleAsShown'),
      description: t('export.styleAsShownDesc'),
      icon: 'palette',
    },
    {
      value: 'print',
      title: t('export.stylePrint'),
      description: t('export.stylePrintDesc'),
      icon: 'printer',
    },
  ];
  const onKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>): void => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    const option = options[next];
    if (option === undefined) return;
    onChange(option.value);
    refs.current[next]?.focus();
  };
  return (
    <div className={styles.styleGrid} role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            className={[styles.styleCard, selected ? styles.styleCardSelected : '']
              .filter(Boolean)
              .join(' ')}
            onClick={() => {
              onChange(option.value);
            }}
            onKeyDown={(event) => {
              onKeyDown(index, event);
            }}
          >
            <span className={styles.styleHead}>
              <span className={styles.styleTitle}>{option.title}</span>
              <Icon
                name={selected ? 'circle-check' : option.icon}
                size={16}
                className={styles.styleIcon ?? ''}
              />
            </span>
            <span className={styles.styleDesc}>{option.description}</span>
          </button>
        );
      })}
    </div>
  );
}

function ReadyCard({
  files,
  pages,
  skipped,
  selection,
}: {
  readonly files: readonly ReadyFile[];
  readonly pages: number;
  readonly skipped: number;
  /** A selection's one file: its size alone (it is not a run of pages). */
  readonly selection: boolean;
}): JSX.Element {
  const bytes = sum(files.map((file) => file.blob.size));
  const [only] = files;
  return (
    <div className={styles.ready} role="status" data-testid="export-ready">
      <Icon name="circle-check" size={20} className={styles.readyIcon ?? ''} />
      <div className={styles.readyText}>
        <strong className={styles.readyTitle}>
          {selection
            ? formatBytes(bytes)
            : tPlural(
                pages,
                { one: 'export.readySummaryOne', other: 'export.readySummary' },
                { size: formatBytes(bytes) },
              )}
        </strong>
        <span className={styles.readyFile}>
          {files.length === 1 && only !== undefined
            ? only.name
            : t('export.readyFiles', { count: files.length })}
        </span>
        {skipped > 0 ? (
          <span className={styles.readyNote}>
            {tPlural(skipped, { one: 'export.skippedNoteOne', other: 'export.skippedNote' })}
          </span>
        ) : null}
      </div>
    </div>
  );
}
