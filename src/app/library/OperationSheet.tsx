import { useId, useState, type ReactNode } from 'react';
import { Sheet } from '@/ui/overlays';
import { Button, TextField } from '@/ui/primitives';
import { t } from '@/ui/strings';
import { FolderPicker } from './NewNotebookSheet';
import type { FolderProjection } from './projection';
import styles from './Library.module.css';

function OperationForm({
  title,
  confirm,
  close,
  submit,
  children,
  disabled = false,
}: {
  readonly title: string;
  readonly confirm: string;
  readonly close: () => void;
  readonly submit: () => void;
  readonly children: ReactNode;
  readonly disabled?: boolean;
}) {
  const id = useId();
  return (
    <Sheet
      open
      title={title}
      onClose={close}
      className={styles.operationSheet ?? ''}
      footer={
        <>
          <Button onClick={close}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" form={id} disabled={disabled}>
            {confirm}
          </Button>
        </>
      }
    >
      <form
        id={id}
        className={styles.fields}
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) submit();
        }}
      >
        {children}
      </form>
    </Sheet>
  );
}

export function NameSheet({
  title,
  label,
  value,
  confirm,
  close,
  onSave,
}: {
  readonly title: string;
  readonly label: string;
  readonly value: string;
  readonly confirm: string;
  readonly close: () => void;
  readonly onSave: (name: string) => void;
}) {
  const [name, setName] = useState(value);
  return (
    <OperationForm
      title={title}
      confirm={confirm}
      close={close}
      submit={() => {
        onSave(name.trim());
      }}
      disabled={!name.trim()}
    >
      <TextField
        autoFocus
        label={label}
        value={name}
        onChange={(event) => {
          setName(event.currentTarget.value);
        }}
      />
    </OperationForm>
  );
}

export function MoveSheet({
  title,
  folders,
  initial,
  close,
  onMove,
}: {
  readonly title: string;
  readonly folders: FolderProjection;
  readonly initial: string | null;
  readonly close: () => void;
  readonly onMove: (folder: string | null) => boolean;
}) {
  const [folder, setFolder] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  return (
    <OperationForm
      title={title}
      confirm={t('library.moveShort')}
      close={close}
      submit={() => {
        setInvalid(!onMove(folder));
      }}
    >
      <FolderPicker
        folders={folders}
        value={folder}
        setValue={(value) => {
          setFolder(value);
          setInvalid(false);
        }}
      />
      {invalid && (
        <p role="alert" className={styles.error}>
          {t('library.folderCycleError')}
        </p>
      )}
    </OperationForm>
  );
}

export function TagsSheet({
  initial,
  title,
  close,
  onSave,
}: {
  readonly initial: readonly string[];
  readonly title: string;
  readonly close: () => void;
  readonly onSave: (tagNames: readonly string[]) => void;
}) {
  const [names, setNames] = useState(initial);
  const [draft, setDraft] = useState('');
  function withDraft() {
    const name = draft.trim().replace(/^#+/, '').trim();
    return name && !names.some((entry) => entry.toLocaleLowerCase() === name.toLocaleLowerCase())
      ? [...names, name]
      : names;
  }
  return (
    <OperationForm
      title={title}
      confirm={t('common.save')}
      close={close}
      submit={() => {
        onSave(withDraft());
      }}
    >
      <div className={styles.chips}>
        {names.map((name) => (
          <Button
            key={name}
            iconEnd="x"
            aria-label={t('library.removeTag', { tag: name })}
            onClick={() => {
              setNames(names.filter((entry) => entry !== name));
            }}
          >
            #{name}
          </Button>
        ))}
      </div>
      <TextField
        autoFocus
        label={t('library.addTag')}
        placeholder={t('library.tagPlaceholder')}
        value={draft}
        onChange={(event) => {
          setDraft(event.currentTarget.value);
        }}
      />
      <Button
        onClick={() => {
          setNames(withDraft());
          setDraft('');
        }}
        disabled={!draft.trim()}
      >
        {t('library.addTag')}
      </Button>
    </OperationForm>
  );
}
