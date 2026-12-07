import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PaperPreview } from './PaperPreview';

afterEach(cleanup);

describe('src/ui/paper/PaperPreview', () => {
  it('stamps data-paper, is aria-hidden, and contains zero text nodes (D3 re-check m3)', () => {
    const papers = ['white', 'ivory', 'lavenderMist', 'dark', 'oled'] as const;
    const templates = ['blank', 'lined', 'grid', 'dot', 'cornell'] as const;

    for (const paper of papers) {
      for (const template of templates) {
        const { container, unmount } = render(
          <PaperPreview paper={paper} template={template} showMargin />,
        );
        const el = container.firstElementChild;
        expect(el?.getAttribute('data-paper')).toBe(paper);
        expect(el?.getAttribute('aria-hidden')).toBe('true');
        expect(el?.textContent).toBe('');
        unmount();
      }
    }
  });
});
