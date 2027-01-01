import type { Quality } from '../contracts.ts'

export interface Settings {
  quality: Quality | 'auto'
  sound: boolean
  /** 1 is normal, 0.3 .. 3 */
  mouseSpeed: number
  invertZoom: boolean
  /** pictures a second on a phone: 60 is smoother, 30 keeps it cool */
  fps: 30 | 60
  /** a phone puts the bars of its browser away while playing */
  fullScreen: boolean
}

const KEY = 'positive-id'

interface Saved { settings: Settings; /** the first steps that have been taken once; a new name when they change, so that everybody sees the new ones */ steps: string[] }

const fresh = (): Saved => ({ settings: { quality: 'auto', sound: true, mouseSpeed: 1, invertZoom: false, fps: 30, fullScreen: true }, steps: [] })

/** Settings and the first steps, kept in the browser. Without storage (private window) they live as long as the page. */
export class Store {
  private data = fresh()

  constructor() {
    try {
      const old = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
      if (old) this.data = { ...this.data, ...old, settings: { ...this.data.settings, ...old.settings } }
    } catch { /* unreadable or forbidden: start fresh */ }
  }

  get settings(): Settings { return this.data.settings }

  /** what the player has done once and need not be told again */
  learned(what: string): boolean { return this.data.steps.includes(what) }
  learn(what: string): void { if (!this.learned(what)) { this.data.steps.push(what); this.save() } }

  save(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)) } catch { /* storage full or forbidden */ }
  }
}
