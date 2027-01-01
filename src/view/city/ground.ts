/** The ground in the page: what tools/city has finished goes to the chip here, and pages.ts paints what is seen of it. */
import * as THREE from 'three'
import { HALF, LAYER } from './layers.ts'
import { kerbs, lineTable, type Lines } from './lines.ts'
import { forget } from './mesh.ts'
import type { Pages } from './pages.ts'
import { Pieces, type Range } from './pieces.ts'
import type { Sections } from './sections.ts'
import type { Skins } from './skins.ts'
import { forgetTexture } from './textures.ts'

/** something short that a picture has time for */
export type Job = (r: THREE.WebGLRenderer) => void

export class Ground {
  readonly object = new THREE.Group()
  readonly pages: Pages
  private readonly skins: Skins
  /** the fine land with its kerb stones; the centre comes first, the ring later */
  private readonly close: Pieces[] = []
  private readonly plain: Pieces
  /** what the pages are painted with, one after the other and without depth: each by itself, so that nobody's drawing order can turn them round */
  private readonly paint: { land: Pieces[]; lying: Pieces[]; stones: Pieces[] } = { land: [], lying: [], stones: [] }
  private wide = true
  /** everything that the pages of the centre are painted with is here; and that of the ring, so that nothing has to stand in for it */
  fine = false
  all = false

  constructor(skins: Skins, first: Sections) {
    this.skins = skins; this.pages = skins.pages
    const geometry = forget(first.geometry('plain'))
    this.plain = new Pieces(geometry, [{ start: 0, count: geometry.getIndex()!.count, x: 0, y: 0, z: 0, r: 1e6 }], skins.pages.material, false)
    // what hides it is drawn first: then no dot of the ground is worked out for nothing
    this.plain.renderOrder = 2
    this.object.add(this.plain); this.object.matrixAutoUpdate = false
    this.pages.draw = (r, eye, fine) => {
      for (const mesh of [...this.paint.land, ...(fine ? [...this.paint.lying, ...this.paint.stones] : [])]) {
        const worn = mesh.material
        mesh.visible = true; mesh.material = skins.bake
        r.render(mesh, eye)
        mesh.material = worn
      }
      this.show()
    }
  }

  /** from far away the kerbs and the many small pieces are replaced by a few large ones; the pages carry all that can be seen */
  setWide(wide: boolean): void { this.wide = wide; this.show() }
  private show(): void {
    this.plain.visible = this.wide || !this.all
    for (const m of this.close) m.visible = !this.wide
    for (const m of this.paint.lying) m.visible = false
  }

  /** how the real ground differs from the painted one, spot by spot, and how much of it scrub covers: `which` 0 near, 1 around it. An old file has none */
  private tint(s: Sections, which: 0 | 1): Job {
    return (r) => {
      const at = s.head.numbers.tint
      if (!at) return
      const [x, z, cell, n] = at as [number, number, number, number], from = s.get<Uint8Array>('tint'), scrub = s.head.lists.scrub ? s.get<Uint8Array>('scrub') : null, data = new Uint8Array(n * n * 4).fill(255), t = new THREE.DataTexture(data, n, n), u = which ? this.skins.maps.cTintFar : this.skins.maps.cTint
      for (let i = 0; i < n * n; i++) { for (let k = 0; k < 3; k++) data[i * 4 + k] = from[i * 3 + k]!; if (scrub) data[i * 4 + 3] = scrub[i]! }
      t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; forgetTexture(t); r.initTexture(t); (u.value as THREE.Texture).dispose(); u.value = t
      ;(this.skins.maps.cTintAt.value as THREE.Vector4[])[which]!.set(x, z, 1 / (cell * n), 0)
    }
  }

