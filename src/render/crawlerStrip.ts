// The geometry of a strip bent along a crawler's spine, apart from the GPU
// mesh that draws it (`crawlerMesh.ts`), so it can be tested in Node.
// Technique: `docs/tech/spine-bent-mesh.md`, `A Wide Strip, a Shadow and
// Tight Bends`.

import { vectorLength } from '../sim/vectorLength';

// Normals from the spine points `reach` samples to either side. The spine
// between two joints is straight and turns only at the joints, so the
// sampler's own normal turns at once there; on a wide strip (the shadow's)
// neighbouring columns then cross and draw thin streaks. With `reach` about
// half the samples between joints, the turn is spread evenly over them.
export function smoothNormals(centre: number[], n: number, reach: number, out: number[]) {
  out.length = (n + 1) * 2;
  for (let k = 0; k <= n; k += 1) {
    const a = Math.max(k - reach, 0);
    const b = Math.min(k + reach, n);
    // From the tail side toward the nose, as the sampler's tangent runs.
    const tx = centre[a * 2] - centre[b * 2];
    const ty = centre[a * 2 + 1] - centre[b * 2 + 1];
    const length = vectorLength(tx, ty) || 1;
    out[k * 2] = -ty / length;
    out[k * 2 + 1] = tx / length;
  }
  return out;
}

// Fraction of the crossing distance a column may reach, so neighbouring
// columns keep a little apart (the shadow's default). The translucent
// parasite's body passes `BODY_FOLD_MARGIN`: its columns reach almost to
// the crossing, so its inner edge closes nearly where the true outline's
// does, without a visible notch.
export const FOLD_MARGIN = 0.8;
export const BODY_FOLD_MARGIN = 0.97;

// How fast a column's reach may change along the spine (per unit of arc).
// The crossing distance above holds for two columns of equal reach; where
// the reach steps from one column to the next, the step itself can tip the
// chord backward, so the reach is eased in and out.
const REACH_SLOPE = 0.5;

// Per sample, for the + and - normal sides: how far a column may reach
// before it meets its neighbour's. Two columns at spine points c0, c1 with
// normals n0, n1 meet at distance d on side s when the chord between their
// ends, (c1 - c0) + s d (n1 - n0), stops running forward along c1 - c0:
// d = |c1 - c0|^2 / (-s (n1 - n0) . (c1 - c0)). Taken from the normals
// actually drawn, so no column crosses its neighbour, however the spine
// bends. Infinity where a side is not on the inside.
export function foldReach(centre: number[], normals: number[], n: number, out: number[], margin = FOLD_MARGIN) {
  out.length = (n + 1) * 2;
  out.fill(Infinity);
  for (let k = 0; k < n; k += 1) {
    const cx = centre[(k + 1) * 2] - centre[k * 2];
    const cy = centre[(k + 1) * 2 + 1] - centre[k * 2 + 1];
    const along = (normals[(k + 1) * 2] - normals[k * 2]) * cx + (normals[(k + 1) * 2 + 1] - normals[k * 2 + 1]) * cy;
    if (Math.abs(along) < 1e-12) continue;
    const limit = (margin * (cx * cx + cy * cy)) / Math.abs(along);
    // along < 0: the + side closes; along > 0: the - side closes.
    const side = along < 0 ? 0 : 1;
    out[k * 2 + side] = Math.min(out[k * 2 + side], limit);
    out[(k + 1) * 2 + side] = Math.min(out[(k + 1) * 2 + side], limit);
  }
  for (let side = 0; side < 2; side += 1) {
    for (let k = 1; k <= n; k += 1) {
      const step = REACH_SLOPE * vectorLength(centre[k * 2] - centre[(k - 1) * 2], centre[k * 2 + 1] - centre[(k - 1) * 2 + 1]);
      out[k * 2 + side] = Math.min(out[k * 2 + side], out[(k - 1) * 2 + side] + step);
    }
    for (let k = n - 1; k >= 0; k -= 1) {
      const step = REACH_SLOPE * vectorLength(centre[k * 2] - centre[(k + 1) * 2], centre[k * 2 + 1] - centre[(k + 1) * 2 + 1]);
      out[k * 2 + side] = Math.min(out[k * 2 + side], out[(k + 1) * 2 + side] + step);
    }
  }
  return out;
}
