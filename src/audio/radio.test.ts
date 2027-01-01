// node --test --experimental-strip-types src/audio/radio.test.ts
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import type { GameEvent, HudState } from '../contracts.ts'
import { Radio } from './radio.ts'
import { TABLE } from './table.ts'

const state = (): HudState => ({
  mission: { number: 1, name: '', brief: '', timeLeft: 480, voice: 'start1' }, phase: 'playing', mode: 'day', zoom: 1, fov: 14, confirmed: false,
  lock: { state: 'off', x: 0.5, y: 0.5, w: 0, h: 0, blockedFor: 0 }, laser: { on: false, blocked: false }, missiles: { left: 8, total: 8, inFlight: false, tgo: 0 },
  armed: { left: 3, total: 3 }, unarmedKilled: 0, unarmedLimit: 3, drone: { altitude: 1300, heading: 0, speed: 45 },
  sight: { azimuth: 0, depression: 0.8, range: 1800, lat: 0, lon: 0 }, footprint: [], messages: [],
})

/** Plays a mission: `at` changes the state at a time in seconds; everything that is said or heard comes back with its time. */
function play(seconds: number, at: Record<number, (s: HudState, happen: (e: GameEvent) => void) => void>, s = state(), radio = new Radio()) {
  const said: { t: number; lines: readonly string[] }[] = [], heard: string[] = [], dt = 1 / 30, times = Object.keys(at).map(Number).sort((a, b) => a - b)
  for (let i = 0; i < seconds / dt; i++) {
    const t = i * dt, events: GameEvent[] = []
    for (const m of s.messages) m.age += dt
    while (times.length && times[0] <= t) at[times.shift()!](s, (e) => events.push(e))
    if (s.missiles.inFlight) s.missiles.tgo = Math.max(0, s.missiles.tgo - dt)
    if (s.phase === 'playing') s.mission.timeLeft -= dt
    const { say, play: effects } = radio.listen(s, events, dt)
    for (const c of say) said.push({ t: t + c.after, lines: c.lines })
    heard.push(...effects)
  }
  said.sort((a, b) => a.t - b.t)
  return { said, heard, words: said.map((c) => c.lines[0]), s, radio }
}
const fire = (s: HudState): void => { s.missiles.inFlight = true; s.missiles.tgo = 10; s.missiles.left--; s.laser.on = true }
const land = (s: HudState, happen: (e: GameEvent) => void, armed: number, unarmed: number, surface: 'ground' | 'vehicle' = 'ground'): void => {
  s.missiles.inFlight = false; s.laser.on = false
  happen({ type: 'impact', x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, surface })
  for (let i = 0; i < armed; i++) { happen({ type: 'death', person: i, armed: true }); s.armed.left-- }
  for (let i = 0; i < unarmed; i++) { happen({ type: 'death', person: 50 + i, armed: false }); s.unarmedKilled++ }
}

test('a shot from the lock to the hit', () => {
  const r = play(24, { 3: (s) => { s.lock.state = 'locked' }, 5: fire, 15: (s, happen) => { land(s, happen, 1, 0); s.lock.state = 'off' } })
  assert.deepEqual(r.words, ['start1', 'locked1', 'away1', 'wait', 'five', 'good', 'left2'])
  assert.deepEqual(r.heard, ['lock', 'laser', 'launch', 'impact'])
  const five = r.said.find((c) => c.lines[0] === 'five')!
  assert.ok(Math.abs(five.t - 9.8) < 0.1, `five at ${five.t}`)
})

test('an unarmed person killed is never called a good hit, and each time has its own words', () => {
  const r = play(60, { 2: fire, 12: (s, h) => land(s, h, 1, 1), 20: fire, 30: (s, h) => land(s, h, 0, 1), 40: fire, 50: (s, h) => land(s, h, 0, 1) })
  assert.deepEqual(r.words.filter((w) => /unarmed|good|missed|both/.test(w)), ['unarmed1', 'unarmed2', 'unarmed3'])
})

test('the fourth ends the mission: nothing is said about it but that it is over', () => {
  const s = state(); s.unarmedKilled = 3
  const r = play(30, { 2: fire, 12: (q, h) => land(q, h, 0, 1), 15: (q) => { q.phase = 'lost'; q.lostBecause = 'unarmed' } }, s)
  assert.deepEqual(r.words.filter((w) => !/start|time|away|hold|five/.test(w)), ['over'])
})

