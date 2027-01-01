import type { GameEvent, HudState } from '../contracts.ts'
import { Radio, type Cue } from './radio.ts'
import { TABLE, VERSION, type SoundName } from './table.ts'

/** How loud the effects are against the voices, which are at 1. */
const LEVEL: Partial<Record<SoundName, number>> = { lock: 0.16, laser: 0.2, film: 0.24, press: 0.2, launch: 0.42, impact: 0.85 }
const ENGINE = 0.16
/** a line that is said only once in the whole game, and where the phone keeps that it was said */
const ONCE: SoundName = 'hides', KEY = 'pid.told'
/** everything together: enough for the small speaker of a phone */
const MASTER = 1.5

/**
 * Radio voices and effects. Everything comes out of one file.
 *   unlock()  call it inside a click or the end of a touch: browsers keep a page silent before that. Calling it again does no harm
 *   load()    asks for the sounds, once the menu stands
 *   enabled   the switch for everything (the HUD's sound() action sets it)
 *   update()  every picture, in every phase; it listens to the state and the events and decides itself what to say
 */
export class Sound {
  private on = true
  private context: AudioContext | null = null
  private file: Promise<ArrayBuffer | null> | null = null
  private buffer: AudioBuffer | null = null
  private out!: GainNode; private voice!: GainNode; private room!: GainNode
  private engine: GainNode | null = null
  private radio = new Radio()
  private waiting: (Cue & { late: number })[] = []
  private talking: { source: AudioBufferSourceNode; rank: number; until: number } | null = null
  /** the line said last, for every group of lines: no line comes twice in a row */
  private last = new Map<string, SoundName>()
  private quiet = 0
  private told = false

  constructor() {
    try { this.told = localStorage.getItem(KEY) !== null } catch { /* no storage: then once for every visit */ }
    // a soft click for every button of the menus; the capture phase sees them all, whatever they do with the event
    addEventListener('click', (e) => { this.unlock(); if ((e.target as Element | null)?.closest?.('.menu button, .menu label')) this.play('press') }, true)
    // after a call or in another tab the system stops the sound: the next touch brings it back
    addEventListener('touchend', () => this.unlock(), true)
    document.addEventListener('visibilitychange', () => { const c = this.context; if (c && document.hidden) void c.suspend().catch(() => {}); else if (c && this.on) void c.resume().catch(() => {}) })
  }

