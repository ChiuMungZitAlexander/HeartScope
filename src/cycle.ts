import type { Rhythm } from './rhythm.ts'

type Phase = readonly [start: number, title: string, description: string, jump: number]

interface VentricularMotion {
  k: number
  ten: number
  early: number
}

// The renderer can freeze wall motion without freezing the cardiac clock.
export interface MotionState extends VentricularMotion {
  A: number
  rv?: VentricularMotion | undefined
}

// Reference motion only. V and its normalized derivatives describe the
// scripted wall deformation. Read valveState for actual opening and flow.
interface ChamberState extends VentricularMotion {
  t: number
  phase: number
  V: number
  fi: number
  fo: number
  av: number
  sl: number
  iflux: number
  oflux: number
  at: number
  A: number
  rel: number
  U: number
}

export interface BeatState extends ChamberState {
  rv?: ChamberState | undefined
}

// One normal sinus beat at 75/min. All times are cycle-local, measured in ms.
// State is a pure function of t so every layer can be sampled while paused or scrubbing.
export const phases: readonly Phase[] = [
  [0, '心房激动', '窦房结发出电信号，沿心房肌扩散。', 26],
  [48, '心房收缩', '心房收缩使心房压力升高，有助于心室充盈。', 112],
  [160, '心室激动', '电信号沿左右束支下传，心室肌开始去极化。', 181],
  [190, '等容收缩', '心室压力上升，四个瓣膜都已关闭，心室容积保持不变。', 207],
  [240, '心室射血', '右心室向肺动脉射血，左心室向主动脉射血。', 360],
  [490, '等容舒张', '心室压力下降，四个瓣膜都已关闭，心室容积保持不变。', 523],
  [560, '心室充盈', '房室瓣打开，血液从心房流入舒张的心室。', 595],
]
const clamp = (x: number) => Math.max(0, Math.min(1, x))
function S(a: number, b: number, x: number) {
  const v = clamp((x - a) / (b - a))
  return v * v * (3 - 2 * v)
}
const pulse = (a: number, b: number, c: number, d: number, x: number) =>
  S(a, b, x) * (1 - S(c, d, x))
function skew(x: number) {
  x = clamp(x)
  return x * (1.64 - 0.64 * x)
}
function ej(t: number) {
  return S(0, 1, skew((t - 240) / 250))
}
function fill(t: number) {
  return 0.695 * S(0, 1, skew((t - 560) / 145)) + 0.075 * S(660, 875, t) + 0.23 * S(848, 985, t)
}
export function beat(ms: number): BeatState {
  const t = ((ms % 800) + 800) % 800
  const f = t < 190 ? t + 800 : t,
    fi = fill(f),
    fo = ej(t),
    V = t < 190 || t >= 560 ? fi : 1 - fo,
    k = 1 - V
  const av = pulse(560, 583, 966, 990, f) * (1 - 0.64 * S(657, 735, f) + 0.64 * S(837, 897, f))
  const sl = pulse(240, 258, 461, 490, t)
  const iflux = av ? Math.max(0, (fill(f + 0.25) - fill(f - 0.25)) * 2) : 0
  const oflux = sl ? Math.max(0, (ej(t + 0.25) - ej(t - 0.25)) * 2) : 0
  const ten = pulse(186, 247, 427, 560, t),
    at = pulse(48, 157, 180, 308, t)
  return {
    t,
    V,
    k,
    phase: phases.findLastIndex((p) => t >= p[0]),
    fi,
    fo,
    av,
    sl,
    iflux,
    oflux,
    ten,
    at,
    A: 0.84 * at - 0.32 * pulse(169, 498, 558, 720, t),
    early: ten * V,
    rel: pulse(481, 517, 557, 608, t),
    U: 1 - k * 0.1,
  }
}

// Illustrative mechanical offset, independent of QRS duration. Keep the atria
// and left heart on their original clock. Ease the right ventricle into its
// lag before tension develops, then catch up during right ventricular filling.
export function withRightDelay(state: BeatState, clock?: Rhythm) {
  const delay = 30
  const at = clock?.fromRef ?? ((t: number) => t)
  const ms = at(state.t)
  const onset = at(150),
    full = at(186) + delay,
    release = at(560) + delay
  const returning = ms > release
  const start = returning ? release : onset,
    end = returning ? (clock?.rr ?? 800) : full
  const u = clamp((ms - start) / (end - start))
  const blend = u * u * (3 - 2 * u)
  const local = ms - delay * (returning ? 1 - blend : blend)
  const rv = clock ? clock.state(local) : beat(local)
  // Flux is a volume derivative per real millisecond, including both the
  // rate adaptation in clock.state and this chamber-specific time warp.
  const slope = 1 + ((returning ? 1 : -1) * delay * 6 * u * (1 - u)) / (end - start)
  rv.iflux *= slope
  rv.oflux *= slope
  rv.A = state.A
  rv.at = state.at
  return { ...state, rv }
}

// This deformation field has the same coordinates and parameters as the vertex shader.
// Ventricular cavities translate rigidly in the two isovolumic intervals.
export function deform(
  x: number,
  y: number,
  z: number,
  type: number,
  s: MotionState,
): [number, number, number] {
  const { A, rv } = s,
    inner = type === 1 || type === 2
  const v = S(426, 585, y),
    h = clamp((y - 535) / 462),
    axis = 663 + 88 * h
  // Assign whole cavities to one side. Blend the wall and attached structures
  // across the oblique septal axis to avoid tearing the shared surface.
  let { k, ten, early } = s
  if (rv) {
    const right = inner ? (type === 1 ? 1 : 0) : 1 - S(axis - 52, axis + 52, x)
    k += (rv.k - k) * right
    ten += (rv.ten - ten) * right
    early += (rv.early - early) * right
  }
  const twist = (k * 0.065 + (inner ? 0 : ten * 0.021)) * (h * 1.7 - 0.67) * v
  const r = 1 - (0.135 * k + (inner ? 0 : 0.011 * ten)) * v,
    c = Math.cos(twist),
    d = Math.sin(twist)
  let X = axis + r * ((x - axis) * c + (z - 40) * d),
    Z = 40 + r * ((z - 40) * c - (x - axis) * d)
  let Y = y + S(276, 453, y) * k * (49 - 60 * h) + (inner ? 1 : S(276, 453, y)) * early * 4
  if (inner) {
    const ctr = type === 1 ? 545 + 109 * h : 810 - 18 * h
    X -= k * v * (x - ctr) * (type === 1 ? 0.176 : 0.205)
    Z -= k * v * (z - 42) * 0.172
    Y -= k * v * h * 16
  } else {
    const base = 515 + 300 * S(615, 718, x),
      a = (1 - S(467, 544, y)) * S(179, 370, y) * A
    X -= (x - base) * a * 0.138
    Y -= (y - 518) * a * 0.135
    Z -= (z + 3) * a * 0.155
  }
  if (type === 3) {
    const w = S(379, 550, y),
      m = ten * (0.97 - 0.81 * S(273, 499, y)) * (1 - S(270, 380, y))
    X = x + (X - x) * w + (x - 701) * 0.009 * m
    Y = y + (Y - y) * w + 2 * m
    Z = z + (Z - z) * w
  }
  return [X, Y, Z]
}
