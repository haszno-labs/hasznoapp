// Pure macOS helpers (no electron import).

/** Text beside the menu bar icon: the unread count, nothing at 0. */
export function trayTitle(count: number): string {
  return count > 0 ? String(count) : ''
}
