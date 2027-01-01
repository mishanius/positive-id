// node --test --experimental-strip-types src/view/objects/field.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { Field, type Level } from './field.ts'

const shape = (triangles: number): THREE.BufferGeometry => new THREE.BufferGeometry().setIndex(new THREE.BufferAttribute(new Uint16Array(triangles * 3), 1)).setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))
const level = (triangles: number): Level => { const m = new THREE.MeshBasicMaterial(); return { geometry: shape(triangles), material: m, depth: m } }

/** what each level draws: number of copies, and the share that the shader reads from the first one */
const drawn = (f: Field): [number, number][] => f.object.children.map((o) => {
  const g = (o as THREE.Mesh<THREE.InstancedBufferGeometry>).geometry, a = g.attributes.aLook as THREE.InterleavedBufferAttribute, n = o.visible ? g.instanceCount : 0
  return [n, n ? (a.getZ(0) - Math.floor(a.getZ(0) + 0.5)) / 0.49 : 0]
})

test('zooming in, one level takes the place of the other, and together they always draw the whole tree once', () => {
  const field = new Field([{ levels: [level(1000), level(300), level(2)], from: [20, 8, 0], middle: 4, radius: 5 }], 1e6, 'trees', true), camera = new THREE.PerspectiveCamera()
  field.add(new Float32Array([0, 0, 0, 0, 1, 0.5, 0, 0]))
  let time = 5, mixed = 0
  const look = (scale: number, step = 1 / 30): [number, number][] => { time += step; field.update(camera, () => scale, time); return drawn(field) }
  assert.deepEqual(look(5).map((l) => l[0]), [0, 0, 1], 'far away only the picture')
  // on the limit nothing flickers
  for (let i = 0; i < 20; i++) assert.deepEqual(look(8 + (i % 2 ? 0.1 : -0.1)).map((l) => l[0]), [0, 0, 1])
  for (let i = 0; i < 60; i++) {
    const on = look(9 + i * 0.5).filter((l) => l[0] > 0)
    if (on.length === 1) { assert.ok(Math.abs(on[0]![1]) < 1e-3); continue }
    mixed++
    const shares = on.map((l) => l[1]).sort((a, b) => a - b)
    assert.equal(on.length, 2); assert.ok(shares[0]! < 0 && shares[1]! > 0 && Math.abs(shares[0]! + shares[1]!) < 1e-3, `shares ${shares}`)
  }
  assert.ok(mixed > 10, 'the change takes its time')
  assert.deepEqual(drawn(field).map((l) => l[0]), [1, 0, 0], 'in the end only the finest')
  // a picture of its own, without a running clock, is complete at once
  field.update(camera, () => 10, time); assert.deepEqual(drawn(field).map((l) => l[0]), [0, 1, 0])
})
