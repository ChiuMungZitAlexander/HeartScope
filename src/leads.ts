import type { Condition } from './conduction.ts'

// Illustrative sinus beats. The input is the electrical reference time
// after mapping heart rate and conduction intervals. Output is in mV.
// Shape and polarity references: https://ecg.utah.edu/lesson/3
// https://www.ncbi.nlm.nih.gov/books/NBK549803/
// Limb lead identities: https://doi.org/10.1161/CIRCULATIONAHA.106.180200
// Coefficients are design choices for teaching, not a measured recording.
export const LEADS = Object.freeze([
  'I',
  'II',
  'III',
  'aVR',
  'aVL',
  'aVF',
  'V1',
  'V2',
  'V3',
  'V4',
  'V5',
  'V6',
] as const)
export const QRS_START = 160,
  NORMAL_END = 245,
  BUNDLE_END = 300,
  RBBB_END = BUNDLE_END,
  R_PRIME = 265,
  LBBB_QS = 215,
  LBBB_NOTCH = 232,
  LBBB_R = 258

// Independent templates for I, II and V1–V6. The small early positive
// deflection of V1 precedes its deeper negative deflection. R becomes
// dominant around V3–V4. A small septal q appears in V5 and V6.
//       P      Q       R       S       T     R ms  S ms  R width S width
type LeadTemplate = [
  p: number,
  q: number,
  r: number,
  s: number,
  t: number,
  rTime: number,
  sTime: number,
  rWidth: number,
  sWidth: number,
]
const sources: LeadTemplate[] = [
  [0.11, -0.078, 0.765, -0.138, 0.224, 193, 216, 7.8, 9.0], // I
  [0.15, -0.094, 1.044, -0.225, 0.323, 193, 216, 7.6, 9.0], // II
  [0.084, 0, 0.21, -0.91, 0.072, 180, 206, 6.7, 10.2], // V1
  [0.093, 0, 0.414, -1.116, 0.344, 184, 210, 7.1, 10.0], // V2
  [0.11, 0, 0.752, -0.814, 0.47, 188, 213, 7.6, 9.8], // V3
  [0.112, 0, 1.134, -0.448, 0.431, 191, 215, 8.0, 9.0], // V4
  [0.102, -0.084, 1.32, -0.186, 0.338, 194, 216, 7.8, 8.3], // V5
  [0.086, -0.098, 1.012, -0.086, 0.258, 195, 218, 7.9, 8.4], // V6
]

// Complete RBBB example. The early QRS matches the normal example.
// The delayed right ventricular contribution points toward V1/V2 and away
// from I/V6. Negative secondary ST-T in V1/V2 is one possible pattern.
// https://www.msdmanuals.com/professional/cardiovascular-disorders/specific-cardiac-arrhythmias/bundle-branch-block-and-fascicular-block
// Terminal QRS (mV), peak time, rising width, ST offset and T peak (mV).
type TerminalTemplate = [amplitude: number, peak: number, rise: number, stOffset: number, t: number]
const late: TerminalTemplate[] = [
  [-0.38, 254, 30, 0, 0.224], // I
  [-0.12, 254, 29, 0, 0.323], // II
  [1.02, R_PRIME, 21, -0.06, -0.25], // V1
  [0.84, R_PRIME, 21, -0.048, -0.18], // V2
  [0.225, 260, 20, 0, 0.195], // V3
  [-0.105, 250, 23, 0, 0.431], // V4
  [-0.305, 253, 29, 0, 0.338], // V5
  [-0.35, 254, 30, 0, 0.258], // V6
]

// LBBB changes the initial septal activation too. Specify the whole QRS,
// including a negative QS in V1 and broad notched R waves without initial
// q waves in I, V5 and V6. The first lateral peak coincides with the V1 nadir.
// https://www.ncbi.nlm.nih.gov/books/NBK482167/
// https://pmc.ncbi.nlm.nih.gov/articles/PMC6931474/
type LeftTemplate = [r: number, first: number, notch: number, last: number, st: number, t: number]
const left: LeftTemplate[] = [
  [0, 0.77, 0.53, 1.01, -0.055, -0.23], // I
  [0, 0.57, 0.38, 0.23, -0.02, -0.06], // II
  [0, -1.14, -0.86, -0.97, 0.084, 0.32], // V1
  [0.09, -1.22, -1.01, -1.08, 0.098, 0.41], // V2
  [0.18, -0.94, -0.79, -0.62, 0.068, 0.26], // V3
  [0.31, -0.39, -0.16, 0.52, -0.016, -0.08], // V4
  [0, 1.05, 0.79, 1.26, -0.076, -0.31], // V5
  [0, 0.92, 0.65, 1.14, -0.069, -0.28], // V6
]