test('missed, two at once, a car, and a man beside a car that burns too', () => {
  const word = (armed: number, surface: 'ground' | 'vehicle' = 'ground'): string => play(20, { 2: fire, 12: (s, h) => { land(s, h, armed, 0, surface); h({ type: 'wreck', vehicle: 1 }) } }, Object.assign(state(), { armed: { left: 9, total: 9 } })).words.at(-1)!
  assert.equal(word(0), 'missed1'); assert.equal(word(2), 'good'); assert.equal(word(1), 'good'); assert.equal(word(2, 'vehicle'), 'vehicle')
})

test('the view is blocked and comes back, or the lock is lost', () => {
  const r = play(12, { 3: (s) => { s.lock.state = 'locked' }, 5: (s) => { s.lock.state = 'blocked' }, 6: (s) => { s.lock.state = 'locked' }, 8: (s) => { s.lock.state = 'blocked' }, 9: (s) => { s.lock.state = 'lost' } })
  assert.deepEqual(r.words.filter((w) => !/start|time|hands/.test(w)), ['locked1', 'blocked1', 'blocked1', 'lost1'])
  assert.equal(r.words.filter((w) => w === 'hands').length, 1)
})

test('a weapon is confirmed when the game says so, and the greeting comes only once', () => {
  const first = play(14, { 2: (s) => { s.confirmed = true; s.messages.push({ text: 'WEAPON CONFIRMED', tone: 'good', age: 0 }) }, 4: (s) => { s.confirmed = false }, 5: (s) => { s.confirmed = true } })
  assert.equal(first.words.filter((w) => w === 'weapon').length, 1)
  const again = play(14, { 1: (s) => { s.mission.timeLeft = 480 } }, first.s, first.radio)
  assert.deepEqual(again.words, [])
})

test('with a lock the pilot says twice that the laser follows by itself, by hand always to hold the cross', () => {
  const shot = (s: HudState): void => { s.lock.state = 'locked'; fire(s) }, end = (s: HudState, h: (e: GameEvent) => void): void => { land(s, h, 0, 0); s.lock.state = 'off' }
  const r = play(100, { 2: shot, 12: end, 20: shot, 30: end, 40: shot, 50: end, 60: fire, 70: end, 80: fire, 90: end })
  assert.deepEqual(r.words.filter((w) => w === 'wait' || w === 'hold'), ['wait', 'wait', 'hold', 'hold'])
})

test('somebody walks in during the flight: steer away, then the good news, and nobody calls it missed', () => {
  const r = play(30, {
    2: (s) => { s.lock.state = 'locked'; fire(s) }, 6: (s) => { s.steer = true; s.danger = { x: 0.5, y: 0.5, w: 0.2, h: 0.1, unarmed: 1 } },
    7: (s) => { s.steer = false; s.steered = true; s.danger!.unarmed = 0; s.lock.state = 'off'; s.messages.push({ text: 'LASER MOVED. NOBODY GETS HURT.', tone: 'good', age: 0 }) },
    12: (s, h) => { land(s, h, 0, 0); s.steered = false; delete s.danger },
  })
  assert.deepEqual(r.words.filter((w) => !/start|locked/.test(w)), ['away1', 'wait', 'steer', 'five', 'moved'])
})

test('somebody too close to a locked man is said, but not again and again', () => {
  const close = (n: number) => (s: HudState): void => { s.danger = { x: 0.5, y: 0.5, w: 0.2, h: 0.1, unarmed: n } }
  const r = play(40, { 8: close(1), 9: close(0), 10: close(2), 32: close(0), 33: close(1) })
  assert.deepEqual(r.said.filter((c) => c.lines[0] === 'civilians').map((c) => Math.round(c.t)), [8, 28])
})

test('fuel, and the end of it', () => {
  const s = state(); s.mission.timeLeft = 122
  const r = play(70, { 64: (q) => { q.phase = 'lost'; q.lostBecause = 'fuel' } }, s)
  assert.deepEqual(r.words, ['start1', 'fuel2', 'fuel1', 'overFuel'])
})

