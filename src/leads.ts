import type { Condition } from './conduction.ts'

// Illustrative ECG templates. Output is in mV.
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
  PVC_QRS_MS = 140,
  FLUTTER_PERIOD = 200,
  FLUTTER_PEAK = 140,
  BUNDLE_END = 300,
  RBBB_END = BUNDLE_END,
  R_PRIME = 265,
  LBBB_QS = 215,
  LBBB_NOTCH = 232,
  LBBB_R = 258,
  IRBBB_R_PRIME = 229,
  ILBBB_R = 222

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

// Adult examples following ACC/AHA/HRS 2018, Table 3.
// https://doi.org/10.1161/CIR.0000000000000628
// Each row gives T amplitude and successive QRS landmarks in reference ms
// and mV. Both conducting branches finish on the NORMAL_END template clock.
function morphology(tPeak: number, ...qrs: [ms: number, mv: number][]) {
  return { tPeak, qrs }
}
const incompleteRight = [
  morphology(0.22, [170, -0.07], [186, 0.78], [202, 0], [219, -0.32]), // I
  morphology(0.31, [170, -0.08], [188, 1.0], [215, -0.2]), // II
  morphology(-0.14, [174, 0.22], [201, -0.79], [IRBBB_R_PRIME, 0.7]), // V1
  morphology(-0.09, [175, 0.32], [202, -0.97], [IRBBB_R_PRIME, 0.59]), // V2
  morphology(0.32, [182, 0.69], [204, -0.65], [228, 0.18]), // V3
  morphology(0.39, [185, 1.13], [214, -0.39]), // V4
  morphology(0.32, [170, -0.08], [186, 1.27], [202, 0], [219, -0.28]), // V5
  morphology(0.25, [170, -0.09], [187, 1.02], [202, 0], [219, -0.31]), // V6
]

// Illustrate the LVH voltage pattern with a tall R in aVL (I - II/2),
// absent lateral q and a late R peak in V4–V6. No change in mesh thickness.
// https://pmc.ncbi.nlm.nih.gov/articles/PMC1123219/
const incompleteLeft = [
  morphology(-0.14, [201, 0.93], [ILBBB_R, 1.22]), // I
  morphology(0.04, [197, 0.5], [ILBBB_R, 0.12]), // II
  morphology(0.27, [174, 0.09], [206, -1.15]), // V1
  morphology(0.36, [175, 0.14], [206, -1.2]), // V2
  morphology(0.34, [178, 0.28], [206, -1.16]), // V3
  morphology(0.12, [179, 0.23], [194, -0.15], [ILBBB_R, 0.93]), // V4
  morphology(-0.2, [201, 1.11], [ILBBB_R, 1.36]), // V5
  morphology(-0.17, [201, 1.02], [ILBBB_R, 1.27]), // V6
]

// Low atrial focus. Negative P′ in II, III and aVF, followed here by a
// normally conducted QRS. Amplitudes are in I, II, V1–V6 order.
// https://www.ncbi.nlm.nih.gov/books/NBK559204/
const prematureP = [0.055, -0.17, 0.092, 0.078, 0.018, -0.04, -0.061, -0.045]

// Right ventricular outflow example, shared by a PVC and monomorphic VT.
// The sequence maps reference 160–245 onto PVC_QRS_MS. Any sinus P wave
// comes from a separate clock.
// https://pmc.ncbi.nlm.nih.gov/articles/PMC9589426/
// https://www.ncbi.nlm.nih.gov/books/NBK547713/
// https://pmc.ncbi.nlm.nih.gov/articles/PMC10541285/
const rightVentricularFocus = [
  morphology(-0.096, [193, 0.26], [224, -0.1]), // I
  morphology(-0.38, [193, 1.18], [209, 0.94], [231, -0.13]), // II
  morphology(0.34, [194, -1.21], [215, -0.89]), // V1
  morphology(0.38, [191, -1.3], [218, -0.88]), // V2
  morphology(0.32, [178, 0.14], [205, -1.15]), // V3
  morphology(0.18, [183, 0.55], [211, -0.75]), // V4
  morphology(-0.24, [193, 1.03], [222, -0.26]), // V5
  morphology(-0.32, [193, 1.19], [211, 0.87], [232, -0.08]), // V6
]

function bell(t: number, center: number, rising: number, falling = rising) {
  const z = (t - center) / (t < center ? rising : falling)
  return Math.exp(-0.5 * z * z)
}

// Taper to baseline with a continuous first derivative at the limits.
export function ramp(x: number) {
  const k = Math.min(1, Math.max(0, x))
  return k * k * (3 - 2 * k)
}

function recovery(t: number, amplitude: number, end: number) {
  return amplitude * bell(t, 412, 56, 35) * ramp((t - end) / 58) * ramp((512 - t) / 28)
}

function ventricularTemplate(t: number, { tPeak, qrs }: ReturnType<typeof morphology>) {
  if (t >= NORMAL_END) return recovery(t, tPeak, NORMAL_END)
  let start = QRS_START,
    amplitude = 0
  for (const [end, next] of qrs) {
    if (t <= end) return amplitude + (next - amplitude) * ramp((t - start) / (end - start))
    start = end
    amplitude = next
  }
  return amplitude * ramp((NORMAL_END - t) / (NORMAL_END - start))
}

