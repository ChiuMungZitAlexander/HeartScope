import assert from 'node:assert/strict'
import { test } from 'bun:test'
import model from '../heart.json'
import { arteries, territoryWeights } from '../src/territories.ts'
import { near } from './near.ts'

test('Representative apical, anterior, lateral and inferior landmarks match the right-dominant map', () => {
  for (const [x, y, z, name] of [
    [727, 1000, 60, 'lad'],
    [742, 759, 220, 'lad'],
    [704, 734, 80, 'lad'],
    [970, 704, 4, 'lcx'],
    [910, 634, -98, 'lcx'],
    [512, 730, 141, 'rca'],
    [731, 815, -164, 'rca'],
  ] as const) {
    const weights = territoryWeights(x, y, z)
    assert.ok(weights[arteries.indexOf(name)] > 0.65, String([x, y, z, name, ...weights]))
  }
})

test('All ventricular muscle vertices have a finite, normalized supply mix', () => {
  const pos = new Int16Array(Uint8Array.from(Buffer.from(model.wall.pos, 'base64')).buffer)
  const parts = Buffer.from(model.wall.k, 'base64')
  const counts = [0, 0, 0]
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] !== 0) continue
    const weights = territoryWeights(pos[3 * i] / 24, pos[3 * i + 1] / 24, pos[3 * i + 2] / 24)
    assert.ok(weights.every((v) => v >= 0 && v <= 1))
    near(weights[0] + weights[1] + weights[2], 1)
    counts[weights.indexOf(Math.max(...weights))]++
  }
  assert.ok(
    counts.every((c) => c > 1000),
    String(counts),
  )
})
