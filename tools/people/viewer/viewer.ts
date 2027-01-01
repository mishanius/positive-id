/**
 * Shows people as the drone sees them. One finished picture for each address:
 *   ?who=walk:rifle:0,idle:umbrella:2   clip : thing : avatar : seed : seconds, from left to right (everything after the clip may be left out)
 *   ?sheet=clips | things    every movement, or every carried thing, instead of `who`
 *   &px=130     height of a standing person in pixels     &gap=1.6  metres between them   &row=8  people in one row
 *   &down=45    how steeply the camera looks down          &turn=30  which way they face, degrees; `each` turns every row all round
 *   &mode=day|whot|bhot   &time=noon|morning|…   &phone=1   &many=300  a crowd to measure the speed
 *   &car=sedan|suv|pickup  the people take its windows or its bed; with &enter the first one gets in or out at the driver's door (enterCar, leaveCar)
 *   &blocks=0|1  pictures as webp or as finished blocks for the chip; left out: what the chip can do
 */
import * as THREE from 'three'
import { CARRIED, CLIPS, VEHICLES, type Carried, type CityData, type Clip, type CrowdState, type FrameState, type SensorMode, type TimeOfDay, type TrafficState, type VehicleKind, type VehiclesData } from '../../../src/contracts.ts'
import { Crowd } from '../../../src/view/people/crowd.ts'
import { surfaceMaterial } from '../../../src/view/surface.ts'
import { Vehicles } from '../../../src/view/objects/vehicles.ts'
import { GameView } from '../../../src/view/view.ts'

const q = new URLSearchParams(location.search), num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d)
const N = 512, f32 = () => new Float32Array(N), u8 = () => new Uint8Array(N)
const crowd: CrowdState = { count: 0, x: f32(), y: f32(), z: f32(), heading: f32(), clip: u8(), phase: f32(), avatar: u8(), seed: f32(), prop: u8(), visible: u8().fill(1), alive: u8().fill(1) }
const traffic: TrafficState = { count: 0, x: f32(), y: f32(), z: f32(), heading: f32(), kind: u8(), colour: new Uint32Array(N), speed: f32(), steer: f32(), roll: f32(), heat: f32(), braking: u8(), wrecked: u8() }

/** what somebody typically has in his hands in this movement */
const TYPICAL: Partial<Record<Clip, Carried>> = { walkRifle: 'rifle', idleRifle: 'rifle', runRifle: 'rifle', aimRifle: 'rifle', walkShoulder: 'tube', walkUmbrella: 'umbrella', standBed: 'machinegun', leanWindow: 'rifle', fall: 'rifle', lie: 'rifle' }
const sheet = (): string[] =>
  q.get('sheet') === 'clips' ? CLIPS.map((c, i) => `${c}:${TYPICAL[c] ?? 'none'}:${TYPICAL[c] ? 5 + (i % 2) * 3 : i % 10}`)
    : q.get('sheet') === 'things' ? CARRIED.map((c, i) => `walk:${c}:${i > 0 && i < 4 ? 5 : i % 10}`)
      : (q.get('who') ?? 'walk').split(',')

function people(from: number): void {
  const list = sheet(), row = num('row', 8), gap = num('gap', 1.6), rows = Math.ceil(list.length / row), turn = q.get('turn') ?? '0'
  // the camera stands in the south for from=0, so "right" on the picture is east
  const right = [Math.cos(from), -Math.sin(from)] as const, away = [-Math.sin(from), -Math.cos(from)] as const
  list.forEach((text, i) => {
    const [clip, thing, avatar, seed, phase] = text.split(':'), u = ((i % row) - (Math.min(row, list.length) - 1) / 2) * gap, v = ((rows - 1) / 2 - Math.floor(i / row)) * num('deep', 2.6)
    crowd.x[i] = right[0] * u + away[0] * v; crowd.z[i] = right[1] * u + away[1] * v
    // 0 looks at the camera
    crowd.heading[i] = from + ((turn === 'each' ? ((i % row) * 360) / Math.min(row, list.length) : Number(turn)) * Math.PI) / 180
    crowd.clip[i] = CLIPS.indexOf(clip as Clip); crowd.prop[i] = Math.max(CARRIED.indexOf((thing || 'none') as Carried), 0)
    crowd.avatar[i] = Number(avatar || 0); crowd.seed[i] = Number(seed || ((i * 0.377 + 0.13) % 1)); crowd.phase[i] = Number(phase || num('t', 0.3))
  })
  crowd.count = list.length
}