function bell(t: number, center: number, rising: number, falling = rising) {
  const z = (t - center) / (t < center ? rising : falling)
  return Math.exp(-0.5 * z * z)
}

// Taper to baseline with a continuous first derivative at the limits.
function ramp(x: number) {
  const k = Math.min(1, Math.max(0, x))
  return k * k * (3 - 2 * k)
}

function bundleRecovery(t: number, st: number, tWave: number) {
  const offset = st * ramp((t - BUNDLE_END + 9) / 9) * (1 - ramp((t - 320) / 63))
  const recovery = tWave * bell(t, 412, 56, 35) * ramp((t - BUNDLE_END) / 58) * ramp((512 - t) / 28)
  return offset + recovery
}

function leftBundle(t: number, i: number) {
  const [r, first, notch, last, st, tWave] = left[i]
  const start = r ? 178 : QRS_START
  if (t < start) return r * ramp((t - QRS_START) / (start - QRS_START))
  if (t < LBBB_QS) return r + (first - r) * ramp((t - start) / (LBBB_QS - start))
  if (t < LBBB_NOTCH) return first + (notch - first) * ramp((t - LBBB_QS) / (LBBB_NOTCH - LBBB_QS))
  if (t < LBBB_R) return notch + (last - notch) * ramp((t - LBBB_NOTCH) / (LBBB_R - LBBB_NOTCH))
  return last * ramp((BUNDLE_END - t) / (BUNDLE_END - LBBB_R)) + bundleRecovery(t, st, tWave)
}

function independent(t: number, i: number, condition: Condition) {
  const [p, q, r, s, u, tr, ts, wr, ws] = sources[i]
  if (t < 104) {
    const gate = ramp(t / 14) * ramp((104 - t) / 15)
    // The example P wave in V1 is biphasic.
    if (i === 2) return gate * (p * bell(t, 33, 14) - 0.048 * bell(t, 68, 14))
    return gate * p * bell(t, i === 3 ? 42 : 49, 19, 20)
  }
  if (t <= QRS_START || t >= 512) return 0
  if (condition === 'lbbb') return leftBundle(t, i)
  let initial = 0
  if (t < NORMAL_END) {
    const gate = ramp((t - QRS_START) / 9) * ramp((NORMAL_END - t) / 13)
    // Suppress the very early R tail to make the small septal q visible.
    const early = q ? ramp((t - 171) / 12) : 1
    initial = gate * (q * bell(t, 173, 5.2) + early * r * bell(t, tr, wr) + s * bell(t, ts, ws))
    if (condition !== 'rbbb' || t <= 200) return initial
  }
  if (condition === 'rbbb') {
    const [amp, peak, rise, st, tWave] = late[i]
    const delayed = amp * bell(t, peak, rise, 18) * ramp((t - 200) / 23) * ramp((RBBB_END - t) / 19)
    return initial + delayed + bundleRecovery(t, st, tWave)
  }
  // Smooth rise from the J point and a steeper return after the T peak.
  return u * bell(t, 412, 56, 35) * ramp((t - NORMAL_END) / 58) * ramp((512 - t) / 28)
}

export function voltages(t: number, condition: Condition = 'normal') {
  if (!Number.isFinite(t)) throw new TypeError('Reference time must be finite')
  t = ((t % 800) + 800) % 800
  const I = independent(t, 0, condition)
  const II = independent(t, 1, condition)
  // Derive the four dependent leads at every sample, before any display scaling.
  const out = [I, II, II - I, -(I + II) / 2, I - II / 2, II - I / 2]
  for (let i = 2; i < sources.length; i++) out.push(independent(t, i, condition))
  return out
}
