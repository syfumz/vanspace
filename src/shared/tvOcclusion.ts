export interface Point2D {
  x: number;
  y: number;
}

/**
 * Computes the 2D convex hull of a set of points (Andrew's monotone chain).
 * Used to project 3D occluder bounding boxes cleanly into TV-local UV mask polygons.
 */
export function convexHull2D(points: Point2D[]): Point2D[] {
  if (points.length <= 2) return points.slice();
  const sorted = points
    .slice()
    .sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));

  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Builds the 3x3 homography mapping viewport screen points (x, y) back into normalized
 * TV plane coordinates [0..width, 0..height], i.e. the inverse of quad mapping.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const a = Math.abs(M[r][col]);
      if (a > pivotAbs) {
        pivotAbs = a;
        pivotRow = r;
      }
    }
    if (pivotAbs < 1e-10) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pv = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= pv;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

export function computeScreenToTvHomography(
  screenQuad: [Point2D, Point2D, Point2D, Point2D],
  tvWidth: number,
  tvHeight: number,
): number[] | null {
  const dst: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: tvWidth, y: 0 },
    { x: tvWidth, y: tvHeight },
    { x: 0, y: tvHeight },
  ];

  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = screenQuad[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinearSystem(A, b);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyHomography(h: number[], p: Point2D): Point2D | null {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  if (Math.abs(w) < 1e-6) return null;
  return {
    x: (h[0] * p.x + h[1] * p.y + h[2]) / w,
    y: (h[3] * p.x + h[4] * p.y + h[5]) / w,
  };
}

/**
 * Checks whether a 2D polygon overlaps a [0..width, 0..height] rectangle (bounding-box fast reject).
 */
export function polygonMayOverlapRect(poly: Point2D[], width: number, height: number): boolean {
  if (poly.length < 3) return false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return maxX >= 0 && minX <= width && maxY >= 0 && minY <= height;
}

export interface ProjectedCornerSample {
  uv: Point2D;
  /** View-space Z coordinate (negative in front of a standard right-handed camera). */
  camZ: number;
}

/**
 * Filters projected 3D occluder corners so vertices sitting behind or extremely close to the
 * camera near plane never blow up perspective division and blank out the entire TV overlay.
 */
export function filterSafeTvOccluderPoints(
  samples: ProjectedCornerSample[],
  tvWidth: number,
  tvHeight: number,
  minFrontDepth: number = 0.25,
  extentMarginFactor: number = 2.0,
): Point2D[] {
  const minX = -tvWidth * extentMarginFactor;
  const maxX = tvWidth * (1 + extentMarginFactor);
  const minY = -tvHeight * extentMarginFactor;
  const maxY = tvHeight * (1 + extentMarginFactor);
  const safe: Point2D[] = [];
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (!Number.isFinite(s.camZ) || s.camZ > -minFrontDepth) continue;
    const { x, y } = s.uv;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX || x > maxX || y < minY || y > maxY) continue;
    safe.push(s.uv);
  }
  return safe;
}

/**
 * Returns true if the camera eye lies inside or nearly touching an axis-aligned box.
 * Used to skip near-camera geometry (e.g. a seat headrest right behind the viewer's eyes).
 */
export function isCameraInsideOrGrazingBox(
  cam: { x: number; y: number; z: number },
  min: { x: number; y: number; z: number },
  max: { x: number; y: number; z: number },
  clearance: number = 0.14,
): boolean {
  const cx = Math.max(min.x, Math.min(cam.x, max.x));
  const cy = Math.max(min.y, Math.min(cam.y, max.y));
  const cz = Math.max(min.z, Math.min(cam.z, max.z));
  const dx = cam.x - cx;
  const dy = cam.y - cy;
  const dz = cam.z - cz;
  return dx * dx + dy * dy + dz * dz < clearance * clearance;
}

