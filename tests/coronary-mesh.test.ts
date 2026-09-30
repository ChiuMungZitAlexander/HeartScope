import { test } from 'bun:test'
import assert from 'node:assert/strict'
import model from '../heart.json'

const mesh = model.coronary
const decode = (str: string) => Uint8Array.from(Buffer.from(str, 'base64')).buffer
const pos = new Int16Array(decode(mesh.pos))
const idx = new Uint16Array(decode(mesh.idx))
const kind = new Uint8Array(decode(mesh.k))
const mm = Float64Array.from(new Uint8Array(decode(mesh.rims)), (code) => (code * 320) / 255)

test('Each coronary artery retains its FMA parent territory and trunk or branch shading', () => {
  // Each OBJ forms one continuous surface, in the order of the packed ids.
  const links = Array.from(kind, () => new Set<number>())
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = idx.subarray(i, i + 3)
    links[a].add(b)
    links[b].add(c)
    links[c].add(a)
  }
  const seen = new Set<number>()
  let part = 0
  for (let i = 0; i < kind.length; i++) {
    if (seen.has(i)) continue
    const id = mesh.ids[part++]
    const trunk = [2631, 2649, 2692, 2723, 2737].includes(id)
    const territory = id === 2737 ? 15 : id < 2649 ? 9 : id < 2667 ? 13 : 11
    const branch = new Set([i])
    for (const v of branch) {
      seen.add(v)
      assert.equal(kind[v], trunk ? territory : territory + 1, 'FJ' + id)
      for (const next of links[v]) branch.add(next)
    }
    const lengths = Array.from(branch, (v) => mm[v])
    assert.equal(Math.min(...lengths) === 0, id === 2737 || id === 2723, 'FJ' + id)
    assert.ok(Math.max(...lengths) - Math.min(...lengths) > 5, 'FJ' + id)
  }
  assert.equal(part, mesh.ids.length)
})

test('Coronary paths flow from both roots toward the distal branches without jumps', () => {
  function at(x: number, y: number, z: number) {
    let best = Infinity,
      index = -1
    for (let i = 0; i < kind.length; i++) {
      const d = Math.hypot(pos[3 * i] / 24 - x, pos[3 * i + 1] / 24 - y, pos[3 * i + 2] / 24 - z)
      if (d < best) {
        index = i
        best = d
      }
    }
    return mm[index]
  }
  const left = at(718, 459, 157)
  assert.ok(left < 3)
  assert.ok(at(750, 517, 181) > left + 6)
  assert.ok(at(773, 1002, 19) > 90) // LAD to the apex
  assert.ok(at(950, 570, -40) > 40) // Circumflex
  assert.ok(at(580, 496, 109) < 3) // Right coronary ostium
  assert.ok(at(385, 652, -68) > 55) // RCA around the right border
  assert.ok(at(580, 693, -193) > 100) // Posterior descending
  // Overlapping branch inlets must agree even if several distant vertices
  // along the junction are equally close to the parent surface.
  assert.ok(Math.abs(at(733, 747, 229) - at(730, 751, 230)) < 3)
  assert.ok(Math.abs(at(584, 690, -198) - at(583, 692, -198)) < 3)
  assert.ok(Math.abs(at(523, 532, 220) - at(523, 530, 216)) < 3)
  for (let i = 0; i < idx.length; i++) {
    const a = idx[i],
      b = idx[i % 3 === 2 ? i - 2 : i + 1]
    const edge = Math.hypot(
      pos[3 * a] - pos[3 * b],
      pos[3 * a + 1] - pos[3 * b + 1],
      pos[3 * a + 2] - pos[3 * b + 2],
    )
    assert.ok(Math.abs(mm[a] - mm[b]) <= edge / (24 * 5.97) + 320 / 255 + 1e-6)
  }
})
