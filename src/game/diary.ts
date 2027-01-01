/** One mission as this phone has really shown it. Kept in the record (guard.ts), shown on last.html, and never sent anywhere. */
export interface Played {
  /** when it began, which one, and how it ended: 'playing' until then, so a page that was closed in the middle says so */
  at: number; mission: number; end: string
  seconds: number
  /** pictures a second: on the whole, and in the slowest tenth of them */
  rate: number; slow: number
  /** the picture at the end, and its largest width before: a phone that is too slow makes it smaller */
  width: number; height: number; widest: number
  quality: string
  /** how many steps simpler the shadows had to become, 0 to 2 */
  eased: number
}

/** pictures are counted by the milliseconds they took, in classes of two */
const CLASSES = 64, WIDE = 0.002

/** Counts the pictures of a mission. It costs three additions for each: nothing is made new while somebody plays. */
export class Diary {
  private list: Played[]
  private classes = new Uint32Array(CLASSES)
  private pictures = 0
  private now: Played | null = null

  constructor(list: Played[]) { this.list = list }

  begin(mission: number): void {
    this.end('left')
    this.classes.fill(0); this.pictures = 0
    this.now = { at: Date.now(), mission, end: 'playing', seconds: 0, rate: 0, slow: 0, width: 0, height: 0, widest: 0, quality: '', eased: 0 }
    this.list.push(this.now)
    if (this.list.length > 12) this.list.shift()
  }

  picture(dt: number): void {
    if (!this.now) return
    this.classes[Math.min(CLASSES - 1, Math.floor(dt / WIDE))]++
    this.pictures++; this.now.seconds += dt
  }

  /** Once a second: what it has been so far. */
  note(picture: { width: number; height: number; quality: string }, eased: number): void {
    const { now: n } = this
    if (!n || !this.pictures) return
    n.width = picture.width; n.height = picture.height; n.widest = Math.max(n.widest, picture.width); n.quality = picture.quality; n.eased = eased
    n.rate = this.pictures / n.seconds
    let left = Math.ceil(this.pictures / 10), time = 0
    const tenth = left
    for (let i = CLASSES - 1; i >= 0 && left > 0; i--) { const k = Math.min(left, this.classes[i]); time += k * (i + 0.5) * WIDE; left -= k }
    n.slow = tenth / time
  }

  end(how: string): void { if (this.now) this.now.end = how; this.now = null }
}
