/**
 * What the ground remembers of the sun. A map for each hour says how long every spot was lit during the last ninety minutes, so the thermal
 * camera sees wide, soft, cool shapes behind houses and trees, but no cool shadow that walks along with a man. The maps are files
 * (public/world/warm, made by dev/bake.ts). Until one has arrived, the ground shows the shade of this moment.
 */
import * as THREE from 'three'
import type { TimeOfDay } from '../contracts.ts'
import { shared } from './surface.ts'

export class Warmth {
  private now: TimeOfDay | null = null
  private map: THREE.Texture | null = null

  /** `half`: half the side of the maps in metres; `size`: dots along one side that this machine can afford */
  constructor(private readonly base: string, private readonly half: number, private readonly size: number) {}

  /** call it with every picture */
  show(time: TimeOfDay): void {
    if (time === this.now) return
    this.now = time
    shared.sfWarmHalf.value = 0
    // at night there is nothing to remember
    if (time !== 'night') void this.load(time)
  }

  private async load(time: TimeOfDay): Promise<void> {
    try {
      const file = await fetch(`${this.base}world/warm/${time}.webp`)
      if (!file.ok) return
      const picture = await createImageBitmap(await file.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: this.size, resizeHeight: this.size })
      if (this.now !== time) { picture.close(); return }
      const map = new THREE.Texture(picture)
      map.format = THREE.RedFormat; map.minFilter = map.magFilter = THREE.LinearFilter; map.generateMipmaps = false; map.flipY = false; map.unpackAlignment = 1; map.needsUpdate = true
      map.onUpdate = () => { picture.close() }
      this.map?.dispose()
      this.map = map
      shared.sfWarm.value = map; shared.sfWarmHalf.value = this.half
    } catch { /* then it stays the shade of this moment */ }
  }

  /** the chip has lost its memory: fetch the map again */
  forget(): void { this.now = null }
}
