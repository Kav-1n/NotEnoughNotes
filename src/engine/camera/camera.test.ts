import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createCameraModel, rubberBand } from './camera';
import { MAX_ZOOM, PAGE_GAP_PT } from './constants';

const LETTER = {
  maxPageWidth: 612,
  contentBottom: PAGE_GAP_PT + 10 * (792 + PAGE_GAP_PT) - PAGE_GAP_PT,
};

function camera(width = 1024, height = 768, dpr = 2, reducedMotion = false) {
  const cam = createCameraModel({ reducedMotion });
  cam.setExtent(LETTER);
  cam.setViewport({ width, height, dpr });
  return cam;
}

describe('camera clamp', () => {
  it('starts at fit width with the column centred', () => {
    const cam = camera();
    const fit = 1024 / (612 + 2 * PAGE_GAP_PT);
    expect(cam.isFitWidth()).toBe(true);
    expect(cam.view().zoom).toBeCloseTo(fit, 9);
    const left = cam.toViewport({ x: -612 / 2 - PAGE_GAP_PT, y: 0 });
    expect(left.x).toBeCloseTo(0, 0);
  });

  it('clamps zoom to min(fit × 0.5, 0.25) and 8', () => {
    const cam = camera();
    cam.setZoom(100);
    expect(cam.view().zoom).toBe(MAX_ZOOM);
    cam.setZoom(0.0001);
    expect(cam.view().zoom).toBe(Math.min(cam.fitWidthZoom() * 0.5, 0.25));
    expect(cam.isFitWidth()).toBe(false);
  });

  it('keeps at least 35 % of the viewport as overscroll after the last page', () => {
    const cam = camera();
    cam.panBy(0, 1e9);
    const v = cam.view();
    const vhPt = 768 / v.zoom;
    const bottomOfView = v.y + vhPt;
    // Display positions snap to device pixels (≤ half a device px).
    expect(bottomOfView - LETTER.contentBottom).toBeGreaterThanOrEqual(
      0.35 * vhPt - 0.5 / (v.zoom * 2),
    );
    cam.panBy(0, -1e9);
    expect(cam.view().y).toBe(0);
  });

  it('centres the column horizontally when it is narrower than the viewport', () => {
    const cam = camera();
    cam.setZoom(0.5);
    cam.panBy(500, 0);
    const centre = cam.toViewport({ x: 0, y: 0 });
    expect(centre.x).toBeCloseTo(512, 0);
  });

  it('allows horizontal pans only within the column when zoomed in', () => {
    const cam = camera();
    cam.setZoom(4);
    cam.panBy(-1e6, 0);
    expect(cam.toWorld({ x: 0, y: 0 }).x).toBeCloseTo(-612 / 2 - PAGE_GAP_PT, 1);
    cam.panBy(1e6, 0);
    expect(cam.toWorld({ x: 1024, y: 0 }).x).toBeCloseTo(612 / 2 + PAGE_GAP_PT, 1);
  });

  it('zooms around the anchor', () => {
    const cam = camera();
    cam.panBy(0, 300);
    const anchor = { x: 400, y: 300 };
    const before = cam.toWorld(anchor);
    cam.setZoom(2, anchor);
    const after = cam.toWorld(anchor);
    expect(after.x).toBeCloseTo(before.x, 0);
    expect(after.y).toBeCloseTo(before.y, 0);
  });

  it('rounds the world translation to whole device pixels', () => {
    const cam = camera(1000, 700, 3);
    cam.panBy(0.13, 17.77);
    cam.setZoom(1.2345);
    const t = cam.translatePx();
    expect(Math.abs(t.x * 3 - Math.round(t.x * 3))).toBeLessThan(1e-6);
    expect(Math.abs(t.y * 3 - Math.round(t.y * 3))).toBeLessThan(1e-6);
  });
});

describe('camera resize rules (ADR-0006 §6)', () => {
  it('fit width stays fit width', () => {
    const cam = camera();
    cam.panBy(0, 500);
    const top = cam.view().y;
    cam.setViewport({ width: 768, height: 1024, dpr: 2 });
    expect(cam.isFitWidth()).toBe(true);
    expect(cam.view().zoom).toBeCloseTo(768 / (612 + 2 * PAGE_GAP_PT), 9);
    expect(cam.view().y).toBeCloseTo(top, 1);
  });

  it('otherwise zoom and the top page point stay', () => {
    const cam = camera();
    cam.setZoom(2);
    cam.panBy(0, 800);
    const before = cam.view();
    cam.setViewport({ width: 900, height: 700, dpr: 2 });
    const after = cam.view();
    expect(after.zoom).toBe(before.zoom);
    expect(after.y).toBeCloseTo(before.y, 1);
    expect(cam.isFitWidth()).toBe(false);
  });
});

