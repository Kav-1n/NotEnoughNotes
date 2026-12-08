import { useId, useRef, useState } from 'react';
import type { NotebookEntry, SmartViewRecord, TagRecord } from '@/model';
import { Sheet } from '@/ui/overlays';
import { Button, SegmentedControl, TagChip, TextField } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { formatNumber } from '@/ui/strings/format';
import { evaluateSmartView, hasActivePredicate } from './evaluate';
import styles from './SmartViews.module.css';
import type {
  SmartViewDateField,
  SmartViewDatePreset,
  SmartViewFilter,
  SmartViewTagMode,
} from './types';

export interface SmartViewSheetSaveValue extends SmartViewFilter {
  readonly name: string;
}

export interface SmartViewSheetProps {
  readonly initial?: SmartViewRecord | undefined;
  readonly tags: readonly TagRecord[];
  readonly activeNotebooks: readonly NotebookEntry[];
  readonly nowMs: number;
  readonly onClose: () => void;
  readonly onSave: (value: SmartViewSheetSaveValue) => void;
}

type StarredChoice = 'any' | 'starred' | 'unstarred';
type DateFieldChoice = 'any' | SmartViewDateField;

function toStarredChoice(starred: boolean | null): StarredChoice {
  if (starred === true) return 'starred';
  if (starred === false) return 'unstarred';
  return 'any';
}

function fromStarredChoice(choice: StarredChoice): boolean | null {
  if (choice === 'starred') return true;
  if (choice === 'unstarred') return false;
  return null;
}

