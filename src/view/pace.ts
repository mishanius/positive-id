/**
 * Chooses the size of the picture by the time the graphics chip really needs for it. The rhythm of the pictures says nothing: a menu or a
 * phone may want fewer of them on purpose. Smaller at once when it is too much, larger only when the next size is sure to fit.
 */
/** shares of the largest picture that makes sense on this screen */
const SIZES = [0.4, 0.47, 0.55, 0.64, 0.74, 0.86, 1]
/** at the start: a phone needs its memory and its chip for other things then */
const START = 2

export class Pace {
  private at = START
  /** smoothed milliseconds, null while a new size settles in */
  cost: number | null = null
  private seen = 0
  private asked: WebGLSync | null = null
  private most = 1
  /** a coarser picture than this many dots for a point of the page helps nobody: then rather fewer pictures and simpler shadows */
  private least = 0.62
  /** milliseconds of the chip for one picture: the rest of the time belongs to the page, to the system, and on a phone to staying cool */
  private room = 13.5
  private before = 0
  /** shortest time between two pictures lately: how often somebody wants one */
  private gap = 17
  /** the smallest picture is still too much work */
  tired = false

  /** `most`, `least`: dots of the picture for one point of the page */
  limit(most: number, least: number): void { if (Math.abs(most - this.most) > 1e-6) { this.most = most; this.cost = null; this.seen = 0 } this.least = Math.min(least, most) }
  get size(): number { return Math.max(SIZES[this.at]! * this.most, this.least) }

  /** call it after a picture has been handed over */
  measure(gl: WebGL2RenderingContext): void {
    const now = performance.now()
    this.gap += (Math.min(now - this.before, 50) - this.gap) * (now - this.before < this.gap ? 0.3 : 0.01); this.before = now
    this.room = this.gap > 26 ? 18 : 13.5
    if (this.asked) return
    const sync = (this.asked = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0))
    if (!sync) return
    gl.flush()
    const from = performance.now(), look = () => {
      const s = gl.clientWaitSync(sync, 0, 0), ms = performance.now() - from
      if (s === gl.TIMEOUT_EXPIRED && ms < 400) { setTimeout(look, 1); return }
      gl.deleteSync(sync); this.asked = null
      if (s === gl.WAIT_FAILED || ms >= 400) return
      this.seen++
      this.cost = this.cost === null ? ms : this.cost + (ms - this.cost) * 0.12
    }
    setTimeout(look, 1)
  }

  /** true when the size has changed */
  step(): boolean {
    if (this.cost === null || this.seen < 14) return false
    const change = (by: number) => { this.at += by; this.cost = null; this.seen = 0; return true }
    if (this.cost > this.room * 1.12) {
      if (this.at > 0 && SIZES[this.at]! * this.most > this.least) return change(this.cost > this.room * 1.9 && this.at > 1 ? -2 : -1)
      if (this.cost > this.room * 1.6) { this.tired = true; this.cost = null; this.seen = 0 }
      return false
    }
    if (this.seen < 60) return false
    // straight to the largest that is sure to fit: every change makes all pictures of the chip anew
    let by = 0
    while (this.at + by + 1 < SIZES.length && this.cost * (SIZES[this.at + by + 1]! / SIZES[this.at]!) ** 2 < this.room * 0.8) by++
    return by > 0 && change(by)
  }
}
