import assert from 'node:assert/strict'

/** Absolute error, including exact differences across wraparound boundaries. */
export function near(actual: number, expected: number, tolerance = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) < tolerance,
    `${actual} differs from ${expected} by at least ${tolerance}`,
  )
}
