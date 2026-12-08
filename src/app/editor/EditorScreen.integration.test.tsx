import { StrictMode } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BALLPOINT_ID } from '@/engine/tools/ballpoint';
import { type DocId, notebookDocId, notebookOf, pageDocId } from '@/model';
import { createRecordingContext } from '@/test/recordingContext';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { t } from '@/ui/strings';
import { ServicesProvider } from '../services';
import { resetSlots } from '../slots';
import { resetStatusStore } from '../status';
import EditorScreen from './EditorScreen';

// No module mocks: the real `mountEngine`, engine and toolbar chrome over `createTestServices` (B1b-fix ruling 14).

const navigate = vi.fn();
const router = { navigate } as unknown as Parameters<typeof EditorScreen>[0]['router'];
const held: DocId[] = [];
let handle: TestServicesHandle;
let errors: ReturnType<typeof vi.spyOn>;

async function hold(id: DocId) {
  const doc = await handle.services.docStore.open(id);
  held.push(id);
  return doc;
}

beforeEach(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    createRecordingContext() as unknown as CanvasRenderingContext2D,
  );
  errors = vi.spyOn(console, 'error');
  handle = await createTestServices();
  const { library, model } = handle.services;
  library.accessor.create({ id: 'nb1', title: 'Geometry' });
  // The notebook's documents stay loaded: under jsdom a document read back from fake-indexeddb carries another
  // realm's `Uint8Array`, fails DocStore's decode check and would open as corrupt (read-only).
  const notebook = await hold(notebookDocId('nb1'));
  notebookOf(notebook, model).pages.create({ id: 'pg1' }, 'local');
  await hold(pageDocId('pg1'));
});

afterEach(async () => {
  cleanup();
  resetSlots();
  resetStatusStore();
  for (const id of held.splice(0)) handle.services.docStore.release(id);
  await handle.dispose();
});

function editor() {
  return (
    <StrictMode>
      <ServicesProvider services={handle.services}>
        <EditorScreen route={{ kind: 'editor', notebookId: 'nb1' }} router={router} />
      </ServicesProvider>
    </StrictMode>
  );
}

/** Lets engine frames, timers and DocStore commits run until `done` holds. */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !done(); i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      handle.frames.step();
    });
  }
  expect(done()).toBe(true);
}

function button(name: string): HTMLButtonElement | null {
  return screen.queryByRole<HTMLButtonElement>('button', { name });
}

describe('EditorScreen integration (unmocked)', () => {
  it('mounts once under StrictMode, enables Pen when mounted, and unmounts cleanly', async () => {
    const view = render(editor());
    await until(() => button(t('editor.toolPen'))?.disabled === false);
    // StrictMode's first session was closed: one viewport, one Ballpoint registration.
    expect(view.container.querySelectorAll('.viewport')).toHaveLength(1);
    expect(handle.services.tools.get(BALLPOINT_ID)).toBeDefined();
    // Nothing to undo yet.
    expect(button(t('editor.undo'))?.disabled).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    view.unmount();
    await until(() => handle.services.actions.get('history.undo') === undefined);
    expect(handle.services.tools.get(BALLPOINT_ID)).toBeUndefined();
    expect(view.container.querySelector('.viewport')).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });

  it('renders Pen and Undo as disabled buttons, with the read-only banner, while the store is read-only', async () => {
    handle.services.store.close();
    expect(handle.services.docStore.isReadOnly(notebookDocId('nb1'))).toBe(true);
    const view = render(editor());
    await until(() => screen.queryByText(t('state.readOnlyBanner')) !== null);
    await until(() => button(t('editor.toolPen')) !== null);
    expect(view.container.querySelectorAll('.viewport')).toHaveLength(1);
    expect(button(t('editor.toolPen'))?.disabled).toBe(true);
    expect(button(t('editor.undo'))?.disabled).toBe(true);
    view.unmount();
    expect(errors).not.toHaveBeenCalled();
  });
});
