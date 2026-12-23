// The .dmg for this Mac; haszno.com serves the newest stable one, so a beta opens its own release page.
// translated: an Intel build running under Rosetta belongs on Apple silicon.
export function macDownloadUrl(arch: string, translated: boolean, version: string): string {
  if (version.includes('-')) return `https://github.com/haszno-labs/hasznoapp/releases/tag/v${encodeURIComponent(version)}`
  return `https://haszno.com/api/desktop/download/${arch === 'arm64' || translated ? 'mac-arm' : 'mac-intel'}`
}
