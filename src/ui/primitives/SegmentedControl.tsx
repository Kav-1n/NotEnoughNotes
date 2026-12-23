import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from '@/ui/icons';
import styles from './Forms.module.css';

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly icon?: IconName;
  readonly disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  readonly options: readonly SegmentedOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly label: string;
  readonly roleMode?: 'radiogroup' | 'tablist';
  readonly className?: string;
}

/**
 * Pure fit predicate for R1: returns `true` when the one-row natural width (`requiredWidth`)
 * fits inside the container's available width (`availableWidth`) without overflowing.
 * Half-pixel tolerance absorbs sub-pixel rounding across DPRs.
 */
export function segmentedFitsOnOneRow(requiredWidth: number, availableWidth: number): boolean {
  if (requiredWidth <= 0 || availableWidth <= 0) return true;
  return requiredWidth <= availableWidth + 0.5;
}

/**
 * Finds the nearest ancestor whose content box defines the maximum width available to the
 * segmented group without depending on whether the group itself is currently stacked.
 */
function findMeasureContainer(group: HTMLElement): HTMLElement | null {
  let cur: HTMLElement | null = group.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const cs = getComputedStyle(cur);
    const parentDisplay = cur.parentElement ? getComputedStyle(cur.parentElement).display : '';
    const isShrinkWrapper =
      cs.display === 'inline-flex' ||
      cs.display === 'inline-block' ||
      (cs.flexGrow === '0' && cs.flexBasis === 'auto' && parentDisplay.includes('flex'));
    if (!isShrinkWrapper && cur.clientWidth > 0) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return group.parentElement;
}

function innerContentWidth(el: HTMLElement): number {
  const cs = getComputedStyle(el);
  const padL = Number.parseFloat(cs.paddingLeft) || 0;
  const padR = Number.parseFloat(cs.paddingRight) || 0;
  return Math.max(0, el.clientWidth - padL - padR);
}

/**
 * Copies the one-row segment typography/padding/direction onto the probe (so caller `className` overrides are
 * measured accurately) and reports an explicit CSS grid override (V1's 2x2 pen-type grid under large text).
 *
 * The fit decision must not depend on its own result, or the control can flip back and forth, and stylesheet rules
 * may restyle segments while stacked. So the styles come from a throwaway copy of the control without the stacked
 * state, placed beside it: the copy must not be inside the group, or stacked descendant rules would still reach it.
 * The control on screen is never changed: un-stacking it, even for one synchronous read, shortens the sheet and
 * clamps its scroll position.
 */
function readOneRowStyles(
  group: HTMLElement,
  probe: HTMLElement,
  sampleBtn: HTMLButtonElement | null,
): { isGrid: boolean } {
  const copy = group.cloneNode(false) as HTMLElement;
  if (styles.segmentedStacked) copy.classList.remove(styles.segmentedStacked);
  copy.removeAttribute('data-stacked');
  copy.style.position = 'absolute';
  copy.style.visibility = 'hidden';
  copy.setAttribute('aria-hidden', 'true');
  const sampleCopy = sampleBtn?.cloneNode(true) as HTMLElement | undefined;
  if (sampleCopy) copy.append(sampleCopy);
  group.after(copy);
  const isGrid = getComputedStyle(copy).display === 'grid';
  if (sampleCopy && !isGrid) {
    const bcs = getComputedStyle(sampleCopy);
    for (const child of Array.from(probe.children)) {
      if (child instanceof HTMLElement) {
        child.style.flexDirection = bcs.flexDirection;
        child.style.paddingLeft = bcs.paddingLeft;
        child.style.paddingRight = bcs.paddingRight;
        child.style.fontSize = bcs.fontSize;
        child.style.lineHeight = bcs.lineHeight;
        child.style.gap = bcs.gap;
      }
    }
  }
  copy.remove();
  return { isGrid };
}

/**
 * Inserts zero-width `<wbr />` break opportunities at camelCase word boundaries (2+ lowercase letters
 * followed by an uppercase + lowercase letter, e.g. "NotEnoughNotes" -> "Not<wbr/>Enough<wbr/>Notes")
 * so narrow stacked segments wrap between words rather than mid-word, while keeping `textContent`
 * and accessible names identical.
 */
