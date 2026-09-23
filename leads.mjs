// One illustrative normal-sinus beat. The clock supplied to voltages is in
// reference ms, before heart-rate adaptation. All output values are in mV.
// Shape and polarity references: https://ecg.utah.edu/lesson/3
// https://www.ncbi.nlm.nih.gov/books/NBK549803/
// Limb lead identities: https://doi.org/10.1161/CIRCULATIONAHA.106.180200
// Coefficients are design choices for teaching, not a measured recording.
export const LEADS = Object.freeze([
  'I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'
])

// Independent templates for I, II and V1–V6. The small early positive
// deflection of V1 precedes its deeper negative deflection. R becomes
// dominant around V3–V4. A small septal q appears in V5 and V6.
//       P      Q       R       S       T     R ms  S ms  R width S width
const sources = [
  [ .110, -.078,  .765, -.138,  .224,    193,  216,   7.8,   9.0], // I
  [ .150, -.094, 1.044, -.225,  .323,    193,  216,   7.6,   9.0], // II
  [ .084,     0,  .210, -.910,  .072,    180,  206,   6.7,  10.2], // V1
  [ .093,     0,  .414,-1.116,  .344,    184,  210,   7.1,  10.0], // V2
  [ .110,     0,  .752, -.814,  .470,    188,  213,   7.6,   9.8], // V3
  [ .112,     0, 1.134, -.448,  .431,    191,  215,   8.0,   9.0], // V4
  [ .102, -.084, 1.320, -.186,  .338,    194,  216,   7.8,   8.3], // V5
  [ .086, -.098, 1.012, -.086,  .258,    195,  218,   7.9,   8.4]  // V6
]

function bell(t, center, rising, falling = rising) {
  const z = (t - center) / (t < center ? rising : falling)
  return Math.exp(-.5*z*z)
}

// Taper to baseline with a continuous first derivative at the limits.
function ramp(x) {
  const k = Math.min(1, Math.max(0, x))
  return k*k*(3 - 2*k)
}

function independent(t, i) {
  const [p,q,r,s,u,tr,ts,wr,ws] = sources[i]
  if (t < 104) {
    const gate = ramp(t/14)*ramp((104-t)/15)
    // The example P wave in V1 is biphasic.
    if (i === 2) return gate*(p*bell(t,33,14) - .048*bell(t,68,14))
    return gate*p*bell(t,i === 3 ? 42 : 49,19,20)
  }
  if (t < 160 || t >= 512) return 0
  if (t < 245) {
    const gate = ramp((t-160)/9)*ramp((245-t)/13)
    // Suppress the very early R tail to make the small septal q visible.
    const early = q ? ramp((t-171)/12) : 1
    return gate*(q*bell(t,173,5.2) + early*r*bell(t,tr,wr) + s*bell(t,ts,ws))
  }
  // Smooth rise from the J point and a steeper return after the T peak.
  return u*bell(t,412,56,35)*ramp((t-245)/58)*ramp((512-t)/28)
}

export function voltages(t) {
  if (!Number.isFinite(t)) throw new TypeError('Reference time must be finite')
  t = ((t % 800) + 800) % 800
  const I = independent(t,0)
  const II = independent(t,1)
  // Derive the four dependent leads at every sample, before any display scaling.
  const out = [I, II, II-I, -(I+II)/2, I-II/2, II-I/2]
  for (let i=2; i<sources.length; i++) out.push(independent(t,i))
  return out
}
