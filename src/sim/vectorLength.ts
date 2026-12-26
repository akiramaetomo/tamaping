// The length of a 2D vector. `Math.hypot` guards against overflow and
// underflow with a slower general path (V8: several times the cost of
// this); the crawlers' lengths are far from either, and the hot loops
// (layout, strip reach, crowd rules) call it hundreds of thousands of
// times a second at 500 bodies.
export function vectorLength(x: number, y: number) {
  return Math.sqrt(x * x + y * y);
}
