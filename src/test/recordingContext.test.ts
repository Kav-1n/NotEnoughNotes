import { describe, expect, it } from 'vitest';
import { createRecordingContext } from './recordingContext';

describe('src/test/recordingContext.ts', () => {
  it('records draw calls and maintains a true save/restore state stack', () => {
    const ctx = createRecordingContext({ width: 512, height: 512 });
    expect(ctx.canvas).toEqual({ width: 512, height: 512 });
    expect(ctx.fillStyle).toBe('#000000');
    expect(ctx.globalAlpha).toBe(1);

    ctx.save();
    ctx.fillStyle = '#9373D1';
    ctx.globalAlpha = 0.48;
    ctx.globalCompositeOperation = 'multiply';
    ctx.translate(24, 36);
    ctx.scale(2, 2);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(100, 50);
    ctx.closePath();
    ctx.fill();

    expect(ctx.getTransform()).toEqual({ a: 2, b: 0, c: 0, d: 2, e: 24, f: 36 });
    expect(ctx.fillStyle).toBe('#9373D1');
    expect(ctx.globalAlpha).toBe(0.48);
    expect(ctx.globalCompositeOperation).toBe('multiply');

    ctx.restore();
    expect(ctx.fillStyle).toBe('#000000');
    expect(ctx.globalAlpha).toBe(1);
    expect(ctx.globalCompositeOperation).toBe('source-over');
    expect(ctx.getTransform()).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });

    expect(ctx.calls('lineTo')).toEqual([{ kind: 'call', method: 'lineTo', args: [100, 50] }]);
    expect(ctx.calls('fill')).toHaveLength(1);
  });

  it('supports dashes, rects, text measurement, and reset()', () => {
    const ctx = createRecordingContext();
    ctx.setLineDash([4, 2]);
    expect(ctx.getLineDash()).toEqual([4, 2]);
    ctx.clearRect(0, 0, 512, 512);
    ctx.fillRect(10, 10, 40, 40);
    const metrics = ctx.measureText('NotEnoughNotes');
    expect(metrics.width).toBeGreaterThan(0);
    expect(ctx.asCanvasContext()).toBe(ctx);

    ctx.reset();
    expect(ctx.log).toHaveLength(0);
    expect(ctx.getLineDash()).toEqual([]);
  });
});