  /** the centre from near by */
  centre(s: Sections): Job[] {
    const { maps } = this.skins, set = (u: THREE.IUniform, t: THREE.Texture, r: THREE.WebGLRenderer): void => { forgetTexture(t); r.initTexture(t); (u.value as THREE.Texture).dispose(); u.value = t }
    let lines!: Lines
    return [
      (r) => {
        // numbers of 16 bits, as red and green
        const data = s.get<Uint16Array>('nearest'), n = Math.sqrt(data.length / 3), t = new THREE.DataTexture(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), n, 3 * n, THREE.RGFormat)
        t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true
        set(maps.cNear, t, r); (maps.cMap.value as THREE.Vector4).set(-HALF, -HALF, 1 / (2 * HALF), n)
      },
      (r) => {
        lines = { points: s.get('lines.points'), runs: s.get('lines.runs'), kinds: s.get('lines.kinds'), sets: s.head.numbers['lines.sets']! }
        set(maps.cLine, lineTable(lines), r); (maps.cShore.value as Float32Array).set(s.head.numbers.shore!)
      },
      (r) => {
        const data = s.get<Uint8Array>('zone'), n = Math.sqrt(data.length / 4), t = new THREE.DataTexture(data, n, n)
        t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true
        set(maps.cZone, t, r)
      },
      this.tint(s, 0),
      () => this.add('land', s.pieces('land', this.pages.material, false)),
      () => this.add('lying', marks(s, this.skins)),
      () => { const k = kerbs(lines); this.add('stones', new Pieces(k.geometry, k.ranges, this.pages.material, true)); this.fine = true },
    ]
  }

  /** the land around the centre */
  ring(s: Sections): Job[] {
    return [
      (r) => {
        const data = s.get<Uint8Array>('belt'), n = Math.sqrt(data.length / 4), t = new THREE.DataTexture(data, n, n), u = this.skins.maps.cBelt
        t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true
        forgetTexture(t); r.initTexture(t); (u.value as THREE.Texture).dispose(); u.value = t
      },
      this.tint(s, 1),
      () => this.add('lying', marks(s, this.skins)),
      () => { this.add('land', s.pieces('land', this.pages.material, false)); this.all = true },
    ]
  }

  private add(what: 'land' | 'lying' | 'stones', mesh: Pieces): void {
    forget(mesh.geometry); mesh.renderOrder = 2; this.paint[what].push(mesh)
    if (what !== 'lying') this.close.push(mesh)
    this.object.add(mesh); this.show()
  }
}

/** The rectangles that lie on the ground, or are painted on it: the file has their middle, direction and size, the shader wants four corners. */
function marks(s: Sections, skins: Skins): Pieces {
  const where = s.get<Float32Array>('marks.where'), turn = s.get<Uint16Array>('marks.turn'), size = s.get<Uint16Array>('marks.size'), what = s.get<Uint8Array>('marks.what'), seeds = s.get<Uint16Array>('marks.seed'), n = what.length
  const position = new Float32Array(n * 12), uv = new Float32Array(n * 8), color = new Uint8Array(n * 16), mat = new Uint8Array(n * 16), index = new Uint32Array(n * 6)
  for (let i = 0; i < n; i++) {
    const a = (turn[i]! / 65536) * 2 * Math.PI, x = where[i * 2]!, z = where[i * 2 + 1]!, sx = Math.sin(a), sz = Math.cos(a), l = size[i * 2]!, b = size[i * 2 + 1]!, layer = what[i]! >> 4, seed = seeds[i]!
    for (let k = 0; k < 4; k++) {
      const v = i * 4 + k, u = (k === 1 || k === 2 ? l : -l) / 1000, t = (k > 1 ? b : -b) / 1000
      position[v * 3] = x + sx * u + sz * t; position[v * 3 + 1] = layer === LAYER.asphalt || layer === LAYER.parking ? 0 : 0.14; position[v * 3 + 2] = z + sz * u - sx * t
      uv[v * 2] = u; uv[v * 2 + 1] = t
      // half its length and width in mm
      color[v * 4] = l >> 8; color[v * 4 + 1] = l; color[v * 4 + 2] = b >> 8; color[v * 4 + 3] = b
      mat[v * 4] = layer; mat[v * 4 + 1] = what[i]! & 15; mat[v * 4 + 2] = seed; mat[v * 4 + 3] = seed >> 8
    }
    const v = i * 4, q = i * 6; index[q] = v; index[q + 1] = v + 1; index[q + 2] = v + 2; index[q + 3] = v; index[q + 4] = v + 2; index[q + 5] = v + 3
  }
  const g = new THREE.BufferGeometry(), ranges: Range[] = s.ranges('marks').map((r) => ({ ...r, start: r.start * 6, count: r.count * 6 }))
  g.setAttribute('position', new THREE.BufferAttribute(position, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(color, 4, true)); g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4))
  g.setIndex(new THREE.BufferAttribute(index, 1))
  return new Pieces(g, ranges, { material: skins.bake, depth: skins.bake }, false)
}
