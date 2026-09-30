import { perfusion, resistance, type Artery } from './perfusion.ts'
import { wrap, type Rhythm } from './rhythm.ts'

// Cross-section centers and tangent directions measured on the unposed
// atlas trunks. The projected marker and GPU constriction share a center.
export const stenosisSites = {
  lad: [780.8, 600, 222.5],
  lcx: [870, 521.9, 135.7],
  rca: [495.1, 575.7, 211.3],
} as const satisfies Record<Artery, readonly [number, number, number]>
export const stenosisSegments = {
  lad: { part: 9, axis: [-0.16, 1, 0.38] },
  lcx: { part: 13, axis: [0.82, 0.03, -0.56] },
  rca: { part: 11, axis: [-0.59, 0.59, -0.56] },
} as const
// Half-length covering both ends of all mesh edges crossing the center
// plane, including long oblique edges that could bridge a total occlusion.
export const stenosisCore = 23

// The left branches share a driving pressure. Split the display volume per
// crest in proportion to resting conductance so the unaffected branch keeps
// its original speed and brightness even after its sibling closes.
const ladShare = resistance.lcx / (resistance.lcx + resistance.lad)
const lcxShare = 1 - ladShare

export function coronaryBands(clock: Rhythm, time: number) {
  const { lad, lcx, rca } = perfusion(clock, time)
  const split = clock.stenosis && clock.stenosis.percent > 0 && clock.stenosis.artery !== 'rca'
  // Absolute transport avoids resetting a crest at each QRS.
  const phase = wrap((lad.transport + lcx.transport) / 0.88, 1)
  const strength = Math.min(1.25, (lad.flow + lcx.flow) / 185)
  return {
    phase: [
      split ? wrap(lad.transport / (0.88 * ladShare), 1) : phase,
      split ? wrap(lcx.transport / (0.88 * lcxShare), 1) : phase,
      wrap(rca.transport / 0.34, 1),
      phase,
    ],
    strength: [
      split ? Math.min(1.25, lad.flow / (185 * ladShare)) : strength,
      split ? Math.min(1.25, lcx.flow / (185 * lcxShare)) : strength,
      Math.min(1.25, rca.flow / 65),
      strength,
    ],
  } as const
}
