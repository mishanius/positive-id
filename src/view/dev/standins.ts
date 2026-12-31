/** A made-up town for looking at light and temperature before the real parts exist. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { FrameState } from '../../contracts.ts'
import { surfaceMaterial } from '../surface.ts'
import type { Parts } from '../view.ts'

let seed = 7
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0)
const paint = (g: THREE.BufferGeometry, r: number, gg: number, b: number, a = 1) => {
  const n = g.attributes.position!.count, c = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) c.set([r, gg, b, a], i * 4)
  g.setAttribute('color', new THREE.BufferAttribute(c, 4)); return g.index ? g.toNonIndexed() : g
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: [number, number, number, number?]) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), ...c)
const mesh = (g: THREE.BufferGeometry, m: ReturnType<typeof surfaceMaterial>, at: THREE.Matrix4[], colour?: (i: number) => THREE.Color) => {
  const o = new THREE.InstancedMesh(g, m.material, at.length); at.forEach((a, i) => { o.setMatrixAt(i, a); if (colour) o.setColorAt(i, colour(i)) })
  o.customDepthMaterial = m.depth; o.castShadow = true; o.frustumCulled = false; return o
}

export async function standins(): Promise<Parts> {
  const objects: THREE.Object3D[] = [], P = 84, N = 7
  const ground = surfaceMaterial({
    name: 'town ground',
    fragmentHead: `float line(float d, float w) { return smoothstep(w + sfPixel, w, abs(d)); }`,
    surface: `
      vec2 q = vWorld.xz, c = abs(fract(q / 84. + .5) - .5) * 84.; float d = min(c.x, c.y), big = sfFbm(q * .05), fine = sfFbm(q * 9.);
      if (d < 4.5) { // the road
        float track = smoothstep(.5, 0., abs(abs(d - 2.2) - .75)); s.albedo = vec3(.075, .076, .08) * (.75 + .5 * big + .35 * (fine - .5)) * (1. - .16 * track); s.roughness = .88; s.sunWarm = 14.;
        float paint = max(line(d - .05, .07) * step(.5, fract(max(c.x, c.y) / 6.)), line(max(c.x, c.y) - 9., 1.6) * step(.5, fract(d / 1.))); paint *= smoothstep(.25, .6, fine + .15);
        s.albedo = mix(s.albedo, vec3(.62), paint * .85);
      } else if (d < 7.5) { // pavement
        vec2 t = q / vec2(.22, .11); t.x += .5 * mod(floor(t.y), 2.); vec2 f = fract(t); float joint = smoothstep(.0, .09, min(f.x, 1. - f.x)) * smoothstep(0., .16, min(f.y, 1. - f.y));
        s.albedo = mix(vec3(.32, .3, .27), vec3(.36, .22, .17), step(.72, sfHash(floor(q / 84.)))) * (.8 + .3 * sfHash(floor(t)) * smoothstep(.12, .03, sfPixel)) * (.85 + .3 * big); s.albedo *= mix(1., mix(.55, 1., joint), smoothstep(.08, .02, sfPixel)); s.sunWarm = 11.; s.roughness = .9;
        if (d < 4.68) { s.albedo = mix(vec3(.6), vec3(.45, .06, .05), step(.5, fract(max(c.x, c.y) / 1.))); }
      } else { float lawn = smoothstep(.42, .5, sfFbm(q * .035 + 9.)); s.albedo = mix(vec3(.36, .29, .19), vec3(.075, .115, .035), lawn) * (.6 + .8 * sfFbm(q * 3.)); s.sunWarm = mix(10., 3., lawn); s.roughness = .95; }`,
  })
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000).rotateX(-Math.PI / 2), ground.material); plane.customDepthMaterial = ground.depth; objects.push(plane)

  const house = surfaceMaterial({
    name: 'town house', vertexHead: 'varying vec3 vAt; varying vec3 vSize; varying vec3 vTint; varying vec3 vSide;',
    vertex: 'vSize = vec3(length(instanceMatrix[0]), length(instanceMatrix[1]), length(instanceMatrix[2])); vAt = P * vSize; vSide = N; vTint = instanceColor;',
    fragmentHead: 'varying vec3 vAt; varying vec3 vSize; varying vec3 vTint; varying vec3 vSide;',
    surface: `
      if (vSide.y > .5) { // roof
        vec2 e = vSize.xz * .5 - abs(vAt.xz); float rim = min(e.x, e.y); s.albedo = mix(vec3(.5, .49, .46), vec3(.3, .29, .28), sfFbm(vWorld.xz * .3)) * (.8 + .4 * sfFbm(vWorld.xz * 2.)); s.sunWarm = 16.;
        if (rim < .25) s.albedo = vec3(.62, .6, .55); else if (rim < .6) s.ao = .7;
      } else {
        float along = abs(vSide.x) > .5 ? vAt.z : vAt.x, width = abs(vSide.x) > .5 ? vSize.z : vSize.x; vec2 g = vec2(along / 3.2, vAt.y / 3.05), f = fract(g), id = floor(g);
        s.albedo = vTint * (.88 + .2 * sfFbm(vec2(along * .3, vAt.y * .08))) * (.94 + .1 * sfNoise(vec2(along, vAt.y) * 6.)); s.sunWarm = 7.; s.heat = 1.2 * sfHash(id + vTint.xy * 90.);
        float hole = step(abs(f.x - .5), .27) * step(abs(f.y - .55), .24) * step(vAt.y, vSize.y - .6);
        if (hole > .5) { bool shut = sfHash(id + 3.) > .6; s.albedo = shut ? vec3(.6, .58, .54) * (.75 + .25 * step(.4, fract(vAt.y * 14.))) : vec3(.02, .025, .03); s.roughness = shut ? .6 : .06; s.mirror = shut ? .1 : .7; s.heat = shut ? 1. : -4.; s.ao = .75;
          if (!shut && sfHash(id + 8.) > .55) s.emission = vec3(1., .74, .42) * .012 * sfNight; }
        s.albedo *= mix(1., .82, smoothstep(.93, .97, f.y));
      }`,
  })
  const houses: THREE.Matrix4[] = [], roofs: THREE.Matrix4[] = [], boxes: number[][] = []
  for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) for (let k = 0; k < 3; k++) {
    const h = rnd() < 0.12 ? 45 + rnd() * 25 : 13 + Math.floor(rnd() * 6) * 3.05, w = 14 + rnd() * 14, d = 12 + rnd() * 6, x = i * P + 42 + (k - 1) * 23, z = j * P + 42 + (rnd() - 0.5) * 34
    houses.push(new THREE.Matrix4().makeScale(w * 0.75, h, d).setPosition(x, 0, z)); boxes.push([x, z, w * 0.75, d, h])
    for (let n = 0; n < 9; n++) roofs.push(new THREE.Matrix4().compose(new THREE.Vector3(x + (rnd() - 0.5) * w * 0.55, h, z + (rnd() - 0.5) * d * 0.7), Q.identity(), new THREE.Vector3(1, 1, 1)))
  }
  const walls = [[0.72, 0.7, 0.64], [0.66, 0.58, 0.44], [0.6, 0.5, 0.36], [0.5, 0.5, 0.49], [0.68, 0.56, 0.46]]
  objects.push(mesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), house, houses, (i) => new THREE.Color().setRGB(...(walls[i % 5] as [number, number, number]), THREE.LinearSRGBColorSpace)))
  const thing = surfaceMaterial({ name: 'town thing', surface: 's.albedo = vColor.rgb; s.roughness = .4; s.heat = vColor.a > .6 ? 12. * (vColor.a - .5) : -5.; s.sunWarm = 8.; if (vColor.a < .5) { s.mirror = .5; s.roughness = .1; }' })
  objects.push(mesh(mergeGeometries([box(1.7, 0.55, 0.55, 0, 1.75, -0.6, [0.75, 0.75, 0.74, 1]), paint(new THREE.BoxGeometry(1.9, 0.08, 1.9).rotateX(0.6).translate(0, 0.9, 0.5), 0.02, 0.025, 0.05, 0.2), box(0.08, 1.5, 0.08, -0.7, 0.75, -0.6, [0.4, 0.4, 0.4]), box(0.08, 1.5, 0.08, 0.7, 0.75, -0.6, [0.4, 0.4, 0.4])])!, thing, roofs))

  const leaf = surfaceMaterial({ name: 'town tree', surface: 'float n = sfFbm(vWorld.xz * 2.3 + vWorld.y * 1.7); s.albedo = mix(vec3(.025, .05, .015), vec3(.09, .14, .035), n); s.normal = normalize(vNormal + (n - .5) * 1.4); s.ao = .45 + .55 * n; s.translucency = .3; s.heat = -1.5; s.sunWarm = 1.;' })
  const crown = new THREE.IcosahedronGeometry(2.6, 5), p = crown.attributes.position!, v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 0.82 + 0.3 * Math.abs(Math.sin(v.x * 2.1) * Math.sin(v.y * 2.7 + 1) * Math.sin(v.z * 2.3)); p.setXYZ(i, v.x * k, v.y * k * 0.8 + 4, v.z * k) }
  crown.computeVertexNormals()
  const trees: THREE.Matrix4[] = []
  for (let i = -N; i <= N; i++) for (let a = -580; a < 580; a += 9) if (Math.abs(((a / P + 0.5) % 1 + 1) % 1 - 0.5) * P > 9) { const k = 0.8 + rnd() * 0.5; trees.push(new THREE.Matrix4().makeRotationY(rnd() * 6).scale(v.set(k, k, k)).setPosition(i * P + 6.6, 0, a + rnd())); if (rnd() < 0.6) trees.push(new THREE.Matrix4().makeRotationY(rnd() * 6).scale(v.set(k, k, k)).setPosition(a + rnd(), 0, i * P - 6.6)) }
  objects.push(mesh(crown, leaf, trees))

  const car = surfaceMaterial({ name: 'town car', vertexHead: 'varying vec3 vTint; varying vec3 vAt;', vertex: 'vTint = instanceColor; vAt = P;', fragmentHead: 'varying vec3 vTint; varying vec3 vAt;',
    surface: `float hot = fract(vTint.b * 1000.) > .5 ? 1. : 0.; s.albedo = vColor.r > .5 ? vTint : vColor.g > .5 ? vec3(.015, .018, .02) : vec3(.03); s.roughness = vColor.g > .5 ? .05 : .4; s.clearcoat = vColor.r; s.mirror = vColor.g > .5 ? .7 : .25;
      s.heat = vColor.g > .5 ? -6. : 1. + 10. * hot * smoothstep(.6, 1.8, vAt.z) + (vAt.y < .4 ? 10. * hot : 0.); s.sunWarm = 12. * max(vNormal.y, .25);` })
  const cars: THREE.Matrix4[] = []
  for (let i = -N; i <= N; i++) for (let a = -580; a < 580; a += 5.8) if (rnd() < 0.55 && Math.abs(((a / P + 0.5) % 1 + 1) % 1 - 0.5) * P > 13) cars.push(new THREE.Matrix4().setPosition(i * P + 3.4, 0, a))
  const tones = [0.72, 0.72, 0.7, 0.42, 0.42, 0.2, 0.03, 0.03]
  objects.push(mesh(mergeGeometries([
    paint(new THREE.CapsuleGeometry(0.5, 3.3, 6, 16).rotateX(Math.PI / 2).scale(1.75, 0.95, 1).translate(0, 0.72, 0), 1, 0, 0), paint(new THREE.CapsuleGeometry(0.5, 1.35, 6, 16).rotateX(Math.PI / 2).scale(1.52, 0.8, 1).translate(0, 1.12, -0.25), 0, 1, 0), box(1.25, 0.06, 1.35, 0, 1.5, -0.25, [1, 0, 0]),
    ...[[-0.8, 1.35], [0.8, 1.35], [-0.8, -1.35], [0.8, -1.35]].map(([x, z]) => paint(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 16).rotateZ(Math.PI / 2).translate(x!, 0.32, z!), 0, 0, 1)),
  ])!, car, cars, (i) => { const t = tones[i % 8]!; return new THREE.Color().setRGB(t, t, i % 7 === 0 ? t + 0.0006 : t, THREE.LinearSRGBColorSpace) }))

  const man = surfaceMaterial({ name: 'town person', vertexHead: 'varying vec3 vTint;', vertex: 'vTint = instanceColor;', fragmentHead: 'varying vec3 vTint;',
    surface: 's.albedo = vColor.a > .9 ? vec3(.36, .22, .15) : vColor.a > .4 ? vec3(.02) : vColor.a > .1 ? vec3(.03, .028, .025) : vTint * vColor.rgb; s.heat = vColor.a > .9 ? 13. : vColor.a > .4 ? 7. : vColor.a > .1 ? .5 : 6.; s.sunWarm = 3.; s.roughness = .85;' })
  const limb = (r: number, l: number, x: number, y: number, z: number, tilt: number, c: [number, number, number, number]) => paint(new THREE.CapsuleGeometry(r, l, 4, 8).rotateX(tilt).translate(x, y, z), ...c)
  const body = (rifle: boolean) => mergeGeometries([
    limb(0.085, 0.66, -0.1, 0.44, 0.1, -0.25, [0.5, 0.5, 0.6, 0]), limb(0.085, 0.66, 0.1, 0.44, -0.1, 0.25, [0.5, 0.5, 0.6, 0]), paint(new THREE.CapsuleGeometry(0.17, 0.36, 4, 10).scale(1.15, 1, 0.75).translate(0, 1.16, 0), 1, 1, 1, 0),
    limb(0.055, 0.45, -0.25, 1.12, rifle ? 0.12 : 0.05, rifle ? -0.8 : 0.2, [1, 1, 1, 0]), limb(0.055, 0.45, 0.25, 1.12, rifle ? 0.12 : -0.05, rifle ? -0.8 : -0.2, [1, 1, 1, 0]), paint(new THREE.SphereGeometry(0.115, 12, 10).scale(0.9, 1.15, 1).translate(0, 1.61, 0.01), 1, 1, 1, 1), paint(new THREE.SphereGeometry(0.12, 12, 8, 0, 6.3, 0, 1.4).scale(0.95, 1.15, 1.02).translate(0, 1.63, -0.01), 1, 1, 1, 0.5),
    ...(rifle ? [paint(new THREE.BoxGeometry(0.86, 0.06, 0.05).rotateZ(0.45).translate(0, 1.08, 0.3), 1, 1, 1, 0.2), paint(new THREE.BoxGeometry(0.06, 0.2, 0.04).rotateZ(0.2).translate(0.03, 0.98, 0.31), 1, 1, 1, 0.2)] : []),
  ])!
  for (const rifle of [false, true]) {
    const at: THREE.Matrix4[] = [], n = rifle ? 6 : 220
    for (let i = 0; i < n; i++) { const a = Math.round((rnd() - 0.5) * 10) * P + (rnd() < 0.5 ? 6 : -6), b = (rnd() - 0.5) * 900; at.push(new THREE.Matrix4().makeRotationY(rnd() * 6.3).setPosition(...(rnd() < 0.5 ? [a, 0, b] : [b, 0, a]) as [number, number, number])) }
    at[0] = new THREE.Matrix4().makeRotationY(rifle ? 0.4 : 2.2).setPosition(rifle ? 5.6 : 7.1, 0, rifle ? 21.5 : 23.4); if (!rifle) at[1] = new THREE.Matrix4().makeRotationY(-0.6).setPosition(6.3, 0, 24.6)
    objects.push(mesh(body(rifle), man, at, () => new THREE.Color().setHSL(rnd(), rnd() * 0.45, 0.05 + rnd() * 0.5)))
  }
  void M; void UP; void boxes
  return { objects, update: (_: FrameState) => {} }
}