function bundleRecovery(t: number, st: number, tWave: number) {
  const offset = st * ramp((t - BUNDLE_END + 9) / 9) * (1 - ramp((t - 320) / 63))
  return offset + recovery(t, tWave, BUNDLE_END)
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
  const ventricular = condition === 'pvc' || condition === 'vt'
  if (t < 104) {
    if (ventricular || condition === 'af' || condition === 'afl') return 0
    const gate = ramp(t / 14) * ramp((104 - t) / 15)
    if (condition === 'pac') return gate * prematureP[i] * bell(t, 49, 16, 21)
    // The example P wave in V1 is biphasic.
    if (i === 2) return gate * (p * bell(t, 33, 14) - 0.048 * bell(t, 68, 14))
    return gate * p * bell(t, i === 3 ? 42 : 49, 19, 20)
  }
  if (t <= QRS_START || t >= 512) return 0
  if (ventricular) return ventricularTemplate(t, rightVentricularFocus[i])
  if (condition === 'irbbb') return ventricularTemplate(t, incompleteRight[i])
  if (condition === 'ilbbb') return ventricularTemplate(t, incompleteLeft[i])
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
  return recovery(t, u, NORMAL_END)
}

// Derive the four dependent leads before addition or display scaling.
export function limbLeads(I: number, II: number) {
  return [I, II, II - I, -(I + II) / 2, I - II / 2, II - I / 2]
}

function checkAtrialTime(ms: number, period: number) {
  if (!Number.isFinite(ms)) throw new TypeError('Atrial time must be finite')
  if (!Number.isFinite(period) || period <= 0) throw new RangeError('Invalid atrial period')
}

/** Shared AF phases in radians. Integer cycle counts let each wave loop smoothly. */
export function fibrillationAngles(ms: number, period: number): number[] {
  checkAtrialTime(ms, period)
  const phase = (2 * Math.PI * (ms % period)) / period
  const angle = (hz: number) => Math.round((hz * period) / 1000) * phase
  return [
    angle(6.63) + 0.67 * Math.sin(angle(1.21)) + 0.8 * Math.sin(phase),
    angle(8.97) + 0.9 * Math.sin(angle(0.83) + 1.1),
    angle(11.39) + 0.55 * Math.sin(angle(2.2) + 2.3),
  ]
}

/** Continuous atrial activity in physical ms, independent of the ventricular clock. */
export function atrialVoltages(kind: 'af' | 'afl', ms: number, period: number): number[] {
  if (kind === 'afl') {
    checkAtrialTime(ms, period)
    // Typical counterclockwise flutter at 300/min. A slow descent and a
    // quicker return in II, III and aVF, with the opposite polarity in V1.
    // https://pmc.ncbi.nlm.nih.gov/articles/PMC5135523/
    const t = ((ms % FLUTTER_PERIOD) + FLUTTER_PERIOD) % FLUTTER_PERIOD
    const progress =
      t < FLUTTER_PEAK ? t / FLUTTER_PEAK : (FLUTTER_PERIOD - t) / (FLUTTER_PERIOD - FLUTTER_PEAK)
    // Nearly linear limbs with rounded corners at the two turning points.
    const d = Math.min(progress, 1 - progress)
    const slope = (d < 0.08 ? (d * d) / 0.16 : d - 0.04) / 0.92
    const f = (progress < 0.5 ? slope : 1 - slope) - 0.24
    const out = limbLeads(-0.036 * f, -0.33 * f)
    out.push(0.2 * f, 0.12 * f, 0.054 * f, -0.036 * f, -0.075 * f, -0.096 * f)
    return out
  }

  // Three frequency-modulated components create fine f waves, most visible in V1.
  // https://www.msdmanuals.com/professional/cardiovascular-disorders/specific-cardiac-arrhythmias/atrial-fibrillation
  const [a, b, c] = fibrillationAngles(ms, period).map(Math.sin)
  const out = limbLeads(0.005 * a - 0.004 * b + 0.004 * c, 0.018 * a + 0.011 * b - 0.008 * c)
  out.push(
    0.029 * a + 0.021 * b + 0.012 * c,
    0.017 * a + 0.013 * b + 0.011 * c,
    0.012 * a + 0.009 * b + 0.007 * c,
    0.009 * a - 0.004 * b + 0.006 * c,
    0.006 * a - 0.003 * b + 0.004 * c,
    0.003 * a - 0.004 * b + 0.004 * c,
  )
  return out
}

/** One beat in reference ms after mapping heart rate and conduction intervals. */
export function voltages(t: number, condition: Condition = 'normal') {
  if (!Number.isFinite(t)) throw new TypeError('Reference time must be finite')
  t = ((t % 800) + 800) % 800
  const out = limbLeads(independent(t, 0, condition), independent(t, 1, condition))
  for (let i = 2; i < sources.length; i++) out.push(independent(t, i, condition))
  return out
}
