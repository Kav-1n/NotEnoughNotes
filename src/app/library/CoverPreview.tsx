import type { PaperId } from '@/design/tokens';
import { PaperPreview } from '@/ui/paper';
import { COVERS, type Cover, type CoverSpec } from './covers';
import styles from './Library.module.css';

export function CoverPreview({
  cover,
  paper = 'white',
  template = 'lined',
}: {
  readonly cover: Cover;
  readonly paper?: PaperId;
  readonly template?: Parameters<typeof PaperPreview>[0]['template'];
}) {
  if (cover.kind === 'page1') return <PaperPreview paper={paper} template={template} />;
  const spec: CoverSpec = COVERS[cover.id];
  return (
    <div
      className={styles.cover}
      data-paper={spec.paper}
      style={{ backgroundColor: spec.color }}
      aria-hidden="true"
    />
  );
}
