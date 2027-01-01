/**
 * The hours of the day. What the light of each is like was worked out at home (dev/bake-sky.ts) and lies in public/sky, 44 KB an hour: the colour of
 * the sun, the sky that is mirrored in windows and cars, the light in the shade, and the veil between the camera and the ground.
 */
import * as THREE from 'three'
import type { TimeOfDay } from '../contracts.ts'
import { shared } from './surface.ts'

interface Hour {
  /** height over the horizon and direction (from north over east), in degrees; at night it is the moon */
  height: number; azimuth: number
  /** dust and moisture between the ground and space: 0.1 washed clean, 0.3 a humid coast */
  haze: number
  /** share of the sky with small clouds */
  clouds: number
  /** share of the ground in the shade of clouds */
  clouded: number
  /** thickness of the air at the ground in 1/m, share of it that thermal feels */
  air: number; thermalAir: number
  /** light that the air itself throws towards the camera, as real pictures from the air show it on dark things 0.4 to 4 km away; without it the one in the file is taken */
  veil?: [number, number, number]
  /** thermal: the sun's warming now, what is kept of the day, the sky in °C against the air */
  warm: number; kept: number; sky: number
  night: number
  /** the day camera: how far its exposure can go, and how much of the light's colour it takes away */
  gain: [number, number]; white: number
  /** how bright the middle of the picture shall be: an evening is not a noon with less light */
  key: number
  /** exposure in stops and black level of a usual wide picture: what the day camera starts with, before it has measured anything */
  start: [number, number]
  /** lamps behind windows: how bright against the light of the hour (1 at night), and the share that is on */
  lamps?: [bright: number, share: number]
  /** what the sun and the light in the shade are multiplied with after they have been worked out */
  sun?: [number, number, number]; shade?: [number, number, number]
}

export const HOURS: Record<TimeOfDay, Hour> = {
  morning: { height: 19, azimuth: 121, haze: 0.07, clouds: 0.15, clouded: 0.25, air: 1.05e-4, veil: [0.055, 0.082, 0.112], thermalAir: 0.68, warm: 0.2, kept: 0.1, sky: -42, night: 0, gain: [0.5, 5.8], white: 0.45, key: 0.176, start: [2.15, 0] },
  noon: { height: 52, azimuth: 188, haze: 0.12, clouds: 0.25, clouded: 0.3, air: 1.16e-4, veil: [0.063, 0.106, 0.174], thermalAir: 0.56, warm: 0.36, kept: 0, sky: -38, night: 0, gain: [0.45, 2.5], white: 0.97, key: 0.185, start: [0.7, 0] },
  afternoon: { height: 30, azimuth: 238, haze: 0.1, clouds: 0.3, clouded: 0.35, air: 1.2e-4, veil: [0.06, 0.094, 0.142], thermalAir: 0.63, warm: 0.42, kept: 0.08, sky: -38, night: 0, gain: [0.45, 3.45], white: 0.6, key: 0.185, start: [1.55, 0] },
  dusk: { height: 8, azimuth: 256, haze: 0.1, clouds: 0.35, clouded: 0, air: 1.05e-4, veil: [0.055, 0.068, 0.095], thermalAir: 0.68, warm: 0.08, kept: 0.45, sky: -41, night: 0.45, gain: [1, 14], white: 0.25, key: 0.085, start: [2.25, 0.007], lamps: [13, 0.5], sun: [2.1, 1.75, 1.35], shade: [0.34, 0.51, 0.86] },
  night: { height: 40, azimuth: 146, haze: 0.16, clouds: 0.1, clouded: 0, air: 6.0e-5, thermalAir: 0.8, warm: 0, kept: 0.7, sky: -45, night: 1, gain: [8, 26], white: 0.3, key: 0.2, start: [4.7, 0], lamps: [1, 1] },
  dust: { height: 40, azimuth: 212, haze: 1.5, clouds: 0, clouded: 0, air: 7.5e-4, thermalAir: 0.3, warm: 0.18, kept: 0.2, sky: -14, night: 0, gain: [0.6, 2.4], white: 0.55, key: 0.24, start: [0.75, 0.17] },
}

