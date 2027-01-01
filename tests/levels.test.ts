import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Game } from '../src/game/game.ts'
import { MISSIONS } from '../src/game/missions.ts'
import { Progress } from '../src/game/progress.ts'
import { models, small, town } from './town.ts'

const run = (game: Game, seconds: number): void => { for (let i = Math.round(seconds * 60); i > 0; i--) game.step() }
/** every armed man falls, one after the other, as if each had been hit */
const clear = (game: Game): void => { for (const p of game.sim.armed.men) { if (p.alive) { p.alive = false; game.sim.events.push({ type: 'death', person: p.id, armed: true } as never); (game as unknown as { rules(before: number): void }).rules(game.sim.events.length - 1) } } }

test('whoever comes is in the first level that is not won yet, and it runs', () => {
  const progress = new Progress(), game = new Game(small, models, progress)
  assert.equal(game.hud.phase, 'playing'); assert.equal(game.hud.mission.number, 1)
  progress.add(1, { won: true, clean: false, fast: false }); progress.add(3, { won: true, clean: true, fast: true })
  assert.equal(new Game(small, models, progress).hud.mission.number, 2)
  for (let n = 1; n < MISSIONS.length; n++) progress.add(n, { won: true, clean: false, fast: false })
  assert.equal(new Game(small, models, progress).hud.mission.number, MISSIONS.length)
  assert.deepEqual([progress.stars(1), progress.stars(3)], [1, 3], 'a star that was won once stays')
})

test('the clock of a level stands until the first touch, or for eight seconds', () => {
  for (const touch of [0, 3]) {
    const game = new Game(small, models), full = game.hud.mission.timeLeft
    run(game, touch || 7.9); assert.equal(game.hud.mission.timeLeft, full); assert.equal(game.hud.mission.waits, true)
    if (touch) game.control.panX = 0.001
    run(game, 0.5); assert.equal(game.hud.mission.waits, false); assert.ok(full - game.hud.mission.timeLeft > 0.3)
  }
})

test('the city grows round a level that nobody has touched, and never under the hands of somebody', () => {
  const game = new Game(small, models), first = game.sim
  game.grow(town); assert.notEqual(game.sim, first); assert.equal(game.hud.mission.number, 1)
  const second = game.sim
  game.control.tap = true; run(game, 0.1); game.grow(town); assert.equal(game.sim, second)
})

test('a level that is won gives its stars and leads to the next one; a lost one begins again; none is locked', () => {
  const progress = new Progress(), game = new Game(small, models, progress)
  game.control.tap = true; run(game, 1); clear(game); run(game, 4)
  assert.equal(game.hud.phase, 'won'); assert.deepEqual(game.hud.result!.stars, { won: true, clean: true, fast: true }); assert.deepEqual(game.hud.result!.next, { number: 2, name: MISSIONS[1].name })
  assert.deepEqual(game.hud.levels!.slice(0, 3).map((l) => [l.won, l.open, l.stars]), [[true, true, 3], [false, true, 0], [false, true, 0]])
  game.next(); assert.equal(game.hud.phase, 'playing'); assert.equal(game.hud.mission.number, 2); assert.equal(game.hud.result, undefined)
  game.hud.missiles.left = 0; run(game, 4); assert.equal(game.hud.phase, 'lost'); assert.equal(game.hud.result!.next, undefined); assert.equal(progress.next(MISSIONS.length), 2)
  game.next(); assert.equal(game.hud.phase, 'lost', 'nobody goes on from a lost level'); game.restart(); assert.equal(game.hud.mission.number, 2); assert.equal(game.hud.phase, 'playing')
})

test('the words of every level fit on the card', () => { for (const m of MISSIONS) { assert.ok(m.brief.length <= 60, m.brief); assert.ok(m.name.length <= 18, m.name) } })
