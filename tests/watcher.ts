import type { HudState } from '../src/contracts.ts'
import { Game } from '../src/game/game.ts'
import { type Person, PROP, shown } from '../src/sim/crowd.ts'
import { Rng } from '../src/sim/math.ts'
import { BEGINNER, Chaser } from './chaser.ts'
import { models, town } from './town.ts'

const W = 390, H = 844, STEP = 1 / 60
/** the view in which a man is 35 pixels tall, in degrees: eight or ten people at a time. Seconds to look at them when nobody is suspicious, when somebody is, and when somebody carries a long bag */
const VIEW = 1.1, GLANCE = 1.6, WATCH = 7.5, BAG = 12.5

export interface Played { won: boolean; because?: string; result?: HudState['result']; seconds: number; looks: number; stopped: boolean }

/**
 * Somebody who does not know who is armed. He taps an area on the map, goes over the people in it one picture after the other, and watches longer where
 * somebody wears a long coat, carries a long bag or just looks strange. When he has seen a weapon for half a second he locks the man and waits for the radio.
 */
export function watch(level: number, seed: number): Played {
  const game = new Game(town, models), rng = new Rng(seed * 313), out: [number, number, number] = [0, 0, 0], { control: c } = game
  game.screen(W, H); game.start(level, seed)
  /** when somebody was looked at; who is suspicious without a reason; and for how long a weapon has been in sight */
  const seen = new Map<number, number>(), odd = new Set<number>(), weapon = new Map<number, number>()
  let areas: { x: number; z: number }[] = [], chaser: Chaser | null = null, stopped = false, who: Person | null = null, state: 'choose' | 'look' | 'sure' = 'choose', busy = 1, looked = 0, looks = 0, waits = 0, tried = 0
  for (let i = 0; i < 60 * 1300 && game.hud.phase === 'playing'; i++) {
    const h = game.show(), { sim } = game, { drone, crowd } = sim
    const inView = (p: Person, wide: number): boolean => { drone.project(p.x, p.y + 0.9, p.z, out); return p.alive && p.visible && Math.abs(out[0]) < ((0.5 * W) / H) * wide && Math.abs(out[1]) < 0.38 * wide && !town.world.between(...drone.position, p.x, p.y + 1.2, p.z, false) }
    busy -= STEP
    // when the radio falls silent he remembers where they were
    if (h.hints?.length) areas = h.hints.map(({ x, z }) => ({ x, z }))
    if (h.chase) { chaser ??= new Chaser(BEGINNER, seed); chaser.act(game); stopped ||= h.chase.phase === 'stopped'; state = 'choose'; busy = 1 }
    else if (sim.missile.active) { if (h.steer && (tried += STEP) > 0.6) { game.steer(); tried = 0 } busy = 2; state = 'choose' }
    else if (busy > 0) { /* the hand is on its way, or he reads */ }
    else if (state === 'choose') {
      // the nearest person he has not looked at for a while; he sees people as dots from further away
      let best: Person | null = null, near = Infinity
      for (const p of crowd.list) {
        if ((p.car >= 0 && !p.armed) || (seen.get(p.id) ?? -99) > sim.time - 60 || !inView(p, 1)) continue
        // a dot that is four times as fast as the others catches the eye
        const d = Math.hypot(out[0], out[1]) - (p.speed > 4 ? 1 : 0)
        if (d < near) { near = d; best = p }
      }
      looked = 0; busy = 1.1
      if (best) { Object.assign(c, { go: true, goX: best.x, goZ: best.z, goWide: VIEW }); state = 'look'; looks++; weapon.clear() }
      else { const other = areas.filter((a) => Math.hypot(a.x - drone.target[0], a.z - drone.target[2]) > 40), a = other.length ? rng.pick(other) : areas[0]; if (a) game.goto(a.x, a.z); else Object.assign(c, { go: true, goX: drone.target[0] + rng.range(-150, 150), goZ: drone.target[2] + rng.range(-150, 150), goWide: 4 }) }
    } else if (state === 'look') {
      looked += STEP
      let strange = false, bag = false
      for (const p of crowd.list) {
        if (p.car >= 0 && !p.armed || Math.hypot(p.x - drone.target[0], p.z - drone.target[2]) > 70 || !inView(p, 1)) continue
        if (p.prop >= PROP.longBag || (!odd.has(p.id) && rng.chance(0.002))) odd.add(p.id)
        if (odd.has(p.id)) strange = true
        if (p.prop === PROP.longBag || p.prop === PROP.rifleBag) bag = true
        if (p.armed && shown(p)) weapon.set(p.id, (weapon.get(p.id) ?? 0) + STEP)
        if ((weapon.get(p.id) ?? 0) > 0.5) who = p
      }
      if (who) { inView(who, 1); Object.assign(c, { tap: true, tapX: out[0], tapY: out[1] }); c.zoom = drone.short / 0.5; state = 'sure'; looked = waits = 0; busy = 0.6 }
      else if (looked > (bag ? BAG : strange ? WATCH : GLANCE)) { for (const p of crowd.list) if (inView(p, 1)) seen.set(p.id, sim.time); state = 'choose'; c.zoom = drone.short / 3.5; busy = 0.5 }
    } else if (who) {
      looked += STEP
      const mine = drone.mark && (drone.mark.kind === 'car' ? who.car === drone.mark.id : drone.mark.id === who.id)
      if (h.confirmed && mine && ((!h.danger?.unarmed && !h.hides) || (waits += STEP) > 15)) { game.fire(); who = null; state = 'choose' } else if (!mine || looked > 25) { who = null; state = 'choose'; c.lock = !!drone.mark; c.zoom = drone.short / 3.5; busy = 0.9 }
    }
    game.step(); sim.events.length = 0
  }
  const h = game.show()
  return { won: h.phase === 'won', because: h.lostBecause, result: h.result, seconds: h.result?.seconds ?? 900, looks, stopped }
}