  /** Asks for the sounds. The menu does not need them: they come when it stands. */
  load(): void {
    // Safari before 18.4 cannot read Ogg
    const kind = new Audio().canPlayType('audio/ogg; codecs=opus') ? 'ogg' : 'mp3'
    this.file ??= fetch(`${import.meta.env.BASE_URL}sounds/sounds.${kind}?${VERSION}`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
    if (this.context) this.open(this.context)
  }

  private open(c: AudioContext): void {
    void this.file?.then((f) => f && c.decodeAudioData(f)).then((b) => { this.buffer = b ?? null }, () => { /* no sound is better than no game */ })
  }

  get enabled(): boolean { return this.on }
  set enabled(on: boolean) {
    this.on = on
    if (on && (this.context || navigator.userActivation?.hasBeenActive)) this.unlock()
    const c = this.context
    if (!c) return
    this.out.gain.setTargetAtTime(on ? MASTER : 0, c.currentTime, 0.03)
    // nobody listens: the phone need not mix it
    if (!on) setTimeout(() => { if (!this.on) void c.suspend().catch(() => {}) }, 300)
  }

  unlock(): void {
    if (!this.on) return
    if (!this.context) {
      // an iPhone with the silent switch on stays silent for pages; as "playback" it would not. Games are asked to respect the switch
      const c = this.context = new AudioContext({ latencyHint: 'interactive' })
      const limit = c.createDynamicsCompressor()
      limit.threshold.value = -8; limit.ratio.value = 12; limit.attack.value = 0.002; limit.release.value = 0.2
      this.out = c.createGain(); this.out.gain.value = MASTER
      this.voice = c.createGain(); this.room = c.createGain()
      this.voice.connect(this.out); this.room.connect(this.out); this.out.connect(limit).connect(c.destination)
      this.open(c)
    }
    if (this.context.state !== 'running' && !document.hidden) void this.context.resume().catch(() => {})
  }

  update(state: HudState, events: GameEvent[], dt: number): void {
    const { say, play } = this.radio.listen(state, events, dt)
    const c = this.context
    for (const q of say) if (!this.told || q.lines[0] !== ONCE) this.waiting.push({ ...q, late: -q.after })
    // what is asked for waits its turn, also for the first touch, before which a page is silent
    for (const q of this.waiting) q.late += dt
    this.waiting = this.waiting.filter((q) => q.late <= q.patience)
    if (!c || !this.buffer || !this.on) { this.talking = null; return }
    for (const name of play) this.play(name)
    if (state.phase !== 'paused') this.speak()
    this.run(state)
  }

  /** One voice at a time: the most important line first, the older one among equals, and nothing that has become old. */
  private speak(): void {
    const c = this.context!, now = c.currentTime
    if (this.talking && now >= this.talking.until) { this.talking = null; this.quiet = now }
    const due = this.waiting.filter((q) => q.late >= 0).sort((a, b) => b.rank - a.rank || b.late - a.late)
    // a word that is nearly out is not cut off, except by what cannot wait at all
    const talk = this.talking
    const next = due.find((q) => !talk ? q.rank > 0 || now - this.quiet > 1.5 : q.rank > 1 && q.rank > talk.rank && (q.rank === 3 || talk.until - now > 0.6))
    if (!next) return
    this.waiting.splice(this.waiting.indexOf(next), 1)
    if (this.talking) { try { this.talking.source.stop(now + 0.03) } catch { /* it had already ended */ } }
    const key = next.lines[0], choice = next.lines.length > 1 ? next.lines.filter((l) => l !== this.last.get(key)) : next.lines
    const line = choice[Math.floor(Math.random() * choice.length)]
    this.last.set(key, line)
    if (line === ONCE) { this.told = true; try { localStorage.setItem(KEY, line) } catch { /* the same */ } }
    const length = TABLE[line][1]
    const source = this.start(line, this.voice, 0.95, this.talking ? 0.12 : 0.02)
    this.talking = { source, rank: next.rank, until: now + length + 0.15 }
    // everything else steps back while somebody speaks
    const g = this.room.gain
    g.cancelScheduledValues(now); g.setTargetAtTime(0.5, now, 0.05); g.setTargetAtTime(1, now + length, 0.3)
  }

  private play(name: SoundName): void { if (this.buffer && this.on) this.start(name, this.room, LEVEL[name] ?? 1) }

  private start(name: SoundName, to: AudioNode, level: number, delay = 0): AudioBufferSourceNode {
    const c = this.context!, [from, length] = TABLE[name], source = c.createBufferSource(), gain = c.createGain()
    source.buffer = this.buffer
    gain.gain.value = level
    source.connect(gain).connect(to)
    source.start(c.currentTime + delay, from, length)
    source.onended = () => gain.disconnect()
    return source
  }

  /** The engine and the air, always there and hardly noticed: two places of the same loop, left and right. */
  private run(s: HudState): void {
    const c = this.context!
    if (!this.engine) {
      const g = this.engine = c.createGain(), [from, length] = TABLE.engine
      g.gain.value = 0; g.connect(this.room)
      for (const side of [-0.55, 0.55]) {
        const source = c.createBufferSource(), pan = c.createStereoPanner()
        source.buffer = this.buffer; source.loop = true; source.loopStart = from; source.loopEnd = from + length
        pan.pan.value = side
        source.connect(pan).connect(g)
        source.start(0, from + (side > 0 ? length / 2 : 0))
      }
    }
    const level = s.phase === 'playing' ? ENGINE : s.phase === 'paused' ? ENGINE * 0.25 : ENGINE * 0.5
    this.engine.gain.setTargetAtTime(level, c.currentTime, 0.5)
  }
}
