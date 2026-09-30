import { limbLeads, NORMAL_END, ramp, voltages } from './leads.ts'
import type { Artery, Stenosis } from './perfusion.ts'

// Reference milliseconds, mapped to physical time at the current rate.
export const coronaryRefs = { filling: 595, st: 310, tStart: 340, t: 412 } as const

// Illustrative views, strongest first. The distribution of ST depression
// cannot reliably identify the stenosed artery (PMID 15586190).
export const ischemiaLeads: Record<Artery, number[]> = {
  lad: [9, 8, 10], // V4, V3, V5
  lcx: [10, 11, 0], // V5, V6, I
  rca: [1, 2, 5], // II, III, aVF
}

// Projection weights for I, II and V1–V6. Recompute the remaining limb
// leads from I and II to keep all six mutually consistent.
const projection: Record<Artery, number[]> = {
  lad: [0.12, 0.1, 0, 0.38, 0.88, 1, 0.72, 0.3],
  lcx: [0.74, 0.28, 0, 0, 0.18, 0.48, 1, 0.88],
  rca: [0.09, 1, 0, 0, 0.09, 0.18, 0.4, 0.35],
}

// One possible subendocardial ST–T pattern (PMC6932613). Amplitudes and
// gain are teaching choices, not a clinical flow-to-voltage relationship.
export function ischemicVoltages(t: number, { artery, deficit }: Stenosis) {
  const normal = voltages(t)
  t = ((t % 800) + 800) % 800
  if (deficit <= 0 || t <= NORMAL_END || t >= 512) return normal

  // Ease into a flat −0.22 mV ST segment after J. The inverted T reaches
  // −0.38 mV at 412 reference ms and returns to baseline by 512 ms.
  const target =
    -(0.22 * ramp((t - NORMAL_END) / 26) + 0.16 * ramp((t - 320) / 92)) * ramp((512 - t) / 100)
  const gain = deficit * (2 - deficit)
  const weights = projection[artery]
  function project(lead: number, source: number) {
    const mv = normal[lead]
    return mv + gain * weights[source] * (target - mv)
  }
  const out = limbLeads(project(0, 0), project(1, 1))
  for (let i = 2; i < weights.length; i++) out.push(project(i + 4, i))
  return out
}
