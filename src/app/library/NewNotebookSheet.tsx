import { useId, useState, useSyncExternalStore } from 'react';
import type { PaperId } from '@/design/tokens';
import { Sheet } from '@/ui/overlays';
import { Button, TextField } from '@/ui/primitives';
import { t, type StringKeyWithoutParams } from '@/ui/strings';
import type { AppServices } from '../services';
import { CoverPreview } from './CoverPreview';
import { COVERS, readCover, type Cover } from './covers';
import { FolderPicker } from './FolderPicker';
import { notebookDefaults, type NewNotebook } from './operations';
import type { FolderProjection } from './projection';
import { matchTemplateChip, resolveTemplateChip, templateForCreate } from './templateMatch';
import { getTemplateOptions, libraryTemplates } from './templates';
import styles from './Library.module.css';

const papers = {
  white: 'paper.white',
  ivory: 'paper.ivory',
  lavenderMist: 'paper.mist',
  dark: 'paper.slate',
  oled: 'paper.oled',
} as const satisfies Record<PaperId, StringKeyWithoutParams>;

export function NewNotebookSheet({
  services,
  folders,
  folderId,
  compact,
  busy,
  onCreate,
  close,
}: {
  readonly services: AppServices;
  readonly folders: FolderProjection;
  readonly folderId: string | null;
  readonly compact: boolean;
  readonly busy: boolean;
  readonly onCreate: (input: NewNotebook) => void;
  readonly close: () => void;
}) {
  const extension = useSyncExternalStore(libraryTemplates.subscribe, libraryTemplates.get);
  const { templates, sizes } = getTemplateOptions(extension);
  const [defaults] = useState(() => notebookDefaults(services));
  const [title, setTitle] = useState('');
  const [folder, setFolder] = useState(folderId);
  const [cover, setCover] = useState<Cover>({ kind: 'page1' });
  const [paper, setPaper] = useState(defaults.paper);
  // Derived on every render, so the default's chip is selected whether or not the catalogue has
  // registered, and follows it if it registers or changes while the sheet is open (T12b).
  const [pickedTemplateId, setTemplate] = useState<string | null>(null);
  const defaultTemplateId = matchTemplateChip(templates, defaults.template);
  const templateId = resolveTemplateChip(templates, pickedTemplateId, defaultTemplateId);
  const [sizeId, setSize] = useState(
    () =>
      sizes.find((item) => item.value.w === defaults.size.w && item.value.h === defaults.size.h)
        ?.id ?? '',
  );
  const template = templates.find((item) => item.id === templateId);
  const size = sizes.find((item) => item.id === sizeId);
  const paperGroup = useId();
  const paperLegendId = useId();
  const templateGroup = useId();
  const templateLegendId = useId();
  const form = useId();
  const templateKind =
    typeof defaults.template === 'object' &&
    defaults.template !== null &&
    'kind' in defaults.template
      ? defaults.template.kind
      : undefined;
  const defaultPreview =
    templateKind === 'blank' ||
    templateKind === 'grid' ||
    templateKind === 'dot' ||
    templateKind === 'cornell'
      ? templateKind
      : 'lined';

  return (
    <Sheet
      open
      onClose={close}
      title={t('newNotebook.title')}
      compact={compact}
      className={styles.createSheet ?? ''}
      footer={
        <>
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button variant="primary" form={form} type="submit" disabled={!title.trim() || busy}>
            {t('newNotebook.createCta')}
          </Button>
        </>
      }
    >
      <form
        id={form}
        className={styles.createForm}
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || !title.trim()) return;
          onCreate({
            title: title.trim(),
            cover,
            folder,
            defaults: {
              paper,
              size: size?.value ?? defaults.size,
              template: templateForCreate(template, defaultTemplateId, defaults.template),
            },
          });
        }}
      >
        <div className={styles.createPreview}>
          <CoverPreview
            cover={cover}
            paper={paper}
            template={template?.preview ?? defaultPreview}
          />
        </div>
        <div className={styles.fields}>
          <TextField
            autoFocus
            label={t('newNotebook.nameLabel')}
            value={title}
            placeholder={t('newNotebook.namePlaceholder')}
            onChange={(event) => {
              setTitle(event.currentTarget.value);
            }}
          />
          <label className={styles.field}>
            {t('newNotebook.coverLabel')}
            <select
              value={cover.kind === 'palette' ? cover.id : ''}
              onChange={(event) => {
                setCover(readCover({ kind: 'palette', id: event.currentTarget.value }));
              }}
            >
              <option value="">{t('library.coverPage1')}</option>
              {Object.entries(COVERS).map(([id, value]) => (
                <option key={id} value={id}>
                  {t(value.name)}
                </option>
              ))}
            </select>
          </label>
          <fieldset className={styles.choices} role="radiogroup" aria-labelledby={paperLegendId}>
            <legend id={paperLegendId}>{t('newNotebook.paperLabel')}</legend>
            {Object.entries(papers).map(([id, label]) => (
              <label key={id} data-checked={paper === id ? 'true' : undefined}>
                <input
                  type="radio"
                  name={paperGroup}
                  checked={paper === id}
                  onChange={() => {
                    setPaper(id as PaperId);
                  }}
                />
                <span>{t(label)}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className={styles.choices} role="radiogroup" aria-labelledby={templateLegendId}>
            <legend id={templateLegendId}>{t('newNotebook.templateLabel')}</legend>
            {templates.map((item) => (
              <label key={item.id} data-checked={item.id === templateId ? 'true' : undefined}>
                <input
                  type="radio"
                  name={templateGroup}
                  checked={item.id === templateId}
                  onChange={() => {
                    setTemplate(item.id);
                  }}
                />
                <span>{t(item.label)}</span>
              </label>
            ))}
          </fieldset>
          <label className={styles.field}>
            {t('newNotebook.sizeLabel')}
            <select
              value={sizeId}
              onChange={(event) => {
                setSize(event.currentTarget.value);
              }}
            >
              {sizeId === '' && <option value="">{formatSize(defaults.size)}</option>}
              {sizes.map((item) => (
                <option key={item.id} value={item.id}>
                  {t(item.label)}
                </option>
              ))}
            </select>
          </label>
          <FolderPicker folders={folders} value={folder} setValue={setFolder} />
        </div>
      </form>
    </Sheet>
  );
}

function formatSize(size: { w: number; h: number }): string {
  const format = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
  return `${format.format(size.w)} × ${format.format(size.h)}`;
}
