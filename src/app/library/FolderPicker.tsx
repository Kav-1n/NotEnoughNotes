import { t } from '@/ui/strings';
import { folderRows, type FolderProjection } from './projection';
import styles from './Library.module.css';

export function FolderPicker({
  folders,
  value,
  setValue,
}: {
  readonly folders: FolderProjection;
  readonly value: string | null;
  readonly setValue: (value: string | null) => void;
}) {
  return (
    <label className={styles.field}>
      {t('newNotebook.folderLabel')}
      <select
        value={value ?? ''}
        onChange={(event) => {
          setValue(event.currentTarget.value || null);
        }}
      >
        <option value="">{t('library.moveToRoot')}</option>
        {folderRows(folders).map(({ folder, level }) => (
          <option key={folder.id} value={folder.id}>
            {'  '.repeat(level - 1)}
            {folder.name}
          </option>
        ))}
      </select>
    </label>
  );
}
