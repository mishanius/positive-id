import type { Building, CityData, Lane, WalkKind } from '../src/contracts.ts'

/**
 * A small made-up city for the tests: three by three streets, junctions with every turn, zebra crossings, pavements, doors,
 * parked rows, trees, benches, two bus stops, and a beach in the west. `around`: the same streets go on far outside the square.
 */
export function makeCity(around = false): CityData {
  const HALF = around ? 640 : 200, STREETS = around ? [-550, -440, -330, -220, -110, 0, 110, 220, 330, 440, 550] : [-110, 0, 110], WEST = -HALF + 30
  const LANE = 1.7, BAY = 4.7, WALK = 7.2, BOX = 9, ZEBRA = 12.5
  const lanes: Lane[] = [], buildings: Building[] = [], curbs: CityData['curbs'] = [], marks: CityData['marks'] = []
  const trees: CityData['trees'] = [], parking: CityData['parking'] = [], props: CityData['props'] = [], entrances: CityData['entrances'] = []
  const nodes: [number, number][] = [], edges: [number, number, WalkKind][] = []

  // ---- lanes. A direction d is 0 east, 1 north, 2 west, 3 south; the right-hand side of (dx, dz) is (-dz, dx)
  const DIR = [[1, 0], [0, -1], [-1, 0], [0, 1]]
  const into = new Map<string, number>(), outOf = new Map<string, number>()
  const straight = (x0: number, z0: number, x1: number, z1: number): number[] => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 20)), p: number[] = []
    for (let i = 0; i <= n; i++) p.push(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n)
    return p
  }
  const stops = [-HALF, ...STREETS, HALF]
  STREETS.forEach((across) => {
    for (const flat of [true, false]) {
      for (let i = 0; i + 1 < stops.length; i++) {
        const a = stops[i] + (i === 0 ? 0 : BOX), b = stops[i + 1] - (i + 2 === stops.length ? 0 : BOX)
        for (const back of [false, true]) {
          const d = flat ? (back ? 2 : 0) : back ? 1 : 3
          const [dx, dz] = DIR[d], from = back ? b : a, to = back ? a : b
          const x0 = flat ? from : across, z0 = flat ? across : from, x1 = flat ? to : across, z1 = flat ? across : to
          lanes.push({ p: straight(x0 - dz * LANE, z0 + dx * LANE, x1 - dz * LANE, z1 + dx * LANE), width: 3.4, speed: flat ? 13.9 : 11, next: [], kind: 'lane' })
          const ends = back ? stops[i] : stops[i + 1], starts = back ? stops[i + 1] : stops[i]
          into.set(flat ? `${ends},${across},${d}` : `${across},${ends},${d}`, lanes.length - 1)
          outOf.set(flat ? `${starts},${across},${d}` : `${across},${starts},${d}`, lanes.length - 1)
        }
      }
    }
  })
  for (const x of STREETS) for (const z of STREETS) {
    const turns: { lane: number; from: number; to: number }[] = []
    for (let d = 0; d < 4; d++) {
      const a = into.get(`${x},${z},${d}`)!
      for (const t of [0, 1, 3]) {
        const e = (d + t) % 4, b = outOf.get(`${x},${z},${e}`)!
        const p = lanes[a].p.slice(-2), q = lanes[b].p.slice(0, 2), [dx, dz] = DIR[d], [ex, ez] = DIR[e]
        const k = Math.hypot(q[0] - p[0], q[1] - p[1]) * (t === 0 ? 0.33 : 0.39), line: number[] = []
        for (let i = 0; i <= 10; i++) {
          const u = i / 10, v = 1 - u
          line.push(v * v * v * p[0] + 3 * v * v * u * (p[0] + dx * k) + 3 * v * u * u * (q[0] - ex * k) + u * u * u * q[0],
            v * v * v * p[1] + 3 * v * v * u * (p[1] + dz * k) + 3 * v * u * u * (q[1] - ez * k) + u * u * u * q[1])
        }
        lanes.push({ p: line, width: 3.4, speed: 9, next: [b], kind: 'turn' })
        lanes[a].next.push(lanes.length - 1)
        turns.push({ lane: lanes.length - 1, from: d, to: e })
      }
    }
    for (const t of turns) {
      // the east-west street goes first; who turns left lets the others pass
      lanes[t.lane].yield = turns.filter((o) => o !== t && (t.from % 2 === 1 ? o.from % 2 === 0 : false || (t.to === (t.from + 1) % 4 && o.from === (t.from + 2) % 4 && o.to !== (o.from + 1) % 4))).map((o) => o.lane)
    }
  }

  // ---- pavements
  const known = new Map<string, number>()
  const node = (x: number, z: number): number => {
    const key = `${x.toFixed(2)},${z.toFixed(2)}`
    let i = known.get(key)
    if (i === undefined) { i = nodes.length; nodes.push([x, z]); known.set(key, i) }
    return i
  }
  // doors come first: every pavement line gets a node opposite each of them
  const onLine = new Map<string, number[]>()
  const line = (flat: boolean, at: number, v: number) => { const k = `${flat},${at}`; onLine.set(k, [...(onLine.get(k) ?? []), v]) }
  const doors: [number, number, number, number][] = [] // door node x, z, pavement node x, z
  const heights = [14, 26, 17, 40, 11, 32, 20, 60, 14]
  const ends = [-HALF, ...STREETS, HALF], cells = ends.slice(1).map((to, i) => [ends[i], to])
  let n = 0
  for (const [x0, x1] of cells) for (const [z0, z1] of cells) {
    const left = x0 === -HALF ? WEST + 4 : x0 + 12, right = x1 === HALF ? HALF - 6 : x1 - 12
    const top = z0 === -HALF ? -HALF + 6 : z0 + 12, low = z1 === HALF ? HALF - 6 : z1 - 12
    // two slabs along the streets east and west, and a tower in the middle
    for (const [bx0, bx1, bz0, bz1, side] of [[left, left + 14, top, low - 12, -1], [right - 14, right, top + 14, low, 1]] as const) {
      if (bx1 - bx0 < 5 || bz1 - bz0 < 10) continue
      const h = heights[n % heights.length], z = (bz0 + bz1) / 2
      buildings.push({ p: [bx0, bz1, bx1, bz1, bx1, bz0, bx0, bz0], h, floors: Math.round(h / 3.05), kind: 'slab', colour: n % 8, roof: 'flat', seed: (n * 0.37) % 1, near: true })
      const street = side < 0 ? x0 : x1
      if (Math.abs(street) !== HALF) {
        const wall = side < 0 ? bx0 : bx1, walk = street - side * WALK
        entrances.push([wall, z, (side * Math.PI) / 2, buildings.length - 1])
        doors.push([wall + side * 0.8, z, walk, z])
        line(false, walk, z)
      }
      n++
    }
    const cx = (left + right) / 2, cz = (top + low) / 2
    if (right - left > 60) {
      buildings.push({ p: [cx - 9, cz + 9, cx + 9, cz + 9, cx + 9, cz - 9, cx - 9, cz - 9], h: heights[n % heights.length] + 20, floors: 16, kind: 'tower', colour: n % 8, roof: 'flat', seed: (n * 0.61) % 1, near: true })
      entrances.push([cx, cz + 9, 0, buildings.length - 1])
      doors.push([cx, cz + 9.8, cx, z1 === HALF ? cz + 9.8 : z1 - WALK])
      if (z1 !== HALF) line(true, z1 - WALK, cx)
      n++
    }
  }
  for (const across of STREETS) for (const side of [-1, 1]) for (const flat of [true, false]) {
    const at = across + side * WALK
    const values = [-HALF + 4, HALF - 4, ...(onLine.get(`${flat},${at}`) ?? [])]
    if (flat) values[0] = WEST
    for (const s of STREETS) values.push(s - ZEBRA, s - WALK, s + WALK, s + ZEBRA)
    values.sort((a, b) => a - b)
    for (let i = 0; i + 1 < values.length; i++) {
      const a = values[i], b = values[i + 1]
      if (b - a < 0.01 || STREETS.some((s) => a > s - WALK - 0.1 && b < s + WALK + 0.1)) continue // the junction itself
      edges.push([flat ? node(a, at) : node(at, a), flat ? node(b, at) : node(at, b), 0])
    }
    if (side < 0) for (const s of STREETS) for (const k of [-ZEBRA, ZEBRA]) {
      edges.push([flat ? node(s + k, across - WALK) : node(across - WALK, s + k), flat ? node(s + k, across + WALK) : node(across + WALK, s + k), 1])
    }
  }
  for (const [x, z, wx, wz] of doors) if (wx !== x || wz !== z) edges.push([node(x, z), node(wx, wz), 2])
  const shore = [...STREETS.flatMap((s) => [s - WALK, s + WALK]), -HALF + 10, HALF - 10].sort((a, b) => a - b)
  for (let i = 0; i + 1 < shore.length; i++) edges.push([node(WEST, shore[i]), node(WEST, shore[i + 1]), 3])

  // ---- what stands around
  for (const across of STREETS) for (const side of [-1, 1]) {
    for (let v = -HALF + 50; v < HALF - 8; v += 9) {
      if (STREETS.some((s) => Math.abs(v - s) < 17)) continue
      const at = across + side * (WALK - 0.9)
      if (Math.floor(v) % 2 === 0) trees.push([v, at, 0, 0.8, v]) // along the east-west streets, in groups
      if (Math.floor(v) % 5 === 0) trees.push([at, v, 1, 0.9, v])
    }
    for (let v = -HALF + 40; v < HALF - 8; v += 5.6) {
      if (STREETS.some((s) => Math.abs(v - s) < 19)) continue
      parking.push([v, across + side * BAY, side > 0 ? Math.PI / 2 : -Math.PI / 2])
      parking.push([across + side * BAY, v, side > 0 ? Math.PI : 0])
    }
  }
  for (const z of [-60, -30, 30, 60, 140]) props.push(['bench', -172, z, -Math.PI / 2])
  props.push(['bus_stop', 45, WALK + 0.4, Math.PI], ['bus_stop', -45, -WALK - 0.4, 0])
  for (let v = -165; v < HALF; v += 30) props.push(['street_lamp', v, 6.2, 0])

  return {
    origin: { lat: 31.8, lon: 34.64 }, half: 200, ...(around ? { reach: HALF } : {}), buildings, trees, species: ['ficus', 'washington_palm'], props, parking, lanes,
    walks: { nodes, edges }, entrances, curbs, marks, ground: [],
    areas: [
      { kind: 'beach', p: [-198, 190, -174, 190, -174, -190, -198, -190] },
      { kind: 'plaza', p: [66, -66, 84, -66, 84, -84, 66, -84] },
    ],
  }
}

