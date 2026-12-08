import { describe, expect, it } from 'vitest';
import { EDITOR_ICON_MAP } from '@/ui/icons/editorIcons';
import { ICON_NAMES, isIconName, registerIcons } from '@/ui/icons/Icon';
import { editorStrings } from './editor';
import { registerEditorCatalogues } from './registerEditor';
import { catalog, registerStrings, t } from './t';

describe('registerEditor (the single registration path)', () => {
  it('registers editor strings and icons (the Vitest setup file imported it)', () => {
    expect(t('editor.toolPen')).toBe(editorStrings['editor.toolPen']);
    expect(isIconName('fountain-pen')).toBe(true);
  });

  it('registers nothing twice on a second call or a second registration of the same data', () => {
    const icons = [...ICON_NAMES];
    const keys = Object.keys(catalog).length;
    registerEditorCatalogues();
    registerEditorCatalogues();
    registerIcons(EDITOR_ICON_MAP);
    registerStrings(editorStrings);
    expect([...ICON_NAMES]).toEqual(icons);
    expect(new Set(ICON_NAMES).size).toBe(ICON_NAMES.length);
    expect(Object.keys(catalog)).toHaveLength(keys);
  });

  it('falls back to the key and an empty box for names in no catalogue', () => {
    expect(isIconName('no-such-icon-anywhere')).toBe(false);
    expect(t('nope.notAKey' as never)).toBe('nope.notAKey');
  });
});
