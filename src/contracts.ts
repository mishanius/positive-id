/**
 * The agreed interfaces between the parts of the game. Every module builds against this file and nothing else.
 *
 * World axes, in metres: +x east, +y up, +z south. The origin is the centre of the playable square, at street level.
 * A heading h turns a model that faces +z: heading 0 looks south, and h = Math.atan2(dx, dz).
 * Time is in seconds. Angles are in radians unless the name says otherwise.
 */

// ---------------------------------------------------------------------------------------------- basics

export type Vec3 = [x: number, y: number, z: number]

/** Day TV camera, thermal with hot things white, thermal with hot things black. */
export type SensorMode = 'day' | 'whot' | 'bhot'

export type TimeOfDay = 'morning' | 'noon' | 'afternoon' | 'dusk' | 'night' | 'dust'

// ---------------------------------------------------------------------------------------------- public/world/city.json

/** Everything static about the city. Made offline by tools/world from OpenStreetMap. Short keys: the file is large. */
export interface CityData {
  origin: { lat: number; lon: number }
  /** half side of the playable square in metres; people, traffic and targets stay inside it */
  half: number
  /** the camera may look this far from the middle, in metres; between `half` and `reach` the city is simpler, but lively and complete */
  reach?: number
  /** which build of the map this is, 12 characters */
  stamp?: string
  buildings: Building[]
  /** x, z, index into `species`, scale (real width of the crown / width of the model), turn, colour of the crown in the sun as 0xRRGGBB, 0 when unknown */
  trees: [number, number, number, number, number, number?][]
  species: string[]
  /** name of a model, x, z, heading, and the height of its foot where it does not stand on the ground (boats on the water, crowns on towers) */
  props: [string, number, number, number, number?][]
  /** parking bays: x, z, heading; with a fourth number 1 a bus stands there, always */
  parking: [number, number, number, number?][]
  /** plain words for places (never real names): text, x, z, radius in metres */
  names?: [string, number, number, number][]
  lanes: Lane[]
  walks: { nodes: [number, number][]; /** node a, node b, kind */ edges: [number, number, WalkKind][] }
  areas: Area[]
  /** doors people can go in and out of: x, z, heading out of the door, index into buildings */
  entrances: [number, number, number, number][]
  curbs: { p: number[]; c: 'grey' | 'redwhite' | 'bluewhite' | 'blackwhite' }[]
  /** painted marks: kind, x, z, heading, length, width */
  marks: [MarkKind, number, number, number, number, number][]
  /** the sea and the lakes as flat triangles (x, y, z of the corners; looking up), from centre.bin */
  water?: { sea: { position: Float32Array; index: Uint32Array }; lakes: { position: Float32Array; index: Uint32Array } }
  /** ground meshes inside ground.bin: positions are x, y, z as float32, then uint32 indices; byte offsets */
  ground: { layer: GroundLayer; vertices: number; vertexByte: number; indices: number; indexByte: number }[]
}

export interface Building {
  /** outline x0, z0, x1, z1 … seen from above, counter-clockwise in (x, -z), not closed */
  p: number[]
  /** height of the roof in metres */
  h: number
  floors: number
  kind: 'tower' | 'slab' | 'villa' | 'public' | 'commercial' | 'industrial' | 'kiosk'
  /** 0..7: wall colour family, see docs/design.md */
  colour: number
  roof: 'flat' | 'tiled'
  /** 0..1, for every random choice about this building */
  seed: number
  /** true inside the playable square plus a margin: full detail; false: scenery out to the horizon */
  near: boolean
  /** a landmark model of its own draws this house; here it is only the walls that stop people and missiles */
  own?: boolean
}

export interface Lane {
  /** centre line x0, z0, x1, z1 … in driving direction (traffic keeps right) */
  p: number[]
  width: number
  /** metres per second */
  speed: number
  /** lanes a car can go on to at the end of this one */
  next: number[]
  kind: 'lane' | 'turn' | 'roundabout'
  /** lanes whose cars go first where this one enters */
  yield?: number[]
}

/** 0 pavement, 1 zebra crossing, 2 path through a park or a yard, 3 promenade */
export type WalkKind = 0 | 1 | 2 | 3

export interface Area {
  kind: 'park' | 'plaza' | 'beach' | 'playground' | 'court' | 'schoolyard' | 'parking' | 'market'
  p: number[]
  /** the surface of a sports ground as measured, 0xRRGGBB; only for kind 'court', missing where nobody has looked */
  colour?: number
}