describe('camera momentum and rubber band', () => {
  it('decays momentum by 0.998^dt and stops', () => {
    const cam = camera();
    cam.panBy(0, 1000);
    cam.dragBy(0, 10);
    cam.release(0, 1, 0);
    expect(cam.animating()).toBe(true);
    const y0 = cam.view().y;
    cam.step(16);
    const y1 = cam.view().y;
    expect(y1).toBeGreaterThan(y0);
    let t = 16;
    while (cam.step((t += 16)) && t < 60_000) {
      // run to rest
    }
    expect(cam.animating()).toBe(false);
    // Total travel ≈ v / ln(1/0.998) ≈ 499.5 px.
    const travelledPx = (cam.view().y - y0) * cam.view().zoom;
    expect(travelledPx).toBeGreaterThan(400);
    expect(travelledPx).toBeLessThan(520);
  });

  it('rubber-bands past the top with the 0.55 coefficient and springs back', () => {
    const cam = camera();
    cam.dragBy(0, -200);
    const v = cam.view();
    const vhPt = 768 / v.zoom;
    expect(v.y).toBeLessThan(0);
    expect(Math.abs(v.y - rubberBand(-200 / v.zoom, vhPt))).toBeLessThanOrEqual(0.5 / (v.zoom * 2));
    expect(Math.abs(v.y)).toBeLessThan(200 / v.zoom);
    cam.release(0, 0, 1000);
    expect(cam.animating()).toBe(true);
    cam.step(1150);
    expect(cam.view().y).toBeLessThan(0);
    cam.step(1300);
    expect(cam.animating()).toBe(false);
    expect(cam.view().y).toBe(0);
  });

  it('has no momentum, rubber band or smooth scroll under reduced motion', () => {
    const cam = camera(1024, 768, 2, true);
    cam.dragBy(0, -200);
    expect(cam.view().y).toBe(0);
    cam.panBy(0, 400);
    cam.dragBy(0, 10);
    cam.release(0, 2, 0);
    expect(cam.animating()).toBe(false);
    cam.scrollTo({ y: 2000 }, 300, 0);
    expect(cam.animating()).toBe(false);
    expect(cam.view().y).toBeCloseTo(2000, 0);
  });

  it('scrolls smoothly when motion is allowed', () => {
    const cam = camera();
    cam.scrollTo({ y: 2000 }, 300, 0);
    expect(cam.animating()).toBe(true);
    cam.step(150);
    expect(cam.view().y).toBeGreaterThan(0);
    expect(cam.view().y).toBeLessThan(2000);
    cam.step(300);
    expect(cam.view().y).toBeCloseTo(2000, 0);
  });

  it('restores an exact view', () => {
    const cam = camera();
    cam.restore({ y: 1234.5, zoom: 1.75, fitWidth: false });
    expect(cam.view().zoom).toBe(1.75);
    expect(Math.abs(cam.view().y - 1234.5)).toBeLessThanOrEqual(0.5 / (1.75 * 2));
    // Restoring a displayed (snapped) view is exact.
    const shown = cam.view();
    cam.panBy(0, 333);
    cam.restore({ y: shown.y, zoom: shown.zoom, fitWidth: false });
    expect(cam.view()).toEqual(shown);
  });
});

describe('camera screen ↔ page round trip (PAGE-1)', () => {
  it('maps viewport → world → viewport within 0.01 pt', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.05, max: 10, noNaN: true }),
        fc.double({ min: 0, max: 5000, noNaN: true }),
        fc.double({ min: -2000, max: 2000, noNaN: true }),
        fc.double({ min: -500, max: 3000, noNaN: true }),
        fc.double({ min: -500, max: 3000, noNaN: true }),
        fc.constantFrom(1, 2, 3),
        (zoom, panY, panX, sx, sy, dpr) => {
          const cam = createCameraModel();
          cam.setExtent(LETTER);
          cam.setViewport({ width: 1180, height: 820, dpr });
          cam.setZoom(zoom);
          cam.panBy(panX, panY);
          const world = cam.toWorld({ x: sx, y: sy });
          const back = cam.toViewport(world);
          const z = cam.view().zoom;
          return Math.abs(back.x - sx) / z < 0.01 && Math.abs(back.y - sy) / z < 0.01;
        },
      ),
    );
  });
});

