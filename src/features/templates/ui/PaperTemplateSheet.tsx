import { useRef, useState, useSyncExternalStore, type ChangeEvent, type JSX } from 'react';
import { PAPER_TOKENS, type PaperId } from '@/design/tokens';
import type { EngineExtensionContext } from '@/engine';
import { Dialog, Sheet } from '@/ui/overlays';
import { PaperPreview, type PaperTemplateId } from '@/ui/paper';
import { Button, IconButton, SegmentedControl, Stepper, TextField } from '@/ui/primitives';
import { Switch } from '@/ui/primitives/Switch';
import { formatNumber, t, type StringKeyWithoutParams } from '@/ui/strings';
import {
  deleteCustomTemplate,
  getPdfTemplateImporter,
  importImageTemplate,
  subscribePdfTemplateImporter,
  toCustomTemplateSpec,
  type CustomTemplateRecord,
} from '../custom';
import { getActiveTemplatesRuntime } from '../editorRuntime';
import { applyPaperAndTemplate, hasPageSizeOverflow, type ApplyScope } from '../operations';
import { PAPER_IDS, PAPER_LABEL_KEYS, resolvePaperId } from '../paper';
import {
  PROCEDURAL_TEMPLATE_IDS,
  TEMPLATE_LABEL_KEYS,
  parseTemplateSpec,
  type LineSpacingPreset,
  type ProceduralTemplateId,
  type TemplateLineTint,
  type TemplateSpec,
} from '../procedural';
import {
  detectPageSizePreset,
  getPageMarginGeometry,
  ptToUnit,
  resolvePageSize,
  unitToPt,
  validateCustomPageSize,
  type Orientation,
  type PageSizePresetId,
  type PageSizePt,
  type PageUnit,
} from '../sizes';
import styles from './Pages.module.css';

export interface PaperTemplateSheetProps {
  readonly ctx: EngineExtensionContext;
  readonly pageId: string | null;
  readonly open: boolean;
  readonly compact: boolean;
  readonly onClose: () => void;
}

const SPACING_ORDER: readonly LineSpacingPreset[] = ['narrow', 'college', 'wide'] as const;

const SIZE_PILLS: readonly {
  readonly id: PageSizePresetId;
  readonly labelKey: StringKeyWithoutParams;
}[] = [
  { id: 'a4', labelKey: 'pageSize.a4' },
  { id: 'letter', labelKey: 'pageSize.letter' },
  { id: 'a5', labelKey: 'pageSize.a5' },
  { id: 'square', labelKey: 'pageSize.square' },
  { id: 'widescreen', labelKey: 'pageSize.widescreen' },
  { id: 'custom', labelKey: 'pageSize.custom' },
];

function previewFor(id: ProceduralTemplateId): PaperTemplateId {
  if (id === 'blank' || id === 'lined' || id === 'grid' || id === 'dot' || id === 'cornell') {
    return id;
  }
  if (id === 'isometric') return 'grid';
  return 'lined';
}

function noopSubscribe(): () => void {
  return () => undefined;
}

const EMPTY_CUSTOM_LIST: readonly CustomTemplateRecord[] = [];