const tint = new THREE.Vector3()

/** size of the largest picture in the file, and how many numbers stand before it: nine colours of light, sun, veil, white */
export const SKY = { width: 128, height: 64 }, NUMBERS = 36

export class Sky {
  hour: Hour = HOURS.noon
  /** the sky low over the horizon: what is seen behind the last thing of the city */
  readonly horizon = new THREE.Vector3()
  /** what the day camera multiplies its picture with, so that white things look nearly white */
  readonly white = new THREE.Vector3(1, 1, 1)
  /** the hour whose light is in the picture now */
  now: TimeOfDay | null = null
  private readonly files = new Map<TimeOfDay, Promise<void>>()
  private readonly here = new Map<TimeOfDay, ArrayBuffer>()

  constructor(private readonly base: string) {}

  /** fetches the light of an hour before it is needed */
  load(time: TimeOfDay): Promise<void> {
    let file = this.files.get(time)
    if (!file) this.files.set(time, (file = fetch(`${this.base}sky/${time}.bin`).then(async (r) => { if (r.ok) this.here.set(time, await r.arrayBuffer()) }).catch(() => {})))
    return file
  }

  /** the other hours, while the menu stands: a mission then begins in its own light at once */
  async rest(): Promise<void> { for (const h of Object.keys(HOURS) as TimeOfDay[]) await this.load(h) }

  /** the chip has lost its memory (a phone may do that to a page in the background): give it the pictures again */
  forget(): void { this.now = null }

  /** call it with every picture; the light changes as soon as its file is there */
  set(time: TimeOfDay): void {
    if (time === this.now) return
    const file = this.here.get(time)
    if (file) this.use(time, file); else void this.load(time)
  }

  private use(time: TimeOfDay, file: ArrayBuffer): void {
    this.now = time
    const h = (this.hour = HOURS[time]), n = new Float32Array(file, 0, NUMBERS), e = THREE.MathUtils.degToRad(h.height), a = THREE.MathUtils.degToRad(h.azimuth)
    shared.sfSunDir.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e))
    shared.sfSh.value.forEach((v, i) => { v.fromArray(n, i * 3); if (h.shade) v.multiply(tint.fromArray(h.shade)) })
    shared.sfSunColor.value.fromArray(n, 27); if (h.sun) shared.sfSunColor.value.multiply(tint.fromArray(h.sun))
    this.horizon.fromArray(n, 30); shared.sfAirColor.value.fromArray(h.veil ?? n, h.veil ? 0 : 30); this.white.fromArray(n, 33)
    const levels: { data: Uint32Array; width: number; height: number }[] = []
    for (let w = SKY.width, hh = SKY.height, at = NUMBERS * 4; ; w = Math.max(1, w >> 1), hh = Math.max(1, hh >> 1)) {
      levels.push({ data: new Uint32Array(file, at, w * hh), width: w, height: hh }); at += w * hh * 4
      if (w === 1 && hh === 1) break
    }
    const map = new THREE.DataTexture(levels[0]!.data, SKY.width, SKY.height, THREE.RGBFormat, THREE.UnsignedInt5999Type)
    map.mipmaps = levels as unknown as typeof map.mipmaps
    map.wrapS = THREE.RepeatWrapping; map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = false; map.needsUpdate = true
    shared.sfSky.value?.dispose()
    shared.sfSky.value = map
    shared.sfSkyLod.value = 4.5
    shared.sfNight.value = h.night; shared.sfLamps.value.set(...(h.lamps ?? [0, 0]))
    shared.sfHeat.value.set(h.warm, h.kept, h.sky, 0.24)
    shared.sfClouds.value.x = h.clouded
    shared.sfAir.value.set(h.air, time === 'dust' ? 1800 : 1200, h.thermalAir, time === 'dust' ? 0.5 : 0.7)
  }
}
