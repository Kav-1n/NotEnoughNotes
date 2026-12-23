import type { Rect } from '@/lib/pure/geometry';
import type { TilePageHost } from '../render/tiles';

function layer<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  element.className = className;
  return element;
}

export function createEngineDom(container: HTMLElement, label: string) {
  const doc = container.ownerDocument;
  const viewport = layer(doc, 'div', 'viewport');
  viewport.tabIndex = -1;
  viewport.dataset.nenCanvas = ''; // the focus target of the selection actions and the action bar
  viewport.setAttribute('aria-label', label);
  viewport.setAttribute('role', 'group'); // not a landmark: the surrounding <main> already carries this name
  Object.assign(viewport.style, {
    position: 'relative',
    flex: '1 1 0',
    minHeight: '0',
    overflow: 'hidden',
    touchAction: 'none',
  });
  const world = layer(doc, 'div', 'world');
  Object.assign(world.style, { position: 'absolute', inset: '0', transformOrigin: '0 0' });
  const footer = layer(doc, 'div', 'column-footer');
  footer.style.position = 'absolute';
  world.append(footer);
  const wet = layer(doc, 'canvas', 'wet');
  const overlay = layer(doc, 'div', 'overlay');
  const overlayCanvas = doc.createElement('canvas');
  for (const element of [wet, overlay]) {
    Object.assign(element.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    element.setAttribute('aria-hidden', 'true');
  }
  overlay.append(overlayCanvas);
  viewport.append(world, wet, overlay);
  const probes = doc.createElement('div');
  probes.hidden = true;
  viewport.append(probes);

  function createPage(id: string, label: string, inkLabel: string) {
    const element = layer(doc, 'div', 'page');
    element.dataset.pageId = id;
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', label);
    // `clip`, not `hidden`: a hidden box can still be scrolled by the browser, which would move ink and text off the
    // page's own coordinates.
    Object.assign(element.style, { position: 'absolute', overflow: 'clip' });
    const ink = layer(doc, 'div', 'page-ink');
    Object.assign(ink.style, { position: 'absolute', inset: '0' });
    ink.setAttribute('role', 'img');
    ink.setAttribute('aria-label', inkLabel);
    const text = layer(doc, 'div', 'text-layer');
    Object.assign(text.style, {
      position: 'absolute',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '2',
    });
    element.append(ink, text);
    world.insertBefore(element, footer);
    const host: TilePageHost<HTMLCanvasElement> = {
      place(canvas, tileLayer, rect, under) {
        canvas.className = `tile ${tileLayer}${under === true ? ' under' : ''}`;
        const sx = canvas.width > 0 ? rect.w / canvas.width : 1;
        const sy = canvas.height > 0 ? rect.h / canvas.height : 1;
        Object.assign(canvas.style, {
          position: 'absolute',
          left: '0px',
          top: '0px',
          width: `${String(canvas.width)}px`,
          height: `${String(canvas.height)}px`,
          transformOrigin: '0 0',
          transform: `translate(${String(rect.x)}px, ${String(rect.y)}px) scale(${String(sx)}, ${String(sy)})`,
          zIndex: String((tileLayer === 'ink' ? 1 : 0) - (under === true ? 2 : 0)),
          pointerEvents: 'none',
        });
        ink.append(canvas);
      },
      remove: (canvas) => {
        canvas.remove();
      },
    };
    let currentRect: Rect | null = null;
    let currentLabel = label;
    let currentPaper: string | undefined;
    return {
      element,
      text,
      host,
      describe(nextLabel: string, paper: string) {
        if (nextLabel !== currentLabel) {
          currentLabel = nextLabel;
          element.setAttribute('aria-label', nextLabel);
        }
        if (paper !== currentPaper) {
          currentPaper = paper;
          element.dataset.paper = paper;
        }
      },
      position(rect: Rect) {
        if (rect === currentRect) return;
        currentRect = rect;
        Object.assign(element.style, {
          left: '0px',
          top: '0px',
          width: `${String(rect.w)}px`,
          height: `${String(rect.h)}px`,
          transform: `translate(${String(rect.x)}px, ${String(rect.y)}px)`,
        });
      },
    };
  }

  const papers = new Map<string, HTMLElement>();
  const surfaces = new Map<string, string>();
  function paperVar(paper: string, name: string): string {
    let probe = papers.get(paper);
    if (probe === undefined) {
      probe = doc.createElement('div');
      probe.dataset.paper = paper;
      probes.append(probe);
      papers.set(paper, probe);
    }
    if (name !== '--paper-surface') {
      return doc.defaultView?.getComputedStyle(probe).getPropertyValue(name).trim() ?? '';
    }
    const cached = surfaces.get(paper);
    if (cached !== undefined) return cached;
    const value = doc.defaultView?.getComputedStyle(probe).getPropertyValue(name).trim() ?? '';
    surfaces.set(paper, value);
    return value;
  }

  return { viewport, world, footer, wet, overlay, overlayCanvas, createPage, paperVar };
}

export type PageDom = ReturnType<ReturnType<typeof createEngineDom>['createPage']>;
