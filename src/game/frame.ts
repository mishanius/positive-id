import type { CrowdState, FrameState, SensorMode, TimeOfDay, TrafficState, Vec3 } from '../contracts.ts'
import { turn } from '../sim/math.ts'
import type { Simulation } from '../sim/simulation.ts'

const PEOPLE = 900, CARS = 4000

const crowdState = (n: number): CrowdState => ({
  count: 0, x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), heading: new Float32Array(n), clip: new Uint8Array(n), phase: new Float32Array(n),
  avatar: new Uint8Array(n), seed: new Float32Array(n), prop: new Uint8Array(n), visible: new Uint8Array(n), alive: new Uint8Array(n),
})
const trafficState = (n: number): TrafficState => ({
  count: 0, x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), heading: new Float32Array(n), kind: new Uint8Array(n), colour: new Uint32Array(n),
  speed: new Float32Array(n), steer: new Float32Array(n), roll: new Float32Array(n), heat: new Float32Array(n), braking: new Uint8Array(n), wrecked: new Uint8Array(n), door: new Float32Array(n).fill(-1),
})

/**
 * Turns the simulation into what the renderer draws. The simulation goes in steps of 1/60 s, the pictures come when the
 * screen wants them: each picture lies between the last two steps, so everything moves evenly at every rate.
 */
export class Frames {
  readonly state: FrameState = {
    time: 0, timeOfDay: 'morning', camera: { position: [0, 1300, 1500], target: [0, 0, 0], fov: 14, mode: 'day' }, crowd: crowdState(PEOPLE), traffic: trafficState(CARS),
    missile: { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, tgo: 0 }, laser: { on: false, x: 0, y: 0, z: 0 }, events: [],
  }
  // positions one step ago
  private px = new Float64Array(PEOPLE); private pz = new Float64Array(PEOPLE); private ph = new Float64Array(PEOPLE)
  private cx = new Float64Array(CARS); private cz = new Float64Array(CARS); private ch = new Float64Array(CARS)
  private eye: Vec3 = [0, 0, 0]; private aim: Vec3 = [0, 0, 0]; private fov = 14
  private shake = 0
  /** the car whose door can open */
  private door = 0
  /** parked cars are written once: there are many, and nothing about them changes but their warmth */
  private written: Simulation | null = null
  private at: Uint8Array = new Uint8Array(CARS)

  /** Before every step: keeps where everything is now. */
  keep(sim: Simulation): void {
    for (const p of sim.crowd.list) { this.px[p.id] = p.x; this.pz[p.id] = p.z; this.ph[p.id] = p.heading }
    for (const c of sim.traffic.cars) if (c.mode !== 'parked') { this.cx[c.id] = c.x; this.cz[c.id] = c.z; this.ch[c.id] = c.heading }
    const { position: a, target: b, fov } = sim.drone
    for (let i = 0; i < 3; i++) { this.eye[i] = a[i]; this.aim[i] = b[i] }
    this.fov = fov
  }

  /** The picture `share` of the way from the last step but one to the last. */
  fill(sim: Simulation, share: number, mode: SensorMode, light: TimeOfDay, dt: number): FrameState {
    const s = this.state, { crowd, traffic, camera } = s, k = share
    const people = sim.crowd.list, cars = sim.traffic.cars
    crowd.count = Math.min(people.length, PEOPLE)
    for (let i = 0; i < crowd.count; i++) {
      const p = people[i], dx = p.x - this.px[i], dz = p.z - this.pz[i], far = dx * dx + dz * dz > 4 // came out of a door
      crowd.x[i] = far ? p.x : this.px[i] + dx * k; crowd.y[i] = p.y; crowd.z[i] = far ? p.z : this.pz[i] + dz * k
      crowd.heading[i] = far ? p.heading : this.ph[i] + turn(this.ph[i], p.heading) * k
      crowd.clip[i] = p.clip; crowd.phase[i] = p.phase; crowd.avatar[i] = p.avatar; crowd.seed[i] = p.seed; crowd.prop[i] = p.prop
      crowd.visible[i] = p.visible ? 1 : 0; crowd.alive[i] = p.alive ? 1 : 0
    }
    traffic.count = Math.min(cars.length, CARS)
    if (this.written !== sim) { this.written = sim; this.at.fill(0) }
    for (let i = 0; i < traffic.count; i++) {
      const c = cars[i]
      if (c.mode === 'parked') { if (this.at[i]) { if (c.heat > 0) traffic.heat[i] = c.heat; continue } this.at[i] = 1 } else this.at[i] = 0
      const moves = c.mode === 'drive' || c.mode === 'move', dx = c.x - this.cx[i], dz = c.z - this.cz[i], near = moves && dx * dx + dz * dz < 9
      traffic.x[i] = near ? this.cx[i] + dx * k : c.x; traffic.y[i] = c.y; traffic.z[i] = near ? this.cz[i] + dz * k : c.z
      traffic.heading[i] = near ? this.ch[i] + turn(this.ch[i], c.heading) * k : c.heading
      traffic.kind[i] = c.kind; traffic.colour[i] = c.colour; traffic.speed[i] = c.speed; traffic.steer[i] = c.steer; traffic.roll[i] = c.roll
      traffic.heat[i] = c.heat; traffic.braking[i] = c.braking ? 1 : 0; traffic.wrecked[i] = c.mode === 'wreck' ? 1 : 0
    }
    traffic.door![this.door] = -1
    if (sim.chase) traffic.door![this.door = sim.chase.car.id] = sim.chase.open
    const { position: a, target: b, fov, height } = sim.drone, t = sim.time
    const cut = Math.hypot(b[0] - this.aim[0], b[1] - this.aim[1], b[2] - this.aim[2]) > 200 ? 1 : k
    for (let i = 0; i < 3; i++) { camera.position[i] = this.eye[i] + (a[i] - this.eye[i]) * cut; camera.target[i] = this.aim[i] + (b[i] - this.aim[i]) * cut }
    camera.fov = this.fov + (fov - this.fov) * cut
    // a stabilised camera is almost still; the own hit shakes it for a moment
    this.shake *= Math.exp(-dt * 5)
    const drift = height * 0.0007, hit = height * 0.009 * this.shake
    camera.target[0] += drift * Math.sin(t * 1.3) + hit * Math.sin(t * 61); camera.target[2] += drift * Math.sin(t * 1.7 + 2) + hit * Math.sin(t * 53 + 1)
    camera.mode = mode
    s.time = t - (1 - k) / 60; s.timeOfDay = light
    const m = sim.missile
    s.missile.active = m.active; s.missile.tgo = m.tgo + (1 - k) / 60
    const late = (1 - k) / 60
    s.missile.x = m.position[0] - m.velocity[0] * late; s.missile.y = m.position[1] - m.velocity[1] * late; s.missile.z = m.position[2] - m.velocity[2] * late
    s.missile.vx = m.velocity[0]; s.missile.vy = m.velocity[1]; s.missile.vz = m.velocity[2]
    s.laser.on = m.active; s.laser.x = sim.spot[0]; s.laser.y = sim.spot[1]; s.laser.z = sim.spot[2]
    s.events = sim.events
    for (const e of sim.events) if (e.type === 'impact') this.shake = 1
    return s
  }
}
