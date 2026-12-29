/** Text that is typed into a terminal: no control or escape characters, line breaks stay. */
export const cleanText = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, max) : ''

/** Between the fields of a tmux list. tmux 3.4 writes it as \037 where older ones send the character itself. */
export const TMUX_SEP = '\x1f'
/** A BLUE Code window only shows another panel, even if a shell or an agent runs under it: its row stays empty. Not with -f, which older tmux lacks. */
export const notView = (format: string): string => `#{?#{==:#{@haszno_blue_view},1},,${format}}`
// eslint-disable-next-line no-control-regex
export const tmuxFields = (line: string): string[] => line.split(/\x1f|\\037/)

/** Claude Code attaches the file or folder a prompt names behind an @: @/path, and just as well @.env or @Makefile. No text from here
 *  may do that, and whether such a file is there cannot be known, so no @ keeps its word. An e-mail address stays as it is. */
export const noFiles = (t: string): string => t.replace(/(?<![\p{L}\p{N}_.+-])@(?=\S)/gu, '@ ')

/** Without characters that hide or turn words around, and without control characters but the line break and tab. */
export const visible = (t: string): string => t.replace(/[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e007f}]/gu, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, ' ')

/** One line: words of anyone but the owner must not start a line of their own that looks like the owner's. */
export const oneLine = (t: string): string => t.replace(/\s*[\n\u2028\u2029]\s*/g, ' ')
