/**
 * Chooses the size of the picture by the rhythm in which pictures really come. What a picture costs the chip cannot be measured on a phone: Safari answers the question late, and a
 * chip with little to do slows its clock down, so that a light picture seems to take as long as a heavy one. Asked in that way a fast phone once drew a third of its dots.
 * So: the largest size as soon as the city is there; smaller only when pictures are late again and again; back to what it was when that did not help, because then it is not the
 * dots that take the time; and after some calm seconds a careful try with more. Not every browser lets the page feel that its chip is behind, so no picture is drawn while
 * several are still on their way.
 */
/** shares of the largest picture that makes sense on this screen */
const SIZES = [0.5, 0.64, 0.74, 0.86, 1]
/** so many pictures are judged together, and so many after a change are not: everything is made anew for them */
const LOOK = 24, SETTLE = 10
/** so many pictures may be on their way to the screen; more would only make the picture late for what the fingers do */
const WAITING = 3
/** calm milliseconds before the next size up is tried, doubled whenever that was too much; and how long late pictures are no reason after smaller ones have not helped */
const CALM = 6000, DEAF = 20000, LONG = 240000

export class Pace {
  /** pictures a second that are wanted now: who is late is late against that */
  rate = 30
  /** the smallest picture still comes too late */
  tired = false
  private at = 0
  private most = 1
  private least = 1.3
  private before = 0
  private seen = 0
  private late = 0
  private time = 0
  private skip = SETTLE
  /** milliseconds between two pictures before the last step down, and the size then */
  private was: { mean: number; at: number } | null = null
  private calm = 0
  private patience = CALM
  /** the last step was a try upwards */
  private tried = false
  private deaf = 0
  private silence = DEAF
  /** a mark after each picture that is still on its way, and when it was set */
  private readonly marks: { mark: WebGLSync; at: number }[] = []

  /** `most`, `least`: dots of the picture for one point of the page. Under `least` nobody wants to look at it: then rather simpler shadows */
  limit(most: number, least: number): void { this.most = most; this.least = Math.min(least, most) }
  get size(): number { return Math.max(SIZES[this.at]! * this.most, this.least) }

  /** The city is there: from now on all the dots that the screen can show. While it loads, the phone needs its memory for other things. */
  wake(): void { this.to(SIZES.length - 1) }

  /** something big has just begun (a mission, another hour): its first pictures say nothing about the size */
  rest(): void { this.skip = Math.max(this.skip, LOOK); this.seen = this.late = this.time = 0 }

  private to(at: number): boolean { this.at = at; this.seen = this.late = this.time = this.calm = 0; this.skip = SETTLE; return true }

  /** too many pictures are on their way: leave this one out */
  full(gl: WebGL2RenderingContext, now = performance.now()): boolean {
    const { marks } = this
    // a chip that does not answer for half a second is broken or asleep: then better draw
    while (marks.length && (now - marks[0]!.at > 500 || gl.clientWaitSync(marks[0]!.mark, 0, 0) !== gl.TIMEOUT_EXPIRED)) gl.deleteSync(marks.shift()!.mark)
    return marks.length >= WAITING
  }
  /** call it after a picture has been handed over */
  handed(gl: WebGL2RenderingContext, now = performance.now()): void {
    const mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (mark) this.marks.push({ mark, at: now })
    gl.flush()
  }
  /** the chip has gone, and its marks with it */
  forget(): void { this.marks.length = 0 }

  /** call it with every picture, before it is drawn; true when the size has changed */
  step(now = performance.now()): boolean {
    const gap = now - this.before, wish = 1000 / this.rate
    this.before = now
    // the page was away, or something was being made
    if (gap > 1000 || this.skip-- > 0) return false
    this.skip = 0; this.seen++; this.time += gap
    if (gap > 1.35 * wish) this.late++
    if (this.seen < LOOK) return false
    const mean = this.time / LOOK, share = this.late / LOOK
    this.seen = this.late = this.time = 0
    // single long ones are the page's own work
    if (share < 0.2 || mean < 1.12 * wish) {
      this.was = null
      if (share > 0.1) { this.calm = 0; return false }
      this.calm += mean * LOOK
      if (this.calm > 3000) this.tried = false
      if (this.calm < this.patience || this.at === SIZES.length - 1) return false
      this.tried = true
      return this.to(this.at + 1)
    }
    this.calm = 0
    if (this.tried) { this.tried = false; this.patience = Math.min(this.patience * 2, LONG) }
    if (now < this.deaf) return false
    if (this.was && mean > this.was.mean * 0.96) {
      const { at } = this.was
      this.was = null; this.deaf = now + this.silence; this.silence = Math.min(this.silence * 2, LONG)
      return this.to(at)
    }
    if (this.at > 0 && SIZES[this.at]! * this.most > this.least * 1.02) {
      this.was = { mean, at: this.at }
      return this.to(Math.max(0, this.at - (mean > 1.9 * wish ? 2 : 1)))
    }
    this.tired = true
    return false
  }
}
