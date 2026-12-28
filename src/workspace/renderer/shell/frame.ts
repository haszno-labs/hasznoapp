/** How far past the page's own edges the strip has to be let go to pull the workspace out. */
export const PULL_OUT = 24

/** x, y: the pointer in client coordinates (Wayland tells no screen positions); width, height: the page's own. */
export function pulledOut(x: number, y: number, width: number, height: number): boolean {
  return x < -PULL_OUT || y < -PULL_OUT || x > width + PULL_OUT || y > height + PULL_OUT
}
