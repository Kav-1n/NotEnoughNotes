import type { JSX } from 'react';
import type { PaperId } from '@/design/tokens';
import styles from './PaperPreview.module.css';

export type PaperTemplateId = 'blank' | 'lined' | 'grid' | 'dot' | 'cornell';

export interface PaperPreviewProps {
  readonly paper: PaperId;
  readonly template?: PaperTemplateId;
  readonly showMargin?: boolean;
  readonly className?: string;
}

const TEMPLATE_CLASS: Readonly<Record<PaperTemplateId, string>> = {
  blank: '',
  lined: styles.lined ?? '',
  grid: styles.grid ?? '',
  dot: styles.dot ?? '',
  cornell: styles.cornell ?? '',
};

/**
 * Pure decorative paper/template thumbnail preview (`data-paper` isolated from chrome theme).
 * Per D3 re-check m3: draws its pattern solely with CSS, contains zero text nodes, and is `aria-hidden="true"`.
 */
export function PaperPreview({
  paper,
  template = 'lined',
  showMargin = false,
  className,
}: PaperPreviewProps): JSX.Element {
  return (
    <div
      data-paper={paper}
      data-template={template}
      aria-hidden="true"
      className={[styles.paper, TEMPLATE_CLASS[template], className ?? '']
        .filter(Boolean)
        .join(' ')}
    >
      {showMargin && template === 'lined' ? <span className={styles.marginLine} /> : null}
      {template === 'cornell' ? (
        <>
          <span className={styles.cornellHeader} />
          <span className={styles.cornellCue} />
          <span className={styles.cornellSummary} />
        </>
      ) : null}
    </div>
  );
}