export function PaperTemplateSheet({
  ctx,
  pageId,
  open,
  compact,
  onClose,
}: PaperTemplateSheetProps): JSX.Element | null {
  const runtime = getActiveTemplatesRuntime();
  const device = runtime.device;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const customTemplates = useSyncExternalStore(
    (cb) => (device ? device.subscribe('pages.customTemplates', cb) : noopSubscribe()),
    () => (device ? device.get('pages.customTemplates') : EMPTY_CUSTOM_LIST),
    () => EMPTY_CUSTOM_LIST,
  );
  const pdfImporter = useSyncExternalStore(
    subscribePdfTemplateImporter,
    getPdfTemplateImporter,
    getPdfTemplateImporter,
  );

  const currentId = ctx.pages.currentId();
  const resolvedPageId = pageId ?? currentId;
  const targetPage = resolvedPageId ? ctx.pages.record(resolvedPageId) : null;
  const initialSpec = parseTemplateSpec(targetPage?.template);
  const initialGeom = targetPage ? getPageMarginGeometry(targetPage) : null;
  const baseSize: PageSizePt = initialGeom
    ? { w: initialGeom.baseWidthPt, h: initialGeom.heightPt }
    : { w: 595.28, h: 841.89 };
  const detected = detectPageSizePreset(baseSize);

  const [scope, setScope] = useState<ApplyScope>('current');
  const [paper, setPaper] = useState<PaperId>(() => resolvePaperId(targetPage?.paper));
  const [templateTab, setTemplateTab] = useState<'procedural' | 'custom'>(
    initialSpec.kind === 'custom' ? 'custom' : 'procedural',
  );
  const [procKind, setProcKind] = useState<ProceduralTemplateId>(
    initialSpec.kind === 'custom' ? 'lined' : initialSpec.kind,
  );
  const [spacing, setSpacing] = useState<LineSpacingPreset>(
    initialSpec.kind === 'custom' ? 'college' : (initialSpec.spacing ?? 'college'),
  );
  const [showMargin, setShowMargin] = useState<boolean>(
    initialSpec.kind === 'custom' ? true : (initialSpec.showMargin ?? true),
  );
  const [lineTint, setLineTint] = useState<TemplateLineTint>(
    initialSpec.kind === 'custom' ? 'default' : (initialSpec.lineTint ?? 'default'),
  );
  const [selectedCustomId, setSelectedCustomId] = useState<string | null>(
    initialSpec.kind === 'custom' ? initialSpec.customId : null,
  );
  const [sizePreset, setSizePreset] = useState<PageSizePresetId>(detected.preset);
  const [orientation, setOrientation] = useState<Orientation>(detected.orientation);
  const [unit, setUnit] = useState<PageUnit>('pt');
  const [customW, setCustomW] = useState<string>(() => String(Math.round(baseSize.w)));
  const [customH, setCustomH] = useState<string>(() => String(Math.round(baseSize.h)));
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [pendingShrinkSize, setPendingShrinkSize] = useState<PageSizePt | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [customName, setCustomName] = useState<string>('');

  const syncControlsFromSource = (nextScope: ApplyScope): void => {
    const nbDefaults = ctx.pages.notebook()?.meta()?.defaults;
    const srcPaper =
      nextScope === 'default'
        ? resolvePaperId(nbDefaults?.paper)
        : resolvePaperId(targetPage?.paper);
    const srcSpec =
      nextScope === 'default'
        ? parseTemplateSpec(nbDefaults?.template)
        : parseTemplateSpec(targetPage?.template);
    const srcSize: PageSizePt =
      nextScope === 'default' && nbDefaults?.size ? nbDefaults.size : baseSize;
    const srcDetected = detectPageSizePreset(srcSize);

    setPaper(srcPaper);
    setTemplateTab(srcSpec.kind === 'custom' ? 'custom' : 'procedural');
    if (srcSpec.kind === 'custom') {
      setSelectedCustomId(srcSpec.customId);
    } else {
      setProcKind(srcSpec.kind);
      setSpacing(srcSpec.spacing ?? 'college');
      setShowMargin(srcSpec.showMargin ?? true);
      setLineTint(srcSpec.lineTint ?? 'default');
      setSelectedCustomId(null);
    }
    setSizePreset(srcDetected.preset);
    setOrientation(srcDetected.orientation);
    setCustomW(String(Math.round(ptToUnit(srcSize.w, unit) * 100) / 100));
    setCustomH(String(Math.round(ptToUnit(srcSize.h, unit) * 100) / 100));
    setSizeError(null);
  };

  if (!open) return null;

  const isPdfPage = targetPage?.pdf !== undefined;
  const marginActive = initialGeom?.active === true;

  const buildSpec = (
    override?: Partial<{
      kind: ProceduralTemplateId;
      spacing: LineSpacingPreset;
      showMargin: boolean;
      lineTint: TemplateLineTint;
    }>,
  ): TemplateSpec => {
    if (templateTab === 'custom' && selectedCustomId) {
      const rec = customTemplates.find((c) => c.id === selectedCustomId);
      if (rec) return toCustomTemplateSpec(rec);
    }
    return {
      kind: override?.kind ?? procKind,
      spacing: override?.spacing ?? spacing,
      showMargin: override?.showMargin ?? showMargin,
      lineTint: override?.lineTint ?? lineTint,
    };
  };

  const applyNow = (patch: {
    readonly paper?: PaperId;
    readonly template?: TemplateSpec;
    readonly size?: PageSizePt;
  }): void => {
    applyPaperAndTemplate(ctx, {
      scope,
      pageId: targetPage?.id ?? null,
      ...patch,
    });
  };

  const handlePaperSelect = (nextPaper: PaperId): void => {
    setPaper(nextPaper);
    applyNow({ paper: nextPaper });
  };

  const handleProceduralSelect = (nextKind: ProceduralTemplateId): void => {
    setProcKind(nextKind);
    setSelectedCustomId(null);
    applyNow({
      template: {
        kind: nextKind,
        spacing,
        showMargin,
        lineTint,
      },
    });
  };

  const handleSpacingChange = (idx: number): void => {
    const next = SPACING_ORDER[idx] ?? 'college';
    setSpacing(next);
    applyNow({ template: buildSpec({ spacing: next }) });
  };

  const applySizeWithShrinkCheck = (nextSize: PageSizePt): void => {
    if (
      scope !== 'default' &&
      targetPage &&
      (nextSize.w < baseSize.w - 0.5 || nextSize.h < baseSize.h - 0.5)
    ) {
      const openAccessor = ctx.pages.page(targetPage.id);
      if (openAccessor) {
        void hasPageSizeOverflow(openAccessor, nextSize).then((overflow) => {
          if (overflow) {
            setPendingShrinkSize(nextSize);
          } else {
            applyNow({ size: nextSize });
          }
        });
        return;
      }
    }
    applyNow({ size: nextSize });
  };

  const handleSizePill = (id: PageSizePresetId): void => {
    setSizePreset(id);
    setSizeError(null);
    if (id !== 'custom') {
      const resolved = resolvePageSize(id, orientation);
      setCustomW(String(Math.round(ptToUnit(resolved.w, unit) * 100) / 100));
      setCustomH(String(Math.round(ptToUnit(resolved.h, unit) * 100) / 100));
      applySizeWithShrinkCheck(resolved);
    }
  };

  const handleOrientationChange = (next: Orientation): void => {
    setOrientation(next);
    if (sizePreset !== 'custom') {
      const resolved = resolvePageSize(sizePreset, next);
      applySizeWithShrinkCheck(resolved);
    } else {
      const wNum = Number.parseFloat(customW);
      const hNum = Number.parseFloat(customH);
      if (Number.isFinite(wNum) && Number.isFinite(hNum)) {
        const swappedW = next === 'portrait' ? Math.min(wNum, hNum) : Math.max(wNum, hNum);
        const swappedH = next === 'portrait' ? Math.max(wNum, hNum) : Math.min(wNum, hNum);
        setCustomW(String(swappedW));
        setCustomH(String(swappedH));
        const check = validateCustomPageSize({ width: swappedW, height: swappedH, unit });
        if (check.ok) {
          setSizeError(null);
          applySizeWithShrinkCheck(check.size);
        }
      }
    }
  };

  const commitCustomDimensions = (wStr: string, hStr: string, activeUnit: PageUnit): void => {
    const check = validateCustomPageSize({
      width: Number.parseFloat(wStr),
      height: Number.parseFloat(hStr),
      unit: activeUnit,
    });
    if (!check.ok) {
      setSizeError(t(check.errorKey));
      return;
    }
    setSizeError(null);
    applySizeWithShrinkCheck(check.size);
  };

  const handleFileImport = async (ev: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = ev.currentTarget.files?.[0];
    ev.currentTarget.value = '';
    if (!file) return;
    setImportError(null);

    const name = customName.trim() || file.name.replace(/\.[^.]+$/, '') || 'Custom template';

    try {
      if (file.type === 'application/pdf' && pdfImporter) {
        const result = await pdfImporter(file, name);
        if (!result.ok) {
          setImportError(t('state.importError', { filename: name }));
          return;
        }
        setSelectedCustomId(result.record.id);
        setCustomName('');
        applyNow({ template: toCustomTemplateSpec(result.record) });
        return;
      }

      if (!runtime.blobStore || !runtime.device || !runtime.ids || !runtime.clock) {
        setImportError(t('state.importError', { filename: name }));
        return;
      }

      const result = await importImageTemplate(file, name, {
        blobStore: runtime.blobStore,
        device: runtime.device,
        ids: runtime.ids,
        clock: runtime.clock,
      });
      if (!result.ok) {
        setImportError(t(result.errorKey));
        return;
      }
      setSelectedCustomId(result.record.id);
      setCustomName('');
      applyNow({ template: toCustomTemplateSpec(result.record) });
    } catch (err) {
      console.error('[templates] saving the template failed', err);
      setImportError(t('state.importNotSaved', { filename: name }));
    }
  };

  const spacingIndex = Math.max(0, SPACING_ORDER.indexOf(spacing));
  const spacingLabel =
    spacing === 'narrow'
      ? t('pages.spacingNarrow')
      : spacing === 'wide'
        ? t('pages.spacingWide')
        : t('pages.spacingCollege');

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('editor.paperTemplate')}
      detent="large"
      compact={compact}
      footer={
        <Button variant="primary" onClick={onClose}>
          {t('common.done')}
        </Button>
      }
    >
      <div className={styles.sheetSections} data-testid="paper-template-sheet">
        {/* 1. Apply Scope */}
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>{t('pages.applyScopeLabel')}</h3>
          <SegmentedControl
            label={t('pages.applyScopeLabel')}
            value={scope}
            onChange={(nextScope) => {
              setScope(nextScope);
              syncControlsFromSource(nextScope);
            }}
            options={[
              { value: 'current', label: t('pages.applyCurrent') },
              { value: 'all', label: t('pages.applyAll') },
              { value: 'default', label: t('pages.applyDefault') },
            ]}
          />
        </section>

        {/* 2. Decoupled D1 Paper Surface */}
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>{t('newNotebook.paperLabel')}</h3>
          <div
            className={styles.paperGrid}
            role="radiogroup"
            aria-label={t('newNotebook.paperLabel')}
          >
            {PAPER_IDS.map((id) => {
              const selected = paper === id;
              const tokens = PAPER_TOKENS[id];
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={[styles.paperSwatch, selected ? styles.paperSwatchSelected : '']
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => {
                    handlePaperSelect(id);
                  }}
                >
                  <span
                    className={styles.paperDot}
                    style={{ backgroundColor: tokens.surface }}
                    aria-hidden="true"
                  />
                  <span>{t(PAPER_LABEL_KEYS[id])}</span>
                </button>
              );
            })}
          </div>
          <p className={styles.caption}>{t('pages.paperCaption')}</p>
        </section>

        {/* 3. Built-in Procedural vs Custom Templates */}
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>{t('newNotebook.templateLabel')}</h3>
          <SegmentedControl
            roleMode="tablist"
            label={t('newNotebook.templateLabel')}
            value={templateTab}
            onChange={setTemplateTab}
            options={[
              { value: 'procedural', label: t('pages.tabProcedural') },
              { value: 'custom', label: t('pages.tabCustom') },
            ]}
          />

          {templateTab === 'procedural' ? (
            <>
              <div
                className={styles.templateGrid}
                role="radiogroup"
                aria-label={t('pages.tabProcedural')}
              >
                {PROCEDURAL_TEMPLATE_IDS.map((id) => {
                  const selected = selectedCustomId === null && procKind === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={[styles.templateCard, selected ? styles.templateCardSelected : '']
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => {
                        handleProceduralSelect(id);
                      }}
                    >
                      <div className={styles.templateThumb}>
                        <PaperPreview
                          paper={paper}
                          template={previewFor(id)}
                          showMargin={id === 'lined' && showMargin}
                        />
                      </div>
                      <span>{t(TEMPLATE_LABEL_KEYS[id])}</span>
                    </button>
                  );
                })}
              </div>

              {procKind !== 'blank' && (
                <>
                  <div className={styles.controlRow}>
                    <span>{t('pages.spacingLabel')}</span>
                    <Stepper
                      value={spacingIndex}
                      min={0}
                      max={SPACING_ORDER.length - 1}
                      step={1}
                      label={t('pages.spacingLabel')}
                      displayValue={spacingLabel}
                      onChange={handleSpacingChange}
                    />
                  </div>

                  <div className={styles.controlRow}>
                    <span>{t('pages.lineColorLabel')}</span>
                    <SegmentedControl
                      label={t('pages.lineColorLabel')}
                      value={lineTint}
                      onChange={(next) => {
                        setLineTint(next);
                        applyNow({ template: buildSpec({ lineTint: next }) });
                      }}
                      options={[
                        { value: 'subtle', label: t('pages.lineColorSubtle') },
                        { value: 'default', label: t('pages.lineColorDefault') },
                        { value: 'strong', label: t('pages.lineColorStrong') },
                      ]}
                    />
                  </div>
                </>
              )}

              {procKind === 'lined' && (
                <div className={styles.controlRow}>
                  <span>{t('pages.showMarginLine')}</span>
                  <Switch
                    checked={showMargin}
                    label={t('pages.showMarginLine')}
                    onChange={(next) => {
                      setShowMargin(next);
                      applyNow({ template: buildSpec({ showMargin: next }) });
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <div className={styles.section}>
              <TextField
                label={t('pages.customTemplateNameLabel')}
                value={customName}
                onChange={(ev) => {
                  setCustomName(ev.currentTarget.value);
                }}
              />
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={
                    pdfImporter
                      ? 'image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,application/pdf'
                      : 'image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif'
                  }
                  className={styles.hiddenInput}
                  onChange={(ev) => {
                    void handleFileImport(ev);
                  }}
                />
                <Button
                  variant="secondary"
                  icon="image-plus"
                  onClick={() => {
                    fileInputRef.current?.click();
                  }}
                >
                  {t('pages.importCustomTemplate')}
                </Button>
              </div>
              {importError && (
                <div role="alert" className={styles.errorBanner}>
                  {importError}
                </div>
              )}
              {customTemplates.length === 0 ? (
                <p className={styles.caption}>{t('pages.emptyCustomTemplates')}</p>
              ) : (
                <div className={styles.customList}>
                  {customTemplates.map((rec) => (
                    <div key={rec.id} className={styles.customItemRow}>
                      <Button
                        variant={selectedCustomId === rec.id ? 'primary' : 'ghost'}
                        onClick={() => {
                          setSelectedCustomId(rec.id);
                          applyNow({ template: toCustomTemplateSpec(rec) });
                        }}
                      >
                        {rec.name}
                      </Button>
                      <IconButton
                        icon="trash"
                        label={t('pages.deleteCustomTemplate')}
                        onClick={() => {
                          if (device) {
                            const removed = rec;
                            const prevList = device.get('pages.customTemplates');
                            void deleteCustomTemplate(rec.id, device).then(() => {
                              runtime.onToast?.({
                                key: 'pages.customTemplateRemoved',
                                params: { name: removed.name },
                                action: {
                                  key: 'editor.undo',
                                  run: () => {
                                    void device.set('pages.customTemplates', prevList);
                                  },
                                },
                              });
                            });
                          }
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* 4. Page Size & Orientation */}
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>{t('newNotebook.sizeLabel')}</h3>
          {isPdfPage ? (
            <p className={styles.caption}>
              {t('pageSize.pdfOriginal', {
                w: formatNumber(Math.round(targetPage.size.w)),
                h: formatNumber(Math.round(targetPage.size.h)),
              })}
            </p>
          ) : (
            <>
              <div
                className={styles.pillRow}
                role="radiogroup"
                aria-label={t('newNotebook.sizeLabel')}
              >
                {SIZE_PILLS.map((pill) => {
                  const selected = sizePreset === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={[styles.sizePill, selected ? styles.sizePillSelected : '']
                        .filter(Boolean)
                        .join(' ')}
                      onClick={() => {
                        handleSizePill(pill.id);
                      }}
                    >
                      {t(pill.labelKey)}
                    </button>
                  );
                })}
              </div>

              {sizePreset === 'custom' && (
                <div className={styles.customSizeGrid}>
                  <TextField
                    label={t('pageSize.widthLabel')}
                    type="number"
                    value={customW}
                    onChange={(ev) => {
                      const val = ev.currentTarget.value;
                      setCustomW(val);
                      const check = validateCustomPageSize({
                        width: Number.parseFloat(val),
                        height: Number.parseFloat(customH),
                        unit,
                      });
                      setSizeError(check.ok ? null : t(check.errorKey));
                    }}
                    onBlur={() => {
                      commitCustomDimensions(customW, customH, unit);
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter') {
                        commitCustomDimensions(customW, customH, unit);
                      }
                    }}
                  />
                  <TextField
                    label={t('pageSize.heightLabel')}
                    type="number"
                    value={customH}
                    onChange={(ev) => {
                      const val = ev.currentTarget.value;
                      setCustomH(val);
                      const check = validateCustomPageSize({
                        width: Number.parseFloat(customW),
                        height: Number.parseFloat(val),
                        unit,
                      });
                      setSizeError(check.ok ? null : t(check.errorKey));
                    }}
                    onBlur={() => {
                      commitCustomDimensions(customW, customH, unit);
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter') {
                        commitCustomDimensions(customW, customH, unit);
                      }
                    }}
                  />
                  <SegmentedControl
                    label={t('pageSize.unitLabel')}
                    value={unit}
                    onChange={(nextUnit) => {
                      // Minor 13: unit switch converts shown values and never resizes the page.
                      const wNum = Number.parseFloat(customW);
                      const hNum = Number.parseFloat(customH);
                      if (Number.isFinite(wNum)) {
                        const convertedW = ptToUnit(unitToPt(wNum, unit), nextUnit);
                        setCustomW(String(Math.round(convertedW * 100) / 100));
                      }
                      if (Number.isFinite(hNum)) {
                        const convertedH = ptToUnit(unitToPt(hNum, unit), nextUnit);
                        setCustomH(String(Math.round(convertedH * 100) / 100));
                      }
                      setUnit(nextUnit);
                    }}
                    options={[
                      { value: 'pt', label: t('pageSize.unitPt') },
                      { value: 'mm', label: t('pageSize.unitMm') },
                      { value: 'in', label: t('pageSize.unitIn') },
                    ]}
                  />
                </div>
              )}

              {sizeError && (
                <div role="alert" className={styles.errorBanner}>
                  {sizeError}
                </div>
              )}

              <div className={styles.controlRow}>
                <span>{t('pageSize.orientationLabel')}</span>
                <SegmentedControl
                  label={t('pageSize.orientationLabel')}
                  value={orientation}
                  onChange={handleOrientationChange}
                  options={[
                    { value: 'portrait', label: t('pageSize.portrait') },
                    { value: 'landscape', label: t('pageSize.landscape') },
                  ]}
                />
              </div>
            </>
          )}
        </section>

        {/* 5. Expandable +50% right margin (PAGE-5) */}
        <section className={styles.section}>
          <div className={styles.controlRow}>
            <div>
              <div className={styles.sectionTitle}>{t('editor.expandRightMargin')}</div>
              <p className={styles.caption}>{t('pages.marginRight50Hint')}</p>
            </div>
            <Switch
              checked={marginActive}
              label={t('editor.expandRightMargin')}
              onChange={() => {
                if (targetPage) {
                  void ctx.actions.invoke(
                    'page.toggleRightMargin',
                    { screen: 'editor', source: 'menu' },
                    { pageId: targetPage.id },
                  );
                }
              }}
            />
          </div>
        </section>
      </div>
      <Dialog
        open={pendingShrinkSize !== null}
        onClose={() => {
          setPendingShrinkSize(null);
        }}
        onConfirm={() => {
          if (pendingShrinkSize) {
            applyNow({ size: pendingShrinkSize });
          }
          setPendingShrinkSize(null);
        }}
        title={t('pages.pageSizeShrinkTitle')}
        body={t('pages.pageSizeShrinkBody')}
        confirmLabel={t('pages.pageSizeShrinkConfirm')}
        destructive
      />
    </Sheet>
  );
}
