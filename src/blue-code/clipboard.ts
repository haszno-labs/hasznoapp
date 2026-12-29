import { execFile } from 'node:child_process'
import { BYTES_MAX, fitPicture } from '../workspace/main/blue/pictures'

// Only on an explicit keypress. Neither the app socket nor a model can request clipboard access.
function bytes(cmd: string, args: string[], input?: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile(cmd, args, { encoding: 'buffer', timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => err ? reject(err) : resolve(out))
    child.stdin?.on('error', reject).end(input)
  })
}
export async function copyLink(link: string): Promise<void> {
  const input = Buffer.from(link)
  if (process.platform === 'darwin') await bytes('pbcopy', [], input)
  else if (process.env.WAYLAND_DISPLAY) await bytes('wl-copy', [], input)
  else await bytes('xclip', ['-selection', 'clipboard'], input)
}
export async function clipboardImage(): Promise<Buffer> {
  const png = process.platform === 'darwin' ? await bytes('pngpaste', ['-'])
    : process.env.WAYLAND_DISPLAY ? await bytes('wl-paste', ['--type', 'image/png'])
    : await bytes('xclip', ['-selection', 'clipboard', '-t', 'image/png', '-o'])
  if (png.length < 24 || png.readUInt32BE(0) !== 0x89504e47 || png.readUInt32BE(16) * png.readUInt32BE(20) > 32000000) throw new Error()
  const jpeg = await bytes('convert', ['png:-', '-thumbnail', '1280x1280>', '-strip', '-quality', '75', 'jpeg:-'], png)
  if (jpeg.length > BYTES_MAX || !fitPicture(jpeg)) throw new Error()
  return jpeg
}
