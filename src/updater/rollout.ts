// Adapted from stablyai/orca (MIT, Copyright (c) 2026 Lovecast Inc.): staged rollout + prerelease channel.
// Pure helpers only (no 'electron' import) so they are unit-testable.

export type UpdateChannel = 'stable' | 'beta'

export interface ChannelFlags {
  /** electron-updater: also consider GitHub prereleases (tags like v0.3.0-beta.1). */
  allowPrerelease: boolean
  /** Never downgrade, so leaving beta does not roll a user back; they wait for the next stable. */
  allowDowngrade: false
}

export function channelFlags(channel: UpdateChannel | undefined): ChannelFlags {
  return { allowPrerelease: channel === 'beta', allowDowngrade: false }
}

/**
 * Sets (or, for 100, removes) the top-level `stagingPercentage` key of an electron-builder
 * update feed (latest*.yml / beta*.yml). electron-updater honours it with a stable per-install id.
 * All other lines are preserved byte for byte.
 */
export function setStagingPercentage(ymlText: string, pct: number): string {
  if (!Number.isFinite(pct) || !Number.isInteger(pct) || pct < 1 || pct > 100) {
    throw new RangeError(`rollout must be an integer 1..100, got ${pct}`)
  }
  const eol = ymlText.includes('\r\n') ? '\r\n' : '\n'
  const kept = ymlText.split(/\r?\n/).filter((l) => !/^stagingPercentage\s*:/.test(l))
  while (kept.length && kept[kept.length - 1] === '') kept.pop()
  if (pct < 100) kept.push(`stagingPercentage: ${pct}`)
  return kept.join(eol) + eol
}
