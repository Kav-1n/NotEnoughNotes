/**
 * The selection's pointer interceptor (B3s item 1). Asked first for pen/mouse downs and 1-finger touches; returns a
 * `PointerClaim` or `null` (the active tool takes the contact). Claims never call `strokeEnd` and a cancel of any
 * kind reverts with no history entry and no announcement.
 */
import type { PointerClaim, PointerInterceptor, ToolPointer } from '../types';
import { startLassoClaim } from './lasso';
import { hitNode, startShapeClaim } from './shapeEdit';
import { clientBox, hitHandle, startTransformClaim } from './transform';
import { selectionStrings } from './strings';
import type { SelectionController } from './state';
import type { SelectionEnv } from './index';

export interface ClaimDeps {
  readonly env: SelectionEnv;
  readonly ctrl: SelectionController;
  /** A tap (path under the slop) while the lasso is active: select the hit, run tap handlers, or clear. */
  readonly onTap: (p: ToolPointer) => void;
}

export function createInterceptor(deps: ClaimDeps): PointerInterceptor {
  return (p: ToolPointer): PointerClaim | null => {
    if (deps.ctrl.phase() === 'moveHere') {
      return startMoveHereClaim(deps, p);
    }
    const node = hitNode(deps.env, deps.ctrl, p.client);
    if (node !== null) {
      const str = selectionStrings(deps.env.strings);
      return startShapeClaim(
        deps.env,
        deps.ctrl,
        node,
        str.editShapeLabel,
        (m) => {
          deps.ctrl.announce(m);
        },
        str.shapeEditFailed,
      );
    }
    const box = clientBox(deps.env, deps.ctrl);
    if (box !== null) {
      const handle = hitHandle(box, p.client, !deps.env.status.readOnly());
      if (handle !== null) {
        return startTransformClaim(
          deps.env,
          deps.ctrl,
          handle,
          p,
          selectionStrings(deps.env.strings).sizeLabel,
        );
      }
    }
    if (deps.ctrl.lassoActive()) {
      return startLassoClaim(deps.env, deps.ctrl, p, deps.onTap);
    }
    return null;
  };
}

/** The one-shot "Move here" claim (item 13): the next tap places the selection's centre; a drag or cancel only disarms. */
function startMoveHereClaim(deps: ClaimDeps, down: ToolPointer): PointerClaim {
  const { env, ctrl } = deps;
  let moved = false;
  return {
    onPointerMove(p) {
      if (Math.hypot(p.client.x - down.client.x, p.client.y - down.client.y) > 10) {
        moved = true;
      }
    },
    onPointerUp(p) {
      if (ctrl.phase() !== 'moveHere') {
        return;
      }
      ctrl.setPhase('idle');
      if (!moved) {
        void env.actions.invoke('selection.moveTo', {
          screen: 'editor',
          source: 'gesture',
          point: p.client,
        });
      }
    },
    onPointerCancel() {
      // A cancelled tap leaves the claim armed; Escape (selection.cancel) disarms it.
    },
  };
}