/** An empty plain with one long street and one long path, and whatever houses and trees a test needs. */
export function makePlain(buildings: { x0: number; x1: number; z0: number; z1: number; h: number }[] = [], trees: [number, number][] = []): CityData {
  const line = (z: number): number[] => Array.from({ length: 41 }, (_, i) => [-400 + i * 20, z]).flat()
  return {
    origin: { lat: 31.8, lon: 34.64 }, half: 420, species: ['ficus'], trees: trees.map(([x, z]) => [x, z, 0, 1, 0]), props: [], parking: [[0, 24.7, Math.PI / 2]],
    buildings: buildings.map(({ x0, x1, z0, z1, h }) => ({ p: [x0, z1, x1, z1, x1, z0, x0, z0], h, floors: Math.round(h / 3), kind: 'slab', colour: 0, roof: 'flat', seed: 0.5, near: true })),
    lanes: [{ p: line(20), width: 3.4, speed: 13.9, next: [], kind: 'lane' }],
    walks: { nodes: Array.from({ length: 41 }, (_, i) => [-400 + i * 20, 0] as [number, number]), edges: Array.from({ length: 40 }, (_, i) => [i, i + 1, 0] as [number, number, WalkKind]) },
    areas: [], entrances: [], curbs: [], marks: [], ground: [],
  }
}
