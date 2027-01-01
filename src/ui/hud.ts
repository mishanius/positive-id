import type { CityData, HudState, Quality, SensorMode } from '../contracts.ts'
import { outlook } from './areas.ts'
import { begun } from './begun.ts'
import { Card } from './card.ts'
import { clamp, el, flag, release } from './dom.ts'
import { Hints } from './hints.ts'
import { SmallMap } from './map.ts'
import { Menu } from './menu.ts'
import { Orders } from './orders.ts'
import { nearness, Panel } from './panel.ts'
import { Sight } from './sight.ts'
import { ahead } from './still.ts'
import { Store, type Settings } from './store.ts'
import { fingers } from './touch.ts'
import './play.css'
import './menu.css'

/**
 * The overlay of the drone camera, and all menus. Made for the phone first, upright and sideways.
 *
 *   const hud = new Hud(root, actions)    root: an empty element that fills the window, above the canvas
 *   hud.loading(0.4, '')                  while loading: the title and a line over the still picture; the first update() ends it
 *   hud.update(state, dt)                 every picture, in every phase; from the first one on a level is played
 *
 * For the game to read or to call:
 *   hud.settings.mouseSpeed (1 is normal) and .invertZoom: for the mouse and the wheel only, never for pan() and zoom() from here
 *   hud.settings.fps                      30 or 60: how many pictures a second a phone should draw
 *   full screen on a phone is asked for here, inside the taps of the menus
 *   hud.city(data)                        hands over the loaded CityData for the small map
 *
 * Who does what:
 *   there is no title and no start: the page is in the game at once, and every level begins with a card of two lines, which this part shows by itself
 *   start(n), restart() and next() play at once. The three seconds after a win are counted here
 *   resume() leaves the pause: the game may ask for pointer lock, it is a real click or tap
 *   touch is handled here completely (touch listeners on the window, preventDefault, so no mouse events follow): one finger becomes
 *     pan(), two fingers zoom() and pan(), a short tap lock(x, y); the game only listens to the mouse, the wheel and the keyboard
 *   the key S (sound), the keys inside menus and vibration are handled here; all other keys belong to the game
 *   saved settings arrive through quality() and sound() with the first update()
 * Angles in HudState are read as the contract says: radians, a heading is atan2(dx, dz), so 0 looks south.
 */
export interface HudActions {
  start(mission: number): void
  resume(): void
  /** the same level again, at once */
  restart(): void
  /** after a win: the next level, at once */
  next?(): void
  quality(q: Quality | 'auto'): void
  sound(on: boolean): void
  /** with a place (0..1 from the top left of the picture): lock what is there, the tap of a finger. Without: lock what is under the cross, or let go */
  lock(x?: number, y?: number): void
  /** the second of two quick taps at the same place, instead of a second lock(): closer to where the first one was */
  twice?(): void
  fire(): void
  /** somebody has walked into the ring while the missile flies: the laser goes to the nearest ground without people */
  steer?(): void
  mode(m: SensorMode): void
  /** held buttons: 1 or -1 while the finger is down, 0 when it is lifted */
  circle(direction: -1 | 0 | 1): void
  /** the cross moves over the ground by so many CSS pixels of the picture, to the right and down (a finger that drags the city sends the opposite of its own way); x, y: where the finger is now, in CSS pixels */
  pan(dx: number, dy: number, x?: number, y?: number): void
  /** more than 1 zooms in. With a place (0..1 from the top left, like lock): the ground there stays under the fingers. Without: towards the cross */
  zoom(factor: number, x?: number, y?: number): void
  /** a tap on the small map, or the key Tab: the camera goes to this place, in metres of the world */
  goto?(x: number, z: number): void
  /** the pause button for touch. Without it an Escape key press is sent to the window */
  pause?(): void
}

export class Hud {
  readonly settings: Settings
  private store = new Store()
  private sight = new Sight((x, z) => this.go(x, z))
  private map = new SmallMap((x, z) => this.go(x, z))
  private hints = new Hints(this.store)
  private card = new Card()
  private orders = new Orders()
  private panel: Panel
  private menu: Menu
  private shade = el('div.shade')
  private play: HTMLElement
  /** fingers instead of a mouse: larger controls, other words */
  private touch = matchMedia('(pointer: coarse)').matches
  /** what the last picture was like */
  private was: { phase: HudState['phase'] | ''; mission: number; time: number } = { phase: '', mission: 0, time: 0 }
  /** seconds until the counts are written again */
  private wait = 0
  /** what the counts, the map and the buttons take from the picture at the sides and at the top */
  private air = { x: 74, y: 250, p: 1 }
  /** seconds for which the warning about somebody in the ring still stands */
  private care = 0
  /** when the player last steered a laser away */
  private sent = -9999
  private before = { killed: 0, flying: false, locked: false }
  /** every button, the slider and every finger on the picture */
  private letGo: () => void