describe('roomBelow (NEN-PULL-ADD)', () => {
  function camera() {
    const c = createCameraModel();
    c.setViewport({ width: 660, height: 800, dpr: 1 });
    c.setExtent({ maxPageWidth: 612, contentBottom: 3000 });
    return c;
  }

  it('is null while the bottom of the last page is out of view', () => {
    const c = camera();
    expect(c.roomBelow()).toBeNull();
    c.panBy(0, 2199);
    expect(c.roomBelow()).toBeNull();
  });

  it('is what is left to scroll once the bottom is in view, down to zero', () => {
    const c = camera();
    c.panBy(0, 2200);
    // The limit leaves 35 % of the viewport below the end: 3000 − 0.65 × 800 = 2480.
    expect(c.roomBelow()).toBeCloseTo(280);
    c.panBy(0, 5000);
    expect(c.roomBelow()).toBe(0);
  });

  it('is null without pages or a viewport', () => {
    expect(createCameraModel().roomBelow()).toBeNull();
  });
});

// PEN-STOP: a Pencil contact holds the view exactly where it is.
describe('camera hold', () => {
  function run(cam: ReturnType<typeof camera>, from = 0): void {
    let t = from;
    while (cam.step((t += 16)) && t < from + 60_000) {
      // run to rest
    }
  }

  it('says whether a contact holds it', () => {
    const cam = camera();
    expect(cam.held()).toBe(false);
    cam.hold();
    expect(cam.held()).toBe(true);
    cam.unhold(0);
    expect(cam.held()).toBe(false);
  });

  it('stops a glide where it is', () => {
    const cam = camera();
    cam.panBy(0, 1000);
    cam.dragBy(0, 10);
    cam.release(0, 2, 0);
    cam.step(16);
    const at = cam.view();
    cam.hold();
    expect(cam.animating()).toBe(false);
    expect(cam.step(32)).toBe(false);
    cam.unhold(48);
    expect(cam.animating()).toBe(false);
    expect(cam.view()).toEqual(at);
  });

  it('stops an animated jump where it is', () => {
    const cam = camera();
    cam.scrollTo({ y: 2000 }, 300, 0);
    cam.step(50);
    const at = cam.view();
    cam.hold();
    run(cam, 50);
    cam.unhold(1000);
    expect(cam.view()).toEqual(at);
  });

  it.each(['mid spring back', 'mid drag'] as const)(
    'keeps an over-scrolled view (%s) until unhold, then springs back',
    (when) => {
      const cam = camera();
      cam.dragBy(0, -200);
      if (when === 'mid spring back') {
        cam.release(0, 0, 0);
        cam.step(30);
      }
      const at = cam.view();
      expect(at.y).toBeLessThan(0);
      cam.hold();
      expect(cam.view()).toEqual(at);
      // A relayout, a late release of the fingers and time itself leave it there.
      cam.setExtent(LETTER);
      cam.restore({ x: at.x, y: at.y, zoom: at.zoom, fitWidth: true });
      cam.release(0, 0, 40);
      run(cam, 40);
      expect(cam.view().y).toBeCloseTo(at.y, 6);
      cam.unhold(100);
      expect(cam.animating()).toBe(true);
      expect(cam.view().y).toBeCloseTo(at.y, 6);
      run(cam, 100);
      expect(cam.view().y).toBe(0);
    },
  );

  it('under reduced motion an unhold past the limits snaps back', () => {
    const cam = camera();
    cam.hold();
    cam.restore({ y: -50, zoom: 1, fitWidth: true });
    cam.setReducedMotion(true);
    cam.unhold(0);
    expect(cam.animating()).toBe(false);
    expect(cam.view().y).toBe(0);
  });

  it('unhold without a hold does nothing', () => {
    const cam = camera();
    cam.dragBy(0, -200);
    const revision = cam.revision();
    cam.unhold(0);
    expect(cam.revision()).toBe(revision);
    expect(cam.animating()).toBe(false);
  });
});

describe('a relayout under a held page (PEN-STOP)', () => {
  const wider = { ...LETTER, maxPageWidth: 842 };

  it('keeps the zoom when the column widens, which ends fit width', () => {
    const cam = camera();
    const { zoom } = cam.view();
    cam.hold();
    cam.setExtent({ ...LETTER });
    expect(cam.isFitWidth()).toBe(true);
    cam.setExtent(wider);
    expect(cam.view().zoom).toBe(zoom);
    expect(cam.isFitWidth()).toBe(false);
  });

  it('refits without a contact, as before', () => {
    const cam = camera();
    cam.setExtent(wider);
    expect(cam.view().zoom).toBe(cam.fitWidthZoom());
    expect(cam.isFitWidth()).toBe(true);
  });

  it('shifts the view past the limits, and springs back on release', () => {
    const cam = camera();
    cam.hold();
    cam.shift(0, -500);
    expect(cam.view().y).toBeCloseTo(-500, 0);
    cam.unhold(0);
    cam.step(10_000);
    expect(cam.view().y).toBe(0);
  });
});
