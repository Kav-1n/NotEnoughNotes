/**
 * The content writer's graphics-state cache: an operator is written once until its value changes (B7f adds the line
 * join), and `save`/`restore` keep the cache in step with `q`/`Q`.
 */
import { describe, expect, it } from 'vitest';
import { ContentWriter } from './content';

function text(w: ContentWriter): string {
  return new TextDecoder().decode(w.bytes());
}

describe('ContentWriter', () => {
  it('writes the line join once until it changes, from the PDF default 0 (miter)', () => {
    const w = new ContentWriter();
    w.lineJoin(0);
    w.lineJoin(1);
    w.lineJoin(1);
    w.lineJoin(2);
    expect(text(w)).toBe('1 j\n2 j');
  });

  it('keeps the width, cap and join cache in step with q and Q', () => {
    const w = new ContentWriter();
    w.save();
    w.lineWidth(4);
    w.lineCap(1);
    w.lineJoin(1);
    w.restore();
    // Back to the defaults after Q, so they are written again, then not until they change.
    for (let i = 0; i < 2; i++) {
      w.lineWidth(4);
      w.lineCap(1);
      w.lineJoin(1);
    }
    w.lineCap(0);
    expect(text(w)).toBe(['q', '4 w', '1 J', '1 j', 'Q', '4 w', '1 J', '1 j', '0 J'].join('\n'));
  });
});
