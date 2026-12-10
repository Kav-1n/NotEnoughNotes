/** Engine extension: per-engine controller, state and every B5 action (item 5, 19). */
import type { Action } from '@/engine/actions/types';
import type { EngineExtension, EngineExtensionContext } from '@/engine/types';
import { t } from '@/ui/strings';
import { createController } from './controller';
import { loadTextEditor } from './loader';
import { bindText, createTextState } from './state';
import { isNoteFace, type NoteFace } from './style';
import { TEXT_TOOL_ID } from './tool';
import type { TextCommand, TextDeps } from './types';

let prefetched = false;

export function createTextExtension(deps: TextDeps) {
  return (ctx: EngineExtensionContext): EngineExtension => {
    const state = createTextState(() => {
      ctx.actions.changed();
    });
    const controller = createController(ctx, deps, state);
    const unbind = bindText(ctx.engine, state, controller);
    const readOnly = (): boolean => ctx.engine.getSnapshot('status').readOnly;
    const editing = (): boolean => state.getSnapshot().editing !== null;
    const canFormat = (): boolean => editing() && !readOnly();

    const command = (
      id: string,
      title: string,
      cmd: TextCommand['type'],
      key: string,
      checked?: () => boolean,
    ): Action => ({
      id,
      title,
      group: 'text',
      shortcuts: [{ key, mod: true }],
      inEditable: true,
      displayOnly: true,
      enabled: canFormat,
      ...(checked ? { checked } : {}),
      run: () => {
        controller.run({ type: cmd } as TextCommand);
      },
    });
    const snap = () => state.getSnapshot();
    const actions: Action<never>[] = [
      {
        id: 'tool.select:text',
        title: t('editor.toolText'),
        icon: 'type',
        group: 'tools',
        shortcuts: [{ key: 't' }],
        enabled: () => !readOnly(),
        checked: () => ctx.tools.activeId() === TEXT_TOOL_ID,
        run: () => void ctx.tools.select(TEXT_TOOL_ID),
      },
      {
        id: 'text.insertAt',
        title: t('text.insertBox'),
        group: 'text',
        enabled: () => !readOnly(),
        run: (actx) => controller.insertAt(actx.point, actx.source),
      },
      {
        id: 'text.stopEditing',
        title: t('text.formatDone'),
        group: 'text',
        enabled: editing,
        run: () => {
          controller.stopEditing('action');
        },
      },
      command('text.bold', t('text.bold'), 'bold', 'b', () => snap().marks.bold),
      command('text.italic', t('text.italic'), 'italic', 'i', () => snap().marks.italic),
      command(
        'text.underline',
        t('text.underline'),
        'underline',
        'u',
        () => snap().marks.underline,
      ),
      {
        id: 'text.strike',
        title: t('text.strike'),
        group: 'text',
        inEditable: true,
        enabled: canFormat,
        checked: () => snap().marks.strike,
        run: () => {
          controller.run({ type: 'strike' });
        },
      },
      {
        id: 'text.blockStyle',
        title: t('text.blockStyle'),
        group: 'text',
        inEditable: true,
        enabled: canFormat,
        run: (_c, a: { block: 'h1' | 'h2' | 'h3' | 'paragraph' }) => {
          controller.run({ type: 'blockStyle', block: a.block });
        },
      },
      {
        id: 'text.list',
        title: t('text.listBullet'),
        group: 'text',
        inEditable: true,
        enabled: canFormat,
        run: (_c, a: { kind: 'bullet' | 'ordered' | 'task' }) => {
          controller.run({ type: 'list', kind: a.kind });
        },
      },
      {
        id: 'text.face',
        title: t('text.face'),
        group: 'text',
        inEditable: true,
        enabled: canFormat,
        run: (_c, a: { face: NoteFace }) => {
          if (isNoteFace(a.face)) controller.setItemStyle({ face: a.face });
        },
      },
      {
        id: 'text.size',
        title: t('text.size'),
        group: 'text',
        inEditable: true,
        enabled: canFormat,
        run: (_c, a: { size: number }) => {
          if (Number.isFinite(a.size))
            controller.setItemStyle({ size: Math.min(36, Math.max(12, a.size)) });
        },
      },
      {
        id: 'text.color',
        title: t('text.color'),
        group: 'text',
        inEditable: true,
        enabled: canFormat,
        run: (_c, a: { color: string }) => {
          controller.run({ type: 'color', color: a.color });
        },
      },
    ];
    const offs = actions.map((a) => ctx.actions.register(a));

    if (!prefetched) {
      prefetched = true;
      void deps.idle
        .whenIdle()
        .then(() => loadTextEditor())
        .catch(() => {
          prefetched = false;
        });
    }
    return {
      destroy(): void {
        controller.destroy();
        for (const off of offs) off();
        unbind();
      },
    };
  };
}