function many(n: number, avatars: number): void {
  let s = 5
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < n; i++) {
    crowd.x[i] = (r() - 0.5) * num('wide', 200); crowd.z[i] = (r() - 0.5) * num('wide', 200); crowd.heading[i] = r() * 6.28
    crowd.clip[i] = Math.floor(r() * 8); crowd.prop[i] = r() < 0.4 ? Math.floor(r() * CARRIED.length) : 0; crowd.avatar[i] = Math.floor(r() * avatars); crowd.seed[i] = r(); crowd.phase[i] = r() * 3
  }
  crowd.count = n
}

/** the car stands in the middle, its long side to the camera */
async function riders(kind: VehicleKind, from: number): Promise<void> {
  const data = (await (await fetch('./vehicles/vehicles.json')).json()) as VehiclesData, h = from + (num('turn', 90) * Math.PI) / 180
  const { width, places: all } = data.kinds[kind], places = q.has('enter') ? [] : all.filter((p) => p.kind !== 'seat')
  traffic.count = 1; traffic.kind[0] = VEHICLES.indexOf(kind); traffic.heading[0] = h; traffic.colour[0] = 0xe8e8e6; traffic.heat[0] = 0.8
  for (let i = 0; i < Math.min(crowd.count, places.length); i++) {
    const p = places[places.length - 1 - i]!
    crowd.x[i] = Math.sin(h) * p.z + Math.cos(h) * p.x; crowd.z[i] = Math.cos(h) * p.z - Math.sin(h) * p.x; crowd.y[i] = p.y; crowd.heading[i] = h + p.heading
  }
  if (!q.has('enter')) return
  const x = width / 2 + 0.5, z = all[0]!.z - 0.4, smooth = (v: number) => THREE.MathUtils.smoothstep(v, 0, 1), t = crowd.clip[0] === CLIPS.indexOf('leaveCar') ? 2.8 - crowd.phase[0]! : crowd.phase[0]!
  crowd.x[0] = Math.sin(h) * z + Math.cos(h) * x; crowd.z[0] = Math.cos(h) * z - Math.sin(h) * x; crowd.heading[0] = h - Math.PI / 2
  traffic.door = f32().fill(-1); traffic.door[0] = smooth((t - 0.4) / 0.45) - smooth((t - 2.2) / 0.4)
}

/** how long the page is held up: a message to itself comes back at once unless something else is running */
function busy(): () => { ms: number; longest: number; wall: number } {
  const { port1, port2 } = new MessageChannel(), from = performance.now()
  let last = from, ms = 0, longest = 0, going = true
  port1.onmessage = () => { const now = performance.now(), gap = now - last; if (gap > 1) { ms += gap; longest = Math.max(longest, gap) } last = performance.now(); if (going) port2.postMessage(0) }
  port2.postMessage(0)
  return () => { going = false; return { ms: +ms.toFixed(1), longest: +longest.toFixed(1), wall: +(performance.now() - from).toFixed(0) } }
}

