import { clamp } from '../sim/math.ts'
import type { Game } from './game.ts'

/**
 * Mouse, wheel and keyboard. Fingers belong to the interface. With pointer lock the mouse moves the cross; where a browser
 * refuses that, dragging moves the ground, and a click works like the tap of a finger.
 */
export class Hands {
  private game: Game
  private canvas: HTMLCanvasElement
  private settings: { mouseSpeed: number; invertZoom: boolean }
  private down = new Set<string>()
  private dragging = false
  private moved = 0
  private pressed = 0
  /** the pointer was free on purpose: its end is no reason to pause */
  private expected = false
  /** the browser does not let the page hold the pointer: then one drags */
  private refused = false

  constructor(game: Game, canvas: HTMLCanvasElement, settings: { mouseSpeed: number; invertZoom: boolean }) {
    this.game = game; this.canvas = canvas; this.settings = settings
    addEventListener('mousemove', (e) => this.move(e))
    addEventListener('mousedown', (e) => this.press(e))
    addEventListener('mouseup', (e) => this.lift(e))
    addEventListener('wheel', (e) => this.wheel(e), { passive: false })
    addEventListener('keydown', (e) => this.key(e))
    addEventListener('keyup', (e) => { this.down.delete(e.code) })
    addEventListener('blur', () => { this.down.clear(); this.dragging = false })
    addEventListener('contextmenu', (e) => { if (game.hud.phase === 'playing') e.preventDefault() })
    // the Escape key frees the pointer before any page hears of it: that is the pause
    document.addEventListener('pointerlockchange', () => { if (!this.locked && !this.expected) game.pause(); this.expected = false })
  }

  private get locked(): boolean { return document.pointerLockElement === this.canvas }

  /** Call it inside a click. */
  capture(): void {
    if (matchMedia('(pointer: coarse)').matches || !this.canvas.requestPointerLock) { this.refused = true; return }
    // the promise is missing in older browsers, and it fails when the player has just left with Escape: then he drags
    try { void Promise.resolve(this.canvas.requestPointerLock()).catch(() => { this.refused = true }) } catch { this.refused = true }
  }

  free(): void { if (this.locked) { this.expected = true; document.exitPointerLock() } }

  private onButton(e: Event): boolean { return e.target instanceof Element && !!e.target.closest('button, a, input, select, label') }

  private move(e: MouseEvent): void {
    const { control, hud } = this.game
    // the button was let go outside the window, where nobody tells us
    if (this.dragging && !(e.buttons & 1)) this.dragging = false
    if (hud.phase !== 'playing') return
    const slow = e.shiftKey ? 0.35 : 1, k = 1 / innerHeight
    if (this.locked) {
      // some browsers send one wild jump when the pointer comes back
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return
      control.panX += e.movementX * k * slow * this.settings.mouseSpeed; control.panY += e.movementY * k * slow * this.settings.mouseSpeed
    } else if (this.dragging) {
      this.moved += Math.abs(e.movementX) + Math.abs(e.movementY)
      if (this.moved > 6) this.drag(e.movementX, e.movementY, e.clientX, e.clientY)
    }
  }

  private press(e: MouseEvent): void {
    if (this.game.hud.phase !== 'playing' || e.button !== 0 || this.onButton(e)) return
    if (this.locked) this.game.control.lock = true
    // the game begins without a click: the first one takes the camera
    else if (!this.refused && !this.dragging) this.capture()
    if (!this.locked && this.refused) { this.dragging = true; this.moved = 0; this.pressed = e.timeStamp }
  }

  private lift(e: MouseEvent): void {
    if (!this.dragging) return
    this.dragging = false
    if (this.moved <= 6 && e.timeStamp - this.pressed < 400) this.tap(e.clientX / innerWidth, e.clientY / innerHeight)
  }

  /** The ground moves by so many CSS pixels with a finger that is now at x, y; without a place: as if it were at the cross. */
  drag(dx: number, dy: number, x = innerWidth / 2 + dx, y = innerHeight / 2 + dy): void {
    const { control: c } = this.game, k = 1 / innerHeight
    // several movements in one step become one: from the first place to the last
    if (!c.drag) { c.fromX = (x - dx - innerWidth / 2) * k; c.fromY = (y - dy) * k - 0.5 }
    c.drag = true; c.toX = (x - innerWidth / 2) * k; c.toY = y * k - 0.5
  }

  /** A tap or a click at a place of the picture, 0 .. 1 from the top left. */
  tap(x: number, y: number): void {
    const { control } = this.game
    control.tap = true; control.tapX = ((x - 0.5) * innerWidth) / innerHeight; control.tapY = y - 0.5
  }

  private wheel(e: WheelEvent): void {
    if (this.game.hud.phase !== 'playing') return
    e.preventDefault()
    // two fingers on a touchpad arrive as a wheel with the control key, in small numbers
    const lines = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1, d = clamp(e.deltaY * lines, -260, 260) * (e.ctrlKey ? 0.012 : 0.0026) * (this.settings.invertZoom ? -1 : 1)
    this.game.control.zoom *= Math.exp(-d)
  }

  private key(e: KeyboardEvent): void {
    const { game } = this, { phase } = game.hud
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.code === 'Escape' && !e.repeat && phase === 'playing') { game.pause(); this.free(); return }
    if (phase !== 'playing') return
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
    this.down.add(e.code)
    if (e.repeat) return
    // like the button: while a missile flies to somebody who should not die, it steers away
    if (e.code === 'Space') { if (game.hud.steer) game.steer(); else game.fire() }
    else if (e.code === 'Digit1' || e.code === 'Numpad1') game.setMode('day')
    else if (e.code === 'Digit2' || e.code === 'Numpad2') game.setMode('whot')
    else if (e.code === 'Digit3' || e.code === 'Numpad3') game.setMode('bhot')
    else if (e.code === 'KeyM') game.nextMode()
    else if (e.code === 'KeyR') { game.restart(); game.resume() }
  }

  /** Keys that are held down, once a step. `button` is the circle button of the interface. */
  hold(button: -1 | 0 | 1): void {
    const { control, hud } = this.game, { down } = this
    if (hud.phase !== 'playing') return
    const on = (code: string) => (down.has(code) ? 1 : 0), step = (down.has('ShiftLeft') || down.has('ShiftRight') ? 0.25 : 0.8) / 60
    control.panX += (on('ArrowRight') - on('ArrowLeft')) * step; control.panY += (on('ArrowDown') - on('ArrowUp')) * step
    control.zoom *= Math.exp((on('Equal') + on('NumpadAdd') - on('Minus') - on('NumpadSubtract')) * 0.045)
    control.circle = button || ((on('KeyE') - on('KeyQ')) as -1 | 0 | 1)
  }
}