function renderLabelWithWbr(text: string): ReactNode {
  const parts = text.split(/(?<=[a-z]{2})(?=[A-Z][a-z])/);
  if (parts.length <= 1) return text;
  return parts.map((part, i) => (
    <Fragment key={i}>
      {i > 0 ? <wbr /> : null}
      {part}
    </Fragment>
  ));
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  roleMode = 'radiogroup',
  className,
}: SegmentedControlProps<T>): JSX.Element {
  const groupRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLSpanElement | null>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [stacked, setStacked] = useState(false);
  const itemRole = roleMode === 'tablist' ? 'tab' : 'radio';

  const remeasure = useCallback((): void => {
    const group = groupRef.current;
    const probe = measureRef.current;
    if (!group || !probe) return;
    const { isGrid } = readOneRowStyles(group, probe, btnRefs.current[0] ?? null);
    if (isGrid) {
      setStacked(false);
      return;
    }
    const container = findMeasureContainer(group);
    if (!container) return;
    const availableWidth = innerContentWidth(container);
    const probeRect = probe.getBoundingClientRect();
    const requiredWidth = Math.max(probe.scrollWidth, probeRect.width);
    setStacked(!segmentedFitsOnOneRow(requiredWidth, availableWidth));
  }, []);

  const optionSignature = options.map((o) => `${o.value}\0${o.label}\0${o.icon ?? ''}`).join('\n');

  useLayoutEffect(() => {
    remeasure();
    const group = groupRef.current;
    const sentinel = sentinelRef.current;
    const container = group ? findMeasureContainer(group) : null;

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => {
        remeasure();
      });
      if (container) ro.observe(container);
      // Observe the unpinned sentinel (not `probe`, which `remeasure()` mutates) so text-size,
      // font, and label changes trigger a re-measure without ResizeObserver loop errors (Q2d D1).
      if (sentinel) ro.observe(sentinel);
      if (group && group !== container) ro.observe(group);
    }

    return () => {
      ro?.disconnect();
    };
  }, [optionSignature, remeasure]);

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>): void => {
    const enabledIndices = options.map((opt, i) => (opt.disabled ? -1 : i)).filter((i) => i >= 0);
    if (enabledIndices.length === 0) return;

    const currentPos = enabledIndices.indexOf(index);
    let nextIdx: number | undefined;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIdx = enabledIndices[(currentPos + 1) % enabledIndices.length];
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIdx = enabledIndices[(currentPos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (event.key === 'Home') {
      nextIdx = enabledIndices[0];
    } else if (event.key === 'End') {
      nextIdx = enabledIndices[enabledIndices.length - 1];
    } else {
      return;
    }

    if (nextIdx === undefined) return;
    event.preventDefault();
    const target = options[nextIdx];
    if (target) {
      onChange(target.value);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      ref={groupRef}
      role={roleMode}
      aria-label={label}
      data-stacked={stacked ? 'true' : undefined}
      className={[styles.segmented, stacked ? styles.segmentedStacked : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
    >
      <div aria-hidden="true" className={styles.segMeasureClip}>
        <div ref={measureRef} className={styles.segMeasure}>
          {options.map((opt) => (
            <span key={opt.value} className={styles.segMeasureItem}>
              {opt.icon ? <Icon name={opt.icon} size="sm" /> : null}
              <span>{opt.label}</span>
            </span>
          ))}
        </div>
        <span ref={sentinelRef} className={styles.segMeasureSentinel}>
          {options.map((opt) => opt.label).join(' ')}
        </span>
      </div>
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role={itemRole}
            aria-checked={roleMode === 'radiogroup' ? selected : undefined}
            aria-selected={roleMode === 'tablist' ? selected : undefined}
            tabIndex={selected ? 0 : -1}
            disabled={opt.disabled}
            className={[styles.segBtn, selected ? styles.segBtnActive : '']
              .filter(Boolean)
              .join(' ')}
            onClick={() => {
              if (!opt.disabled) {
                onChange(opt.value);
              }
            }}
            onKeyDown={(ev) => {
              handleKeyDown(idx, ev);
            }}
          >
            {opt.icon ? <Icon name={opt.icon} size="sm" /> : null}
            <span>{stacked ? renderLabelWithWbr(opt.label) : opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