async function main(): Promise<void> {
  const canvas = document.querySelector('canvas')!, errors: string[] = []
  const ground = surfaceMaterial({
    name: 'test ground',
    surface: `vec2 t = vWorld.xz / vec2(.2, .1); t.x += .5 * mod(floor(t.y), 2.); vec2 f = fract(t); float joint = smoothstep(.0, .06, min(f.x, 1. - f.x)) * smoothstep(0., .12, min(f.y, 1. - f.y));
      s.albedo = vec3(.33, .31, .28) * (.82 + .3 * sfHash(floor(t)) * smoothstep(.09, .02, sfPixel)) * (.8 + .35 * sfFbm(vWorld.xz * .7)) * mix(1., mix(.6, 1., joint), smoothstep(.06, .015, sfPixel));
      s.sunWarm = 11.; s.roughness = .9;`,
  })
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), ground.material)
  floor.customDepthMaterial = ground.depth
  let all!: Crowd, spent = 0, times = 0, load = { ms: 0, longest: 0, wall: 0 }
  const view = new GameView(async () => {
    const t = busy()
    all = await Crowd.load('./', { phone: q.has('phone'), ...(q.has('blocks') ? { blocks: q.get('blocks') === '1' } : {}) })
    load = t()
    const cars = q.has('car') ? await Vehicles.load('./') : null
    return {
      objects: cars ? [floor, all.object, cars.object] : [floor, all.object],
      update: (frame, camera, ppm) => { cars?.update(frame.traffic, camera, ppm, frame.time); const t = performance.now(); all.update(frame.crowd, camera, ppm); spent += performance.now() - t; times++ },
    }
  })
  view.still = true
  view.resize(innerWidth, innerHeight, num('dpr', 1))
  view.setQuality((q.get('quality') as 'high') ?? 'high')
  view.begin(canvas)
  // the game never asks the chip what is wrong with a shader, because that takes long
  view.renderer.debug.checkShaderErrors = true
  view.renderer.debug.onShaderError = (gl, program, vs, fs) => { errors.push(`${gl.getProgramInfoLog(program)}\n${gl.getShaderInfoLog(vs)}\n${gl.getShaderInfoLog(fs)}`) }
  await view.init(canvas, {} as CityData, () => {})
  await view.settled()
  view.renderer.setSize(Math.round(innerWidth * num('dpr', 1)), Math.round(innerHeight * num('dpr', 1)), false)
  const from = (num('from', 0) * Math.PI) / 180, down = (num('down', 45) * Math.PI) / 180, range = num('range', 1650), tall = innerHeight * num('dpr', 1)
  if (q.has('many')) many(num('many', 300), num('avatars', 4))
  else people(from)
  if (q.has('car')) await riders(q.get('car') as VehicleKind, from)
  const fov = (2 * Math.atan(tall / 2 / (num('px', 130) / 1.75) / range) * 180) / Math.PI, y = num('y', 0.85)
  const frame: FrameState = {
    time: 3, timeOfDay: (q.get('time') as TimeOfDay) ?? 'noon', crowd, traffic, events: [],
    camera: { position: [Math.sin(from) * Math.cos(down) * range, y + Math.sin(down) * range, Math.cos(from) * Math.cos(down) * range], target: [0, y, 0], fov, mode: (q.get('mode') as SensorMode) ?? 'day' },
    missile: { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, tgo: 0 }, laser: { on: false, x: 0, y: 0, z: 0 },
  }
  const gl = view.renderer.getContext(), px = new Uint8Array(4), look = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
  view.draw(frame, 0.016); look()
  spent = times = 0
  const t0 = performance.now(), n = num('n', 6)
  for (let i = 0; i < n; i++) { frame.time += 0.016; for (let k = 0; k < crowd.count; k++) crowd.phase[k]! += q.has('many') ? 0.016 : 0; view.draw(frame, 0.016) }
  look()
  const wall = performance.now() - t0
  Object.assign(window, { result: { ms: +(wall / n).toFixed(1), update: +(spent / times).toFixed(3), fov: +fov.toFixed(3), load, ...view.stats(), errors, gl: gl.getError() } })
}
main().catch((e: Error) => Object.assign(window, { result: { failed: e.stack } }))