export function SmartViewSheet({
  initial,
  tags,
  activeNotebooks,
  nowMs,
  onClose,
  onSave,
}: SmartViewSheetProps) {
  const formId = useId();
  const fromId = useId();
  const toId = useId();
  const savedRef = useRef(false);

  const [name, setName] = useState(initial?.name ?? '');
  const [selectedTags, setSelectedTags] = useState<readonly string[]>(initial?.tags ?? []);
  const [tagMode, setTagMode] = useState<SmartViewTagMode>(initial?.tagMode ?? 'any');
  const [starredChoice, setStarredChoice] = useState<StarredChoice>(
    toStarredChoice(initial?.starred ?? null),
  );
  const [dateFieldChoice, setDateFieldChoice] = useState<DateFieldChoice>(
    initial?.dateField ?? 'any',
  );
  const [datePreset, setDatePreset] = useState<SmartViewDatePreset>(
    initial?.datePreset ?? 'last7d',
  );
  const [dateFrom, setDateFrom] = useState(initial?.dateFrom ?? '');
  const [dateTo, setDateTo] = useState(initial?.dateTo ?? '');

  const dateField: SmartViewDateField | null = dateFieldChoice === 'any' ? null : dateFieldChoice;
  const resolvedDatePreset: SmartViewDatePreset | null = dateField === null ? null : datePreset;
  const resolvedDateFrom =
    dateField !== null && resolvedDatePreset === 'custom' && dateFrom ? dateFrom : null;
  const resolvedDateTo =
    dateField !== null && resolvedDatePreset === 'custom' && dateTo ? dateTo : null;

  const filter: SmartViewFilter = {
    tags: selectedTags,
    tagMode,
    starred: fromStarredChoice(starredChoice),
    dateField,
    datePreset: resolvedDatePreset,
    dateFrom: resolvedDateFrom,
    dateTo: resolvedDateTo,
  };

  const rangeInverted =
    resolvedDateFrom !== null && resolvedDateTo !== null && resolvedDateFrom > resolvedDateTo;
  const predicateActive = hasActivePredicate(filter);
  const trimmedName = name.trim();
  const canSave = trimmedName.length > 0 && predicateActive && !rangeInverted;

  const matchCount = evaluateSmartView(filter, activeNotebooks, { nowMs }).length;
  const liveTagIds = new Set(tags.map((tag) => tag.id));
  const deletedTagIds = selectedTags.filter((id) => !liveTagIds.has(id));

  function toggleTag(tagId: string) {
    setSelectedTags((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    );
  }

  return (
    <Sheet
      open
      title={t(initial ? 'library.editSmartView' : 'library.newSmartView')}
      onClose={onClose}
      className={styles.sheet ?? ''}
      footer={
        <div className={styles.footerWrap}>
          <span className={styles.footerCount} aria-live="polite">
            {matchCount === 1
              ? t('library.smartViewMatchCountOne')
              : t('library.smartViewMatchCount', { count: formatNumber(matchCount) })}
          </span>
          <div className={styles.footerActions}>
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button variant="primary" type="submit" form={formId} disabled={!canSave}>
              {t('common.save')}
            </Button>
          </div>
        </div>
      }
    >
      <form
        id={formId}
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSave || savedRef.current) return;
          savedRef.current = true;
          onSave({
            name: trimmedName,
            ...filter,
          });
        }}
      >
        <TextField
          autoFocus
          required
          label={t('library.smartViewNameLabel')}
          placeholder={t('library.smartViewNamePlaceholder')}
          value={name}
          onChange={(event) => {
            setName(event.currentTarget.value);
          }}
        />

        <div className={styles.group}>
          <span className={styles.groupLabel}>{t('library.smartViewTagsLabel')}</span>
          {tags.length === 0 && deletedTagIds.length === 0 ? (
            <p className={styles.hint}>{t('library.smartViewNoTagsHint')}</p>
          ) : (
            <>
              <div className={styles.chips}>
                {tags.map((tag) => (
                  <TagChip
                    key={tag.id}
                    label={tag.name}
                    selected={selectedTags.includes(tag.id)}
                    onClick={() => {
                      toggleTag(tag.id);
                    }}
                  />
                ))}
                {deletedTagIds.map((tagId) => (
                  <TagChip
                    key={tagId}
                    label={t('library.smartViewDeletedTag')}
                    selected
                    removeLabel={t('library.removeTag', {
                      tag: t('library.smartViewDeletedTag'),
                    })}
                    onRemove={() => {
                      setSelectedTags((prev) => prev.filter((id) => id !== tagId));
                    }}
                  />
                ))}
              </div>
              {selectedTags.length > 1 && (
                <div className={styles.segmentedWrap}>
                  <SegmentedControl
                    className={styles.segmented ?? ''}
                    label={t('library.smartViewTagModeLabel')}
                    value={tagMode}
                    onChange={setTagMode}
                    options={[
                      { value: 'any', label: t('library.smartViewTagModeAny') },
                      { value: 'all', label: t('library.smartViewTagModeAll') },
                    ]}
                  />
                </div>
              )}
            </>
          )}
        </div>

        <div className={styles.group}>
          <span className={styles.groupLabel}>{t('library.smartViewStarredLabel')}</span>
          <div className={styles.segmentedWrap}>
            <SegmentedControl
              className={styles.segmented ?? ''}
              label={t('library.smartViewStarredLabel')}
              value={starredChoice}
              onChange={setStarredChoice}
              options={[
                { value: 'any', label: t('library.smartViewStarredAny') },
                { value: 'starred', label: t('library.smartViewStarredOnly') },
                { value: 'unstarred', label: t('library.smartViewUnstarredOnly') },
              ]}
            />
          </div>
        </div>

        <div className={styles.group}>
          <span className={styles.groupLabel}>{t('library.smartViewDateFieldLabel')}</span>
          <div className={styles.segmentedWrap}>
            <SegmentedControl
              className={styles.segmented ?? ''}
              label={t('library.smartViewDateFieldLabel')}
              value={dateFieldChoice}
              onChange={setDateFieldChoice}
              options={[
                { value: 'any', label: t('library.smartViewDateAny') },
                { value: 'edited', label: t('library.smartViewDateEdited') },
                { value: 'created', label: t('library.smartViewDateCreated') },
              ]}
            />
          </div>
          {dateField !== null && (
            <div className={styles.segmentedWrap}>
              <SegmentedControl
                className={styles.segmented ?? ''}
                label={t('library.smartViewDatePresetLabel')}
                value={datePreset}
                onChange={setDatePreset}
                options={[
                  { value: 'today', label: t('library.smartViewDateToday') },
                  { value: 'last7d', label: t('library.smartViewDateLast7d') },
                  { value: 'last30d', label: t('library.smartViewDateLast30d') },
                  { value: 'custom', label: t('library.smartViewDateCustom') },
                ]}
              />
            </div>
          )}
          {dateField !== null && datePreset === 'custom' && (
            <div className={styles.dateRow}>
              <div className={styles.dateField}>
                <label htmlFor={fromId} className={styles.groupLabel}>
                  {t('library.smartViewDateFrom')}
                </label>
                <input
                  id={fromId}
                  type="date"
                  className={styles.dateInput}
                  value={dateFrom}
                  onChange={(event) => {
                    setDateFrom(event.currentTarget.value);
                  }}
                />
              </div>
              <div className={styles.dateField}>
                <label htmlFor={toId} className={styles.groupLabel}>
                  {t('library.smartViewDateTo')}
                </label>
                <input
                  id={toId}
                  type="date"
                  className={styles.dateInput}
                  value={dateTo}
                  onChange={(event) => {
                    setDateTo(event.currentTarget.value);
                  }}
                />
              </div>
            </div>
          )}
          {rangeInverted && (
            <p role="alert" className={styles.error}>
              {t('library.smartViewDateRangeError')}
            </p>
          )}
        </div>

        {!predicateActive && (
          <p className={styles.hint}>{t('library.smartViewPredicateRequired')}</p>
        )}
      </form>
    </Sheet>
  );
}
