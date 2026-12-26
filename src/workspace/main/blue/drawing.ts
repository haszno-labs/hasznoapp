// What BLUE draws itself: a picture or an animation in HTML, SVG and CSS. It is drawn by the app in a hidden window without
// scripts and without a network, so nothing in it can run or carry anything out. The window is in stage.ts.
import type { Recording } from './video'

export interface Drawing {
  /** The inside of the body: HTML, SVG and CSS. A picture stands in it as picture:<name>. */
  html: string
  width: number
  height: number
  /** Name → data: address. */
  pictures: Readonly<Record<string, string>>
}

/** Draws one at a time. Both reject when the drawing takes too long. */
export interface Stage {
  /** A JPEG of the drawing at rest (an animation stands at its end). */
  still(d: Drawing): Promise<Buffer>
  /** Every frame at its own time, however long it takes to draw: ready for Film. */
  play(d: Drawing, ms: number): Promise<Pick<Recording, 'frames' | 'ms'>>
}
