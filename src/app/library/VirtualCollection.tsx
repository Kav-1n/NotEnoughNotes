import { useEffect, useRef, useState, type ReactNode } from 'react';
import styles from './Library.module.css';

const WINDOW_THRESHOLD = 100;
const ROW_BUFFER = 3;

function sameWindow(a: WindowRange, b: WindowRange): boolean {
  return (
    a.columns === b.columns && a.rowHeight === b.rowHeight && a.first === b.first && a.end === b.end
  );
}

interface WindowRange {
  readonly columns: number;
  readonly rowHeight: number;
  readonly first: number;
  readonly end: number;
}

export function VirtualCollection<T extends { readonly id: string }>({
  entries,
  view,
  render,
}: {
  readonly entries: readonly T[];
  readonly view: 'grid' | 'list';
  readonly render: (entry: T) => ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const gauge = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<WindowRange>({
    columns: 1,
    rowHeight: 100,
    first: 0,
    end: 10,
  });
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const virtual = entries.length > WINDOW_THRESHOLD;

  useEffect(() => {
    if (!virtual) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const bounds = root.current?.getBoundingClientRect();
      const sample = gauge.current?.getBoundingClientRect();
      if (!bounds || !sample?.height || !sample.width) return;
      const columns = view === 'list' ? 1 : Math.max(1, Math.floor(bounds.width / sample.width));
      const rowHeight = sample.height;
      const first = Math.max(0, Math.floor(-bounds.top / rowHeight) - ROW_BUFFER);
      const end = Math.max(
        0,
        Math.ceil((window.innerHeight - bounds.top) / rowHeight) + ROW_BUFFER,
      );
      const next = { columns, rowHeight, first, end };
      setRange((previous) => (sameWindow(previous, next) ? previous : next));
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    const observer = new ResizeObserver(schedule);
    if (root.current) observer.observe(root.current);
    if (gauge.current) observer.observe(gauge.current);
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    window.addEventListener('resize', schedule);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [view, virtual]);

  if (!virtual)
    return (
      <ul className={view === 'grid' ? styles.grid : styles.list}>
        {entries.map((entry) => (
          <li key={entry.id}>{render(entry)}</li>
        ))}
      </ul>
    );

  const { first, end, columns, rowHeight } = range;
  const firstIndex = Math.min(entries.length, first * columns);
  const endIndex = Math.min(entries.length, end * columns);
  const indices = Array.from(
    { length: Math.max(0, endIndex - firstIndex) },
    (_, offset) => firstIndex + offset,
  );
  const focusIndex = focusedId === null ? -1 : entries.findIndex((entry) => entry.id === focusedId);
  if (focusIndex >= 0 && (focusIndex < firstIndex || focusIndex >= endIndex)) {
    indices.push(focusIndex);
    indices.sort((a, b) => a - b);
  }
  return (
    <div ref={root} data-view={view} className={styles.virtualRoot}>
      <div ref={gauge} className={styles.virtualGauge} aria-hidden="true" />
      <ul
        className={styles.virtualList}
        style={{ height: Math.ceil(entries.length / columns) * rowHeight }}
      >
        {indices.map((index) => {
          const entry = entries[index];
          if (entry === undefined) return null;
          return (
            <li
              key={entry.id}
              aria-posinset={index + 1}
              aria-setsize={entries.length}
              onFocus={() => {
                setFocusedId(entry.id);
              }}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setFocusedId(null);
              }}
              style={{
                insetBlockStart: Math.floor(index / columns) * rowHeight,
                insetInlineStart: `${String(((index % columns) * 100) / columns)}%`,
                inlineSize: `${String(100 / columns)}%`,
                blockSize: rowHeight,
              }}
            >
              {render(entry)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
