export interface Point2D {
  x: number;
  y: number;
}

/**
 * Solves an 8x8 linear system Ax = b via Gaussian elimination with partial pivoting.
 * Returns null if the system is singular or numerically degenerate.
 */
function solveLinear8(matrix: number[][], rhs: number[]): number[] | null {
  const n = 8;
  const a = matrix.map((row, i) => [...row, rhs[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(a[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(a[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-10 || !Number.isFinite(maxAbs)) return null;
    if (pivotRow !== col) {
      const tmp = a[col];
      a[col] = a[pivotRow];
      a[pivotRow] = tmp;
    }

    const pivot = a[col][col];
    for (let c = col; c <= n; c++) {
      a[col][c] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r][col];
      for (let c = col; c <= n; c++) {
        a[r][c] -= factor * a[col][c];
      }
    }
  }

  return a.map((row) => row[n]);
}

/**
 * Computes a CSS `matrix3d(...)` string (column-major, transform-origin: 0 0)
 * that maps a rectangle of size (width x height) onto the 4 screen-space corners:
 *   [topLeft, topRight, bottomRight, bottomLeft]
 *
 * Returns null if any corner is non-finite or the quad is degenerate.
 */
export function computeQuadMatrix3d(
  width: number,
  height: number,
  corners: [Point2D, Point2D, Point2D, Point2D],
): string | null {
  if (!(width > 0 && height > 0)) return null;
  for (const pt of corners) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
  }

  const src: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];

  // Quick signed area sanity check to avoid collapsed quads
  const area2 =
    (corners[1].x - corners[0].x) * (corners[2].y - corners[0].y) -
    (corners[1].y - corners[0].y) * (corners[2].x - corners[0].x);
  if (Math.abs(area2) < 4) return null;

  const matrix: number[][] = [];
  const rhs: number[] = [];

  for (let i = 0; i < 4; i++) {
    const s = src[i];
    const d = corners[i];
    matrix.push([s.x, s.y, 1, 0, 0, 0, -d.x * s.x, -d.x * s.y]);
    rhs.push(d.x);
    matrix.push([0, 0, 0, s.x, s.y, 1, -d.y * s.x, -d.y * s.y]);
    rhs.push(d.y);
  }

  const h = solveLinear8(matrix, rhs);
  if (!h) return null;

  const [h11, h12, h13, h21, h22, h23, h31, h32] = h;
  // Column-major 4x4 matrix embedding the 3x3 homography on the Z=0 plane
  const m = [
    h11, h21, 0, h31,
    h12, h22, 0, h32,
    0, 0, 1, 0,
    h13, h23, 0, 1,
  ];
  if (!m.every(Number.isFinite)) return null;

  return `matrix3d(${m.map((n) => (Math.abs(n) < 1e-12 ? '0' : n.toFixed(8))).join(',')})`;
}
