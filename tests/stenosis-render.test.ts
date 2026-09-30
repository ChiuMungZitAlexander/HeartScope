import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import model from '../heart.json'
import { perfusion, stenosis } from '../src/perfusion.ts'
import { rhythm, wrap } from '../src/rhythm.ts'
import {
  coronaryBands,
  stenosisCore,
  stenosisSegments,
  stenosisSites,
} from '../src/stenosis-render.ts'
import { near } from './near.ts'

const arteries = ['lad', 'lcx', 'rca'] as const
const base = rhythm()

test('Each stenosis marker and axis lie in the center of a single proximal lumen', () => {
  const mesh = model.coronary
  const pos = new Int16Array(Uint8Array.from(Buffer.from(mesh.pos, 'base64')).buffer)
  const idx = new Uint16Array(Uint8Array.from(Buffer.from(mesh.idx, 'base64')).buffer)
  const kinds = Buffer.from(mesh.k, 'base64')
  const distances = Buffer.from(mesh.rims, 'base64')
  for (const id of arteries) {
    const center = new Vector3().fromArray(stenosisSites[id])
    const segment = stenosisSegments[id]
    const axis = new Vector3().fromArray(segment.axis).normalize()
    const axial = new Float32Array(kinds.length)
    const radii: number[] = []
    for (let i = 0; i < kinds.length; i++) {
      const delta = new Vector3()
        .fromArray(pos, 3 * i)
        .divideScalar(24)
        .sub(center)
      if (delta.length() > 48) continue
      const along = delta.dot(axis)
      if (kinds[i] === segment.part) axial[i] = along
      if (delta.length() > 29) continue
      assert.equal(kinds[i], segment.part)
      assert.ok((distances[i] * 320) / 255 < 40)
      if (Math.abs(along) < 8) radii.push(delta.addScaledVector(axis, -along).length())
    }
    assert.ok(radii.length > 16)
    assert.ok(Math.min(...radii) > 7 && Math.max(...radii) - Math.min(...radii) < 1)
    // Every edge through the marker must collapse completely at 100%.
    for (let i = 0; i < idx.length; i++) {
      const a = axial[idx[i]],
        b = axial[idx[i % 3 === 2 ? i - 2 : i + 1]]
      if (a * b < 0) assert.ok(Math.max(Math.abs(a), Math.abs(b)) < stenosisCore)
    }
  }
})

test('Zero stenosis retains both original crest phases and brightness', () => {
  for (const time of [-230.5, 547, 1210]) {
    const { lad, lcx, rca } = perfusion(base, time)
    const l = wrap((lad.transport + lcx.transport) / 0.88, 1)
    const s = Math.min(1.25, (lad.flow + lcx.flow) / 185)
    const bands = coronaryBands(base, time)
    assert.deepEqual(bands.phase, [l, l, wrap(rca.transport / 0.34, 1), l])
    assert.deepEqual(bands.strength, [s, s, Math.min(1.25, rca.flow / 65), s])
    for (const id of arteries)
      assert.deepEqual(coronaryBands({ ...base, stenosis: stenosis(base, id, 0) }, time), bands)
  }
})

test('A lesion slows only its own bands and the left main always reflects both daughters', () => {
  for (const [index, id] of arteries.entries()) {
    for (const percent of [80, 100]) {
      const clock = { ...base, stenosis: stenosis(base, id, percent) }
      for (const time of [-192.5, 523, 2500]) {
        const normal = coronaryBands(base, time)
        const { phase, strength } = coronaryBands(clock, time)
        for (const j of arteries.keys()) {
          if (j === index) continue
          near(phase[j], normal.phase[j])
          near(strength[j], normal.strength[j])
        }
        const { lad, lcx } = perfusion(clock, time)
        near(phase[3], wrap((lad.transport + lcx.transport) / 0.88, 1))
        near(strength[3], Math.min(1.25, (lad.flow + lcx.flow) / 185))
        if (percent === 100) {
          assert.equal(phase[index], 0)
          assert.equal(strength[index], 0)
        } else {
          assert.notEqual(phase[index], normal.phase[index])
          assert.ok(strength[index] > 0 && strength[index] < normal.strength[index])
        }
      }
    }
  }
})