export type GroundLayer =
  | 'asphalt' | 'parking' | 'pavement' | 'plaza' | 'path' | 'grass' | 'soil' | 'sand' | 'court' | 'playground' | 'water'

/** 0 lane dash, 1 solid line, 2 stop line, 3 zebra bar, 4 arrow ahead, 5 parking line, 6 give-way triangles,
 *  7 a field of red-brown paint under the bars of a zebra crossing (length along the road, width across it), listed before its bars */
export type MarkKind = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7

// ---------------------------------------------------------------------------------------------- public/people

/** What the clips are called, in the order of the numbers in CrowdState.clip. */
export const CLIPS = [
  'idle', 'idle2', 'walk', 'walk2', 'run', 'talk', 'phone', 'sit',
  'walkRifle', 'idleRifle', 'runRifle', 'aimRifle', 'walkShoulder', 'walkUmbrella', 'standBed', 'leanWindow', 'fall', 'lie',
  'idleShift', 'idlePockets', 'idleFolded', 'talkHands', 'listen', 'walkOld', 'hurry', 'enterCar', 'leaveCar',
  'sprint', 'check', 'peekLeft', 'peekRight', 'waitWall',
] as const
export type Clip = (typeof CLIPS)[number]

/** What a person carries, in the order of the numbers in CrowdState.prop. Everything from `umbrella` on is harmless. */
export const CARRIED = [
  'none', 'rifle', 'launcher', 'machinegun',
  'umbrella', 'umbrellaClosed', 'guitarCase', 'broom', 'surfboard', 'tube', 'beachChair', 'shoppingBags', 'backpack',
  'longBag', 'rifleBag', 'rifleCoat', 'rifleLeg',
] as const
export type Carried = (typeof CARRIED)[number]
export const isWeapon = (carried: number): boolean => (carried >= 1 && carried <= 3) || carried > CARRIED.indexOf('longBag')

/**
 * public/people/people.json. The movements are baked: a row of people.bin is one moment, eight bytes of it (two 32 bit numbers)
 * the turn and the place of one bone. Only the moments that a movement needs are kept, once for all women and once for all
 * men; the chip blends between two of them (tools/people/moves.py). A clip lasts `frames / fps` seconds.
 */
export interface PeopleData {
  fps: number
  bones: number
  clips: Record<Clip, { start: number; frames: number; loop: boolean; /** ground speed the feet match, m/s */ speed: number }>
  avatars: {
    id: string
    gender: 'f' | 'm'
    /** glb with meshes lod0, lod1, lod2 (POSITION, NORMAL, TEXCOORD_0, JOINTS_0, WEIGHTS_0) */
    file: string
    /** colour in rgb; alpha: 1 bare skin, 0.5 hair, 0 clothes (clothes can be tinted and are cooler in thermal) */
    texture: string
    normal?: string
    /** first row of this avatar's frames in the animation texture */
    row: number
    /** may appear as an armed man */
    armed: boolean
  }[]
  texture: { file: string; width: number; height: number }
  /** bone numbers things are attached to */
  sockets: { handR: number; handL: number; back: number; head: number }
  /** each carried thing: glb, the bone it hangs on, its offset (position, quaternion) per clip, `*` for all others */
  carried: Partial<Record<Carried, { file: string; socket: 'handR' | 'handL' | 'back'; pose: Record<string, number[]> }>>
}

// ---------------------------------------------------------------------------------------------- public/vehicles

export const VEHICLES = ['hatchback', 'sedan', 'suv', 'van', 'pickup', 'taxi', 'bus', 'truck', 'scooter'] as const
export type VehicleKind = (typeof VEHICLES)[number]

/** public/vehicles/vehicles.json. Models face +z, stand on y = 0, centred, in true size. */
export interface VehiclesData {
  kinds: Record<VehicleKind, {
    file: string
    length: number; width: number; height: number
    /** the wheels turn about x. Meshes and pictures are the renderer's own affair: finished buffers and blocks, see src/view/objects/vehicles.ts */
    wheels: { x: number; y: number; z: number; radius: number; steer: boolean }[]
    /** where people can be: seats behind glass, the bed of a pickup, a window to lean out of */
    places: { kind: 'seat' | 'bed' | 'window'; x: number; y: number; z: number; heading: number }[]
  }>
}

// ---------------------------------------------------------------------------------------------- simulation → renderer