  constructor(private root: HTMLElement, private on: HudActions) {
    this.settings = this.store.settings
    const circle = on.circle
    this.panel = new Panel({ ...on, circle: (d) => { if (d) { this.hints.done('fly'); this.hints.followed() } circle(d) }, steer: () => { this.sent = performance.now(); on.steer?.() } }, () => this.stop())
    const whole = (then: () => void): void => { this.whole(); then() }
    this.menu = new Menu({ ...on, start: (n) => whole(() => on.start(n)), resume: () => whole(() => on.resume()), restart: () => whole(() => on.restart()), next: () => whole(() => on.next?.()) }, this.store, () => this.touch)
    this.play = el('div.play', this.shade, this.map.root, this.map.place, this.panel.root, this.card.root, this.orders.alarm, this.orders.root, this.hints.root, this.sight.root)
    root.classList.add('hud')
    root.append(this.play, this.menu.root)
    const forget = fingers(root, () => this.was.phase === 'playing', on, (what, x, y) => {
      if (what === 'tap') this.touched(x, y)
      else this.hints.done(what)
    })
    this.letGo = () => { release(); forget() }
    // whoever takes the mouse on a machine with both gets the controls for the mouse, and the other way round
    addEventListener('pointerdown', (e) => this.hands(e.pointerType !== 'mouse'), true)
    addEventListener('contextmenu', (e) => { if (this.touch) e.preventDefault() })
    // nothing may stay pressed when the page is left or the phone is turned; and no button when a finger comes that is the only one on the glass
    for (const kind of ['blur', 'pagehide', 'resize']) addEventListener(kind, this.letGo)
    document.addEventListener('visibilitychange', this.letGo)
    addEventListener('pointerdown', (e) => { if (e.isPrimary) release() }, true)
    addEventListener('gesturestart', (e) => e.preventDefault())
    addEventListener('keydown', (e) => {
      // the mouse belongs to the camera while playing, so a computer needs a key for what a finger does on the map
      if (e.code === 'Tab' && this.was.phase === 'playing') {
        e.preventDefault()
        const h = this.areas[this.next = (this.next + 1) % Math.max(1, this.areas.length)]
        if (h) this.go(h.x, h.z)
      }
      if (e.code !== 'KeyS' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      this.settings.sound = !this.settings.sound
      this.store.save()
      on.sound(this.settings.sound)
      this.sight.note(this.settings.sound ? 'SOUND ON' : 'SOUND OFF')
    })
    new ResizeObserver(() => this.size()).observe(root)
    this.size()
  }

  loading(progress: number, what: string): void { this.menu.loading(progress, what) }

  city(data: CityData): void { this.map.load(data) }

  update(s: HudState, dt: number): void {
    const fresh = begun(s, this.was)
    if (fresh || s.phase !== this.was.phase) this.enter(s, fresh)
    this.was.time = s.mission.timeLeft
    this.menu.tick(dt)
    if (s.phase !== 'playing') return
    this.card.tick(dt)
    const near = nearness(s.fov, this.root.clientWidth, this.root.clientHeight)
    this.sight.frame(s, near, dt)
    if (this.map.moving) this.map.draw(s, outlook(s), dt)
    this.wait -= dt
    if (this.wait > 0) return
    this.wait = 0.05
    const look = outlook(s)
    // in a chase there is one place to go to: the door, later where he was seen last
    const c = s.chase, goal = c && [{ x: c.x, z: c.z, r: 0, fresh: 0 }], go = !!c && (c.phase === 'alert' || c.phase === 'lost' || (c.phase === 'door' && !c.mark))
    this.areas = goal ? (go ? goal : []) : s.hints ?? []
    // who walks along the edge of the ring must not make the warning flicker
    this.care = s.danger?.unarmed ? 0.8 : s.danger ? Math.max(0, this.care - 0.05) : 0
    if ((s.lock.state === 'blocked' || s.laser.blocked) && !this.store.learned('blocked')) { this.store.learn('blocked'); this.hints.fly() }
    // who looks for somebody in vain needs the other side as well
    if (s.nobody) this.store.learn('blocked')
    // the laser needs a moment to get away from him: what has been answered is not asked again at once
    const away = !!s.steer && performance.now() - this.sent > 1500
    this.sight.words(s, this.care > 0, away)
    this.panel.update(s, near, this.store.learned('blocked'), this.care > 0, away)
    if (!this.map.moving) this.map.draw(s, look, dt)
    this.orders.update(s, this.touch)
    if (goal) this.sight.point(outlook({ ...s, hints: goal }), !go, { x: this.air.x, y: Math.max(this.air.y, this.orders.low + this.air.p * 30) }, true)
    else this.sight.point(look, s.lock.state === 'locked' || s.lock.state === 'blocked' || s.missiles.inFlight, this.air, false)
    // a phone has no room for the card and the hints at once, and a chase is no time for lessons
    this.hints.update(s, look, this.tall(s), !!c || (this.touch && this.card.up))
    this.panel.hot(this.hints.warm)
    this.feel(s)
  }

  private enter(s: HudState, fresh: boolean): void {
    if (!this.was.phase) { this.on.quality(this.settings.quality); this.on.sound(this.settings.sound) }
    this.was.phase = s.phase; this.was.mission = s.mission.number; this.wait = 0
    this.letGo()
    flag(this.root, 'playing', s.phase === 'playing')
    if (fresh) {
      this.card.show(s)
      this.hints.begin(this.touch, s)
      this.before = { killed: s.unarmedKilled, flying: false, locked: false }
    }
    if (s.phase === 'won') ahead(s.levels)
    this.menu.show(s)
    this.size()
  }

  /** How large a standing person is in the picture, in CSS pixels. */
  private tall(s: HudState): number {
    const { depression, range } = s.sight
    return ((1.75 * Math.cos(depression) + 0.3) / (2 * range * Math.tan((s.fov * Math.PI) / 360))) * this.root.clientHeight
  }

  /** the marked areas, and which one the key Tab went to last */
  private areas: NonNullable<HudState['hints']> = []
  private next = -1
  private go(x: number, z: number): void { if (this.was.phase === 'playing') this.on.goto?.(x, z) }

  private hands(touch: boolean): void {
    if (touch === this.touch) return
    this.touch = touch
    this.size()
  }

  private size(): void {
    const w = this.root.clientWidth, h = this.root.clientHeight, dpr = devicePixelRatio || 1
    if (!w || !h) return
    // the size everything else hangs on: text on a phone is 12 pixels, on a large screen it grows with it
    const u = this.touch ? clamp(Math.min(w, h) / 32, 12, 16) : clamp(Math.min(h, w * 0.5625) / 72, 13, 34)
    this.root.style.setProperty('--u', `${u.toFixed(2)}px`)
    // and the controls with it: --p is a pixel of the phone layout
    this.root.style.setProperty('--p', `${(u / (this.touch ? 12 : 13)).toFixed(3)}px`)
    flag(this.root, 'touch', this.touch)
    flag(this.root, 'wide', w > h)
    this.sight.size(w, h, dpr)
    const p = u / (this.touch ? 12 : 13), upright = h >= w
    this.air = { x: (upright ? 102 : 150) * p, y: (upright ? Math.min(h * 0.33 / p, 250) : 74) * p, p }
    this.panel.size(this.touch)
    this.map.size(dpr)
  }

  /** The bars of a phone's browser take a good part of the picture. A tap may put them away, where the browser allows it; an iPhone does not. */
  private whole(): void {
    if (this.touch && this.settings.fullScreen && document.fullscreenEnabled && !document.fullscreenElement) void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => { /* then with the bars */ })
  }

  private stop(): void {
    if (this.on.pause) this.on.pause()
    else dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }))
  }

  /** An answer at once where the finger was, before the lock has decided anything. */
  private touched(x: number, y: number): void {
    const e = el('i.touched')
    e.style.left = `${x}px`; e.style.top = `${y}px`
    this.play.append(e)
    setTimeout(() => e.remove(), 400)
  }

  /** The heavy moment, and what the hand feels. */
  private feel(s: HudState): void {
    const b = this.before, locked = s.lock.state === 'locked', flying = s.missiles.inFlight
    if (s.unarmedKilled > b.killed) this.shade.animate([{ opacity: 0 }, { opacity: 0.55, offset: 0.1 }, { opacity: 0.55, offset: 0.4 }, { opacity: 0 }], { duration: 2600, easing: 'ease-in-out' })
    if (this.touch && navigator.userActivation?.hasBeenActive) {
      if (locked && !b.locked && !flying) navigator.vibrate?.(14)
      if (!flying && b.flying) navigator.vibrate?.(60)
    }
    b.killed = s.unarmedKilled; b.locked = locked || s.lock.state === 'blocked'; b.flying = flying
  }
}
