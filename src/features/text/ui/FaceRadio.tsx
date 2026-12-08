import { useRef, type JSX, type KeyboardEvent } from 'react';
import { FACE_VAR, NOTE_FACES, type NoteFace } from '../style';
import styles from './FaceRadio.module.css';

export interface FaceRadioProps {
  readonly label: string;
  readonly value: NoteFace;
  readonly labelOf: (face: NoteFace) => string;
  readonly onChange: (face: NoteFace) => void;
}

/** Font Family radio group (03 §2.6): each option is drawn in its own face. Roving tabindex, arrow keys, Home/End. */
export function FaceRadio({ label, value, labelOf, onChange }: FaceRadioProps): JSX.Element {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (index: number, e: KeyboardEvent<HTMLButtonElement>): void => {
    const n = NOTE_FACES.length;
    let next: number;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (index - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    else return;
    e.preventDefault();
    const face = NOTE_FACES[next];
    if (face) onChange(face);
    refs.current[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={styles.group}>
      {NOTE_FACES.map((face, i) => (
        <button
          key={face}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={face === value}
          tabIndex={face === value ? 0 : -1}
          className={styles.option}
          data-face={face}
          style={{ fontFamily: FACE_VAR[face] }}
          onClick={() => {
            onChange(face);
          }}
          onKeyDown={(e) => {
            onKeyDown(i, e);
          }}
        >
          {labelOf(face)}
        </button>
      ))}
    </div>
  );
}