/** Every person, one slot each. The simulation writes, the renderer reads. All arrays have the same capacity. */
export interface CrowdState {
  count: number
  x: Float32Array; y: Float32Array; z: Float32Array
  heading: Float32Array
  clip: Uint8Array
  /** seconds into the clip; the simulation advances it, so walking speed and feet agree */
  phase: Float32Array
  avatar: Uint8Array
  /** 0..1: clothes tint, size and body heat */
  seed: Float32Array
  prop: Uint8Array
  /** 0: inside a building or behind glass */
  visible: Uint8Array
  /** 1 alive, 0 dead (lies still and cools down) */
  alive: Uint8Array
}

export interface TrafficState {
  count: number
  x: Float32Array; y: Float32Array; z: Float32Array
  heading: Float32Array
  kind: Uint8Array
  /** packed 0xrrggbb */
  colour: Uint32Array
  speed: Float32Array
  /** turn of the front wheels, and how far all wheels have rolled, in radians */
  steer: Float32Array; roll: Float32Array
  /** 0 cold (parked for hours) .. 1 (engine at work): bonnet, exhaust and tyres in thermal */
  heat: Float32Array
  braking: Uint8Array
  /** 0 whole, 1 burning wreck */
  wrecked: Uint8Array
  /** the car of the chase: how far its left front door is open, 0 to 1; -1: an ordinary car. Missing: all are ordinary */
  door?: Float32Array
}

export interface CameraState {
  position: Vec3
  /** the point under the cross */
  target: Vec3
  /** vertical field of view in degrees, 0.45 .. 36 */
  fov: number
  mode: SensorMode
}

export interface MissileState { active: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; /** seconds to impact */ tgo: number }

export interface LaserState { on: boolean; x: number; y: number; z: number }

export type GameEvent =
  | { type: 'launch' }
  | { type: 'impact'; x: number; y: number; z: number; /** outward normal of what was hit */ nx: number; ny: number; nz: number; surface: 'ground' | 'building' | 'vehicle' }
  | { type: 'wreck'; vehicle: number }
  | { type: 'death'; person: number; armed: boolean }

/** Everything the renderer needs for one picture. */
export interface FrameState {
  time: number
  timeOfDay: TimeOfDay
  camera: CameraState
  crowd: CrowdState
  traffic: TrafficState
  missile: MissileState
  laser: LaserState
  /** since the previous frame */
  events: GameEvent[]
}

export type Quality = 'high' | 'medium' | 'low'

export interface View {
  /** loads everything it draws; progress 0..1. The city may still be on its way: the chip and the shaders start without it. Asks for files with fetch, which answers from the pack */
  init(canvas: HTMLCanvasElement, city: CityData | Promise<CityData>, onProgress: (p: number) => void): Promise<void>
  resize(width: number, height: number, dpr: number): void
  setQuality(q: Quality): void
  draw(frame: FrameState, dt: number): void
  stats(): { drawCalls: number; triangles: number; width: number; height: number; quality: Quality }
}

// ---------------------------------------------------------------------------------------------- questions about the world

export interface Hit { distance: number; kind: 'none' | 'ground' | 'building' | 'tree'; index: number; normal: Vec3 }

/** Pure geometry on CityData; the simulation, the tracker and the laser use it. No GPU. */
export interface WorldQuery {
  /** first thing along the ray; `direction` has length 1. Trees stop sight, not a missile: `trees: false` leaves them out */
  raycast(origin: Vec3, direction: Vec3, max: number, options?: { trees?: boolean }): Hit
  /** is there anything between the two points */
  blocked(a: Vec3, b: Vec3, options?: { trees?: boolean }): boolean
  insideBuilding(x: number, z: number): number // index, or -1
}

// ---------------------------------------------------------------------------------------------- game → HUD