test('the marked areas: a word for who looks elsewhere, one for a new report, never more often than every 20 seconds', () => {
  const north = (x: number, z: number): number[] => [x - 60, z - 50, x + 60, z - 50, x + 50, z + 50, x - 50, z + 50]
  const s = Object.assign(state(), { hints: [{ x: 300, z: 0, r: 80, fresh: 0 }], footprint: north(0, 0) })
  const r = play(70, { 35: (q) => { q.hints![0].fresh = 1 }, 36: (q) => { q.hints![0].fresh = 0 }, 38: (q) => { q.hints![0].fresh = 1 }, 40: (q) => { q.footprint = north(300, 0) } }, s)
  const map = r.said.filter((c) => c.lines[0] === 'area' || c.lines[0] === 'news')
  assert.deepEqual(map.map((c) => c.lines[0]), ['area', 'news'])
  assert.ok(map[0].t > 8 && map[0].t < 16 && Math.abs(map[1].t - 35.2) < 0.2, map.map((c) => c.t.toFixed(1)).join())
})

test('a chase from the alert to the end, with every part in its own words', () => {
  const part = (o: Partial<NonNullable<HudState['chase']>>) => (s: HudState): void => { s.chase = { phase: 'alert', x: 0, z: 0, left: 15, of: 15, metres: 300, follow: 0, near: false, ...s.chase, ...o } }
  const mark = { x: 0.5, y: 0.5, w: 0.1, h: 0.1 }
  const r = play(90, {
    5: part({ phase: 'alert' }), 20: part({ phase: 'door' }), 22: part({ mark }), 26: part({ phase: 'car', mark: undefined, near: true }), 30: part({ follow: 0.5 }), 31: part({ near: false }), 41: part({ phase: 'lost' }), 46: part({ phase: 'car', near: true }),
    52: part({ phase: 'approved', near: false }), 60: (s) => { s.lock.state = 'locked'; fire(s) }, 70: (s, h) => { land(s, h, 1, 0, 'vehicle'); s.armed.left++; s.lock.state = 'off'; part({ phase: 'stopped' })(s) }, 73: (s) => { delete s.chase },
  })
  assert.deepEqual(r.words, ['start1', 'alert1', 'go', 'him', 'car', 'keep', 'slip', 'news', 'him', 'cleared', 'now', 'locked1', 'away1', 'road', 'five', 'stopped1'])
  const him = r.said.find((c) => c.lines[0] === 'him')!
  assert.ok(Math.abs(him.t - 22) < 0.1, `he is greeted when he is seen, not when he comes out: ${him.t}`)
})

test('too late at the door, then away; and an unarmed person who dies with him is never called good work', () => {
  const part = (phase: NonNullable<HudState['chase']>['phase']) => (s: HudState): void => { s.chase = { phase, x: 0, z: 0, left: 15, of: 15, metres: 0, follow: 0, near: true } }
  assert.deepEqual(play(40, { 5: part('alert'), 9: part('door'), 12: part('lost'), 27: part('away') }).words, ['start1', 'alert1', 'late', 'escaped'])
  const r = play(40, { 5: part('approved'), 6: fire, 16: (s, h) => { land(s, h, 1, 1, 'vehicle'); part('stopped')(s) } })
  assert.deepEqual(r.words.filter((w) => /stopped|unarmed|vehicle|good/.test(w)), ['unarmed1'])
})

test('the moment of a level is told once, however long it stands', () => {
  const r = play(20, { 5: (s) => { s.moment = 'bus' }, 6.2: (s) => { delete s.moment }, 12: (s) => { s.moment = 'twins' } })
  assert.deepEqual(r.words, ['start1', 'bus', 'twins'])
})

test('a house will hide him: a word each time it begins, the sound keeps it to the first', () => {
  const r = play(20, { 3: (s) => { s.lock.state = 'locked' }, 4: (s) => { s.hides = true }, 6: (s) => { delete s.hides }, 9: (s) => { s.hides = true } })
  assert.deepEqual(r.words.filter((w) => w === 'hides'), ['hides', 'hides'])
})

test('a level is greeted with the words its data names', () => {
  const s = state(); s.mission.number = 9; s.mission.voice = 'pairs'
  assert.deepEqual(play(4, {}, s).words, ['pairs'])
})

test('every recorded sound is used somewhere, and nothing else is asked for', () => {
  const code = ['radio.ts', 'sound.ts'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join()
  // the greetings and the moments are named by the game
  const levels = fs.readFileSync(new URL('../contracts.ts', import.meta.url), 'utf8').match(/type Greeting = .*|moment\?: .*/g)!.join()
  for (const name of Object.keys(TABLE)) assert.ok(new RegExp(`'${name}'|TABLE\\.${name}\\b`).test(code + levels), `${name} is never played`)
})
