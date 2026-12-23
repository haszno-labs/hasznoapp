// The .dmg for this Mac. translated: an Intel build running under Rosetta belongs on Apple silicon.
export function macDownloadUrl(arch: string, translated: boolean): string {
  return `https://haszno.com/api/desktop/download/${arch === 'arm64' || translated ? 'mac-arm' : 'mac-intel'}`
}