export interface HudState {
  /** `waits`: the clock stands, because nobody has touched anything yet (eight seconds at most); `tip`: this level is the first that needs this advice */
  mission: { number: number; name: string; brief: string; timeLeft: number; waits?: boolean; tip?: 'radio' | 'warm'; voice?: Greeting }
  phase: 'menu' | 'brief' | 'playing' | 'paused' | 'won' | 'lost'
  /** all levels and what has been reached in them, filled while the game is paused or a level is over; `clock`: minutes of the day */
  levels?: LevelState[]
  /** somebody is locked, and a house will hide him before a missile fired now comes down: better wait */
  hides?: true
  /** something happens that one tells a friend about, for about a second: the bus has left and one has stayed; another car just like his drives beside him */
  moment?: 'bus' | 'twins'
  /** the stage in the middle of a level: a wanted man, his car, and the order to stop it; missing when there is none */
  chase?: ChaseState
  lostBecause?: 'unarmed' | 'fuel' | 'missiles'
  mode: SensorMode
  zoom: number
  fov: number
  /** true while the cross rests on an armed person at a zoom where the weapon can be seen; the radio confirms it once */
  confirmed?: boolean
  lock: { state: 'off' | 'locked' | 'blocked' | 'lost'; /** on screen, 0..1 from the top left */ x: number; y: number; w: number; h: number; /** seconds the view has been blocked */ blockedFor: number }
  /**
   * While something is locked: the circle on the ground in which the blast kills, as an ellipse on the screen (its middle and its whole width and
   * height, 0..1 from the top left), and how many unarmed people are in it or one step away.
   */
  danger?: { x: number; y: number; w: number; h: number; unarmed: number }
  /** a missile flies, and somebody unarmed will be in the circle: there is still time to move the laser away */
  steer?: boolean
  /** the laser has been moved away to save somebody, until the next shot */
  steered?: boolean
  /** the camera has looked into a marked area for a while, and no armed man is in sight: he is behind a house or a tree */
  nobody?: boolean
  laser: { on: boolean; blocked: boolean }
  missiles: { left: number; total: number; inFlight: boolean; tgo: number }
  armed: { left: number; total: number }
  unarmedKilled: number
  /** the rule of the game: more than this many ends the mission */
  unarmedLimit: 3
  drone: { altitude: number; heading: number; speed: number }
  sight: { azimuth: number; depression: number; range: number; lat: number; lon: number }
  /**
   * Areas on the small map in which armed people are thought to be: a circle each, round about and never exact. `x`, `z` is the middle of
   * the circle, not the place of a person; `fresh` 1 right after a new report, falling to 0.
   */
  hints?: { x: number; z: number; r: number; fresh: number }[]
  /** the ground the camera sees, four corners x, z, for the small map */
  footprint: number[]
  messages: { text: string; tone: 'info' | 'good' | 'warn' | 'bad'; age: number }[]
  result?: {
    shots: number; hits: number; armedKilled: number; unarmedKilled: number; seconds: number; score: number; grade: 'S' | 'A' | 'B' | 'C' | 'D'
    /** won, nobody unarmed hurt, in time, and the wanted man stopped (only in levels that have one) */
    stars: { won: boolean; clean: boolean; fast: boolean; chase?: boolean }
    /** the level that follows; missing after a loss and after the last one */
    next?: { number: number; name: string }
    /** how many waves were held, only in the endless watch */
    waves?: number
  }
}

/** what the radio says at the start of a level: the new thing in it */
export type Greeting = 'start1' | 'start2' | 'start3' | 'start4' | 'start5' | 'start6' | 'crowd' | 'coat' | 'run' | 'doors' | 'pairs' | 'little' | 'few' | 'ready' | 'orders' | 'final' | 'silence'

export interface LevelState { number: number; name: string; place: string; light: TimeOfDay; clock: number; won: boolean; open: boolean; stars: number; of: number }

export interface ChaseState {
  phase: 'alert' | 'door' | 'car' | 'lost' | 'approved' | 'stopped' | 'away'
  /** the door, later the place of the last report */
  x: number; z: number
  /** seconds of the bar that runs out: until he comes out, or until he is out of town */
  left: number; of: number
  /** from the cross to the point */
  metres: number
  /** the door in 'alert', then the marked man, on the screen: 0..1 from the top left; missing when it is not in the picture, and when he is not marked any more */
  mark?: { x: number; y: number; w: number; h: number }
  /** how much of the order is there, 0..1; and whether the car is inside the ring now: its radius as a share of the height of the picture, smaller in later levels */
  follow: number; near: boolean; ring?: number
  /** what the radio has told: "WHITE VAN", "GOING NORTH, TOWARDS THE LAKE" */
  car?: string; report?: string
}

// ---------------------------------------------------------------------------------------------- for tests: window.__pid (only with ?debug=1)

export interface DebugApi {
  ready: Promise<void>
  /** start mission n (1..), with a seed: the same seed gives the same people and cars */
  start(mission: number, seed?: number): void
  /** stop the clock; the picture only changes through step() and look() */
  freeze(): void
  step(seconds: number): void
  look(o: Partial<{ x: number; z: number; fov: number; mode: SensorMode; azimuth: number; depression: number; range: number; timeOfDay: TimeOfDay }>): void
  /** where things are: 'armed', 'unarmed', 'armedVehicle', 'vehicle', 'parked' */
  find(what: string): { id: number; x: number; y: number; z: number }[]
  lock(): void
  fire(): void
  state(): HudState
  stats(): ReturnType<View['stats']> & { fps: number }
  /** draws one finished picture at full quality and resolves when it is on the canvas */
  picture(): Promise<void>
}
