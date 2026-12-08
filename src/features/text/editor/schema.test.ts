// @vitest-environment jsdom
import { Editor, getSchema } from '@tiptap/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MARK_ORDER } from '../table';
import { tabExtension, textExtensions } from './schema';

describe('schema', () => {
  it('MARK_ORDER is the TipTap schema mark rank, outer to inner', () => {
    const marks = Object.keys(getSchema(textExtensions()).marks);
    expect([...MARK_ORDER].sort()).toEqual([...marks].sort());
    // Whatever subset of marks is applied, sorting by MARK_ORDER equals the schema's own mark order.
    fc.assert(
      fc.property(fc.subarray([...marks]), (subset) => {
        const bySchema = marks.filter((m) => subset.includes(m));
        const byTable = [...MARK_ORDER].filter((m) => subset.includes(m));
        expect(byTable).toEqual(bySchema);
      }),
    );
  });

  function press(editor: Editor, init: KeyboardEventInit): boolean {
    const ev = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
    return editor.view.someProp('handleKeyDown', (f) => f(editor.view, ev)) === true;
  }

  it('keybinding audit: history chords are left to history.undo/redo, marks stay native', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: [...textExtensions(), tabExtension(() => undefined)],
      content: '<p>hello</p>',
    });
    for (const init of [
      { key: 'z', ctrlKey: true },
      { key: 'z', ctrlKey: true, shiftKey: true },
      { key: 'y', ctrlKey: true },
    ]) {
      expect(press(editor, init)).toBe(false);
    }
    expect(press(editor, { key: 'b', ctrlKey: true })).toBe(true);
    expect(press(editor, { key: 'i', ctrlKey: true })).toBe(true);
    editor.destroy();
  });

  it('Tab outside a list calls tabOut and never inserts a tab', () => {
    let out = 0;
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: [...textExtensions(), tabExtension(() => (out += 1))],
      content: '<p>hello</p>',
    });
    expect(press(editor, { key: 'Tab' })).toBe(true);
    expect(out).toBe(1);
    expect(editor.getText()).toBe('hello');
    editor.destroy();
  });
});
