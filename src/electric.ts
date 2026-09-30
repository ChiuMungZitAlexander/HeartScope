import type { Object3D, Vector3 } from 'three'
import type { Coordinates, Drawing, Point } from './anatomy.ts'
import type { Condition } from './conduction.ts'
import type { BeatState } from './cycle.ts'
import { fibrillationAngles, FLUTTER_PEAK, FLUTTER_PERIOD, PVC_QRS_MS } from './leads.ts'
import { referencePaths, type Activation, type PathId } from './network.ts'
import type { SequenceFrame } from './sequence.ts'

type Knot = readonly [x: number, y: number, z: number, activationMs: number]
type Route = PathId | 'stub' | 'pvc' | 'af' | 'afl'
interface Sample {
  x: number
  y: number
  z: number
  first: boolean
  last: boolean
  current: Vector3
  route: Route
  ref: number
  style: number
}

// Hand-fit teaching paths. Knot coordinates use geo.h's oblique frame, in
// model units (5.97 per mm). The fourth component locates the point on
// the reference path. Each model supplies its own physical arrival times.
// Atrial dotted lines illustrate spread through the atrial myocardium.
// The paths and the displayed diameters are schematic.
export const BLOCK_SITE = Object.freeze([640, 650, 12] as const)
export const LEFT_BLOCK_SITE = Object.freeze([656, 586, 27] as const)
export const SA_NODE = [474, 289, 128] as const
export const AV_NODE = [609, 516, -57] as const
export const HIS_SITE = [632, 530, -12] as const

// Illustrative foci on the atlas: low RA and the RV near its outflow.
// The same rest-space distances drive the strips, tissue and click targets.
// https://www.ncbi.nlm.nih.gov/sites/books/NBK559204/
// https://pmc.ncbi.nlm.nih.gov/articles/PMC9589426/
export const PAC_SITE = [432, 573, 11] as const
export const PVC_SITE = [579, 624, 260] as const
const leftAtrium = [856, 452, 137] as const
const posteriorLV = [909, 705, -179] as const
function distance([x, y, z]: Coordinates, [a, b, c]: Coordinates) {
  return Math.hypot(x - a, y - b, z - c)
}
export const PAC_AV_RADIUS = distance(PAC_SITE, AV_NODE)
export const PAC_LA_RADIUS = distance(PAC_SITE, leftAtrium)
export const PVC_RADIUS = distance(PVC_SITE, posteriorLV)
export function pacDelay(point: Coordinates) {
  const d = distance(PAC_SITE, point)
  const av = referencePaths.internodal.end
  if (d <= PAC_AV_RADIUS) return av * (d / PAC_AV_RADIUS)
  const u = (d - PAC_AV_RADIUS) / (PAC_LA_RADIUS - PAC_AV_RADIUS)
  return av + (referencePaths.interatrial.end - av) * u
}
export function pvcDelay(point: Coordinates) {
  return PVC_QRS_MS * Math.min(1, distance(PVC_SITE, point) / PVC_RADIUS)
}

// Six short wavelets in the two atria, driven in pairs by the same three
// modulated phases as the f waves. No wavelet represents a sinus pacemaker.
// https://www.msdmanuals.com/professional/cardiovascular-disorders/specific-cardiac-arrhythmias/atrial-fibrillation
const wavelets = [
  [
    [418, 387, 71],
    [455, 433, 128],
    [510, 449, 174],
  ],
  [
    [492, 557, -8],
    [440, 500, -28],
    [413, 456, -84],
  ],
  [
    [570, 345, 44],
    [599, 307, -25],
    [593, 343, -86],
  ],
  [
    [671, 383, 27],
    [711, 402, 97],
    [780, 415, 98],
  ],
  [
    [889, 451, -80],
    [821, 465, -135],
    [765, 431, -145],
  ],
  [
    [906, 381, 39],
    [873, 346, 109],
    [819, 364, 133],
  ],
] as const
export const AF_SITE = wavelets[0][0]
export const AF_COUNT = wavelets.length
export const AF_SCALE = 250
const turn = 2 * Math.PI
function wavePhase(angles: number[], i: number) {
  const phase = angles[i % 3] / turn + i * 0.37
  return phase - Math.floor(phase)
}

// Find the nearest passage through the selected point. A signed phase
// difference keeps the correction continuous across the recording boundary.
export function waveletTime(time: number, period: number, i: number, point: Coordinates) {
  const target = distance(wavelets[i][0], point) / AF_SCALE + 0.04
  const phase = (ms: number) => wavePhase(fibrillationAngles(ms, period), i)
  for (let n = 0; n < 4; n++) {
    const here = phase(time)
    const diff = target - here
    const slope = (phase(time + 1) - here + 1) % 1
    time += (diff - Math.round(diff)) / slope
  }
  return time
}

// Typical flutter descends the RA free wall, crosses the cavotricuspid
// isthmus, then ascends the septum. Tilt the loop with the valve annulus.
// https://doi.org/10.1093/eurheartj/ehz467
function flutterPoint(ms: number) {
  // The septal wave passes near the AV node just after the F trough.
  const a = turn * ((ms % FLUTTER_PERIOD) / FLUTTER_PERIOD - 0.25)
  return [518 - 104 * Math.cos(a), 540 + 96 * Math.sin(a), -56 - 128 * Math.sin(a)] as const
}
export const FLUTTER_SITE = flutterPoint(FLUTTER_PEAK)
export function flutterDelay([x, y, z]: Coordinates, left: boolean) {
  if (left)
    return (FLUTTER_PERIOD * 0.75 + Math.hypot(x - 622, y - 540, z + 56) * 0.2) % FLUTTER_PERIOD
  const a = Math.atan2((y - 540) / 96, (518 - x) / 104)
  return ((a / turn + 1.25) % 1) * FLUTTER_PERIOD
}

// Cache by anatomy, never by frame, rate, PR or beat number. All conducted
// AV beats and both incomplete blocks use the intact geometry.
export function electricalLayers(
  THREE: Drawing,
  root: Object3D,
  point: Point,
  waves = new Float32Array(4 * AF_COUNT),
) {
  const layers = new Map<Condition, ReturnType<typeof makeElectric>>()
  let active: ReturnType<typeof makeElectric> | undefined
  const state = { t: 0 }
  return (
    condition: Condition,
    visible: boolean,
    t: number,
    move: Point,
    timing?: Activation | SequenceFrame,
    dimFibers = false,
  ) => {
    if (active) active.electric.visible = false
    if (!visible) return
    const frame = timing && 'activation' in timing ? timing : undefined
    const activation = timing && 'activation' in timing ? timing.activation : timing
    const specialBeat = frame?.dropped || frame?.atrialEctopic || frame?.ventricularEctopic
    const route =
      condition === 'rbbb' ||
      condition === 'lbbb' ||
      condition === 'complete' ||
      condition === 'af' ||
      condition === 'afl' ||
      specialBeat
        ? condition
        : 'normal'
    active = layers.get(route)
    if (!active) {
      active = makeElectric(THREE, root, point, route, waves)
      layers.set(route, active)
    }
    active.electric.visible = true
    active.dim.value = dimFibers
    state.t = frame?.ventricularMs ?? t
    active.update(state, move, activation, frame?.atrialMs, frame?.atrialPeriod)
  }
}

export function makeElectric(
  THREE: Drawing,
  root: Object3D,
  point: Point,
  condition: Condition = 'normal',
  waves = new Float32Array(4 * AF_COUNT),
) {
  const rightBlocked = condition === 'rbbb'
  const leftBlocked = condition === 'lbbb'
  const dropped = condition === 'mobitz1' || condition === 'mobitz2'
  const escape = condition === 'complete'
  const pac = condition === 'pac'
  const ventricular = condition === 'pvc' || condition === 'vt'
  const af = condition === 'af'
  const flutter = condition === 'afl'
  const avBlocked = condition === 'mobitz1' || escape
  const blockSite: readonly [number, number, number] | null = rightBlocked
    ? BLOCK_SITE
    : leftBlocked
      ? LEFT_BLOCK_SITE
      : condition === 'mobitz2'
        ? HIS_SITE
        : null
  const electric = new THREE.Group()
  electric.name = '电传导'
  root.add(electric)

  const SA: Knot = [...SA_NODE, 0],
    AV: Knot = [...AV_NODE, 78]
  const his: Knot = [631, 573, 28, 160],
    bif: Knot = [667, 591, 27, 166]
  const rv: Knot = [582, 868, 27, 203],
    lv: Knot = [762, 907, 0, 203]
  const rp: Knot = [513, 851, -11, 213],
    ra: Knot = [632, 936, -1, 216]
  const rf: Knot = [536, 843, 142, 216],
    rw: Knot = [465, 777, 112, 232]
  const lp: Knot = [790, 820, -106, 203],
    lf: Knot = [854, 899, -10, 214]
  const la: Knot = [714, 843, 122, 217],
    lm: Knot = [898, 755, 115, 231]

  // A single strip batch with a soft glow. Every knot and intermediate
  // sample has a 3D rest position, so zoom and rotation work at any time.
  const samples: Sample[] = [],
    attrs: number[] = [],
    faces: number[] = []
  // lineData.w selects a strip style. Silent fibers have no arrival time.
  const FIBER = 0,
    ATRIAL = 1,
    SILENT = 2,
    MYOCARDIUM = 3,
    WAVELET = 4
  function path(
    route: Route | readonly [PathId, PathId],
    knots: Knot[],
    diameter: number,
    { style = FIBER, tip = false }: { style?: number; tip?: boolean } = {},
  ) {
    if ((dropped && style !== ATRIAL && route !== 'his') || (ventricular && style === FIBER))
      style = SILENT
    const join = typeof route === 'string' ? Infinity : referencePaths[route[0]].end
    const nodes = knots.map(([x, y, z]) => new THREE.Vector3(x, y, z))
    const curve = new THREE.CatmullRomCurve3(nodes)
    let distance = 0,
      prev = nodes[0]
    const start = samples.length
    for (let i = 1; i < nodes.length; ++i) {
      const count = Math.max(4, Math.ceil(nodes[i - 1].distanceTo(nodes[i]) / 6))
      const from = knots[i - 1][3],
        duration = knots[i][3] - from
      function append(t: number, ref: number) {
        const u = (i - 1 + t) / (nodes.length - 1)
        const p = curve.getPoint(u)
        // Curved strips meet the radial wave at each vertex, even between knots.
        if (pac && style === ATRIAL) ref = pacDelay([p.x, p.y, p.z])
        if (route === 'pvc') ref = referencePaths.his.end + pvcDelay([p.x, p.y, p.z])
        if (route === 'af') ref = p.distanceTo(nodes[0]) / AF_SCALE
        const ms = style === SILENT ? -1 : ref
        distance += p.distanceTo(prev)
        const width = diameter * (tip ? 1 - 0.69 * u ** 2 : 1 - 0.1 * u)
        const n = samples.length * 2
        if (n > 2 * start) faces.push(n - 2, n - 1, n, n, n - 1, n + 1)
        samples.push({
          x: p.x,
          y: p.y,
          z: p.z,
          first: n === 2 * start,
          last: false,
          current: p,
          route: typeof route === 'string' ? route : route[ref <= join ? 0 : 1],
          ref,
          style,
        })
        attrs.push(-width, ms, distance, style, width, ms, distance, style)
        prev = p
      }
      // A change in propagation speed can fall between two fitted knots.
      // Give the shader an exact boundary vertex on this same curve.
      const boundary = ((join - from) * count) / duration
      for (let j = i === 1 ? 0 : 1; j <= count; ++j) {
        if (j > 0 && j - 1 < boundary && boundary < j) append(boundary / count, join)
        append(j / count, from + (duration * j) / count)
      }
    }
    samples[samples.length - 1].last = true
  }
  if (af) {
    wavelets.forEach((points, i) => {
      waves.set(points[0], 4 * i)
      path(
        'af',
        points.map((p, index): Knot => [...p, index]),
        9,
        { style: WAVELET + i },
      )
    })
  } else if (flutter) {
    const ring = Array.from({ length: 21 }, (_, i): Knot => {
      const ms = (FLUTTER_PERIOD * i) / 20
      return [...flutterPoint(ms), ms]
    })
    path('afl', ring, 8, { style: ATRIAL })
  } else if (pac) {
    // Replace both sinus paths. The low focus spreads superiorly in the
    // atria and reaches the AV node for otherwise normal conduction.
    const atrial = (points: (readonly [number, number, number])[]) =>
      points.map((p): Knot => [...p, pacDelay(p)])
    path('internodal', atrial([PAC_SITE, [475, 541, -24], [539, 503, -46], AV_NODE]), 4.7, {
      style: ATRIAL,
    })
    path('interatrial', atrial([PAC_SITE, [428, 481, 88], [446, 379, 112], [468, 310, 118]]), 4.5, {
      style: ATRIAL,
      tip: true,
    })
    path(
      'interatrial',
      atrial([
        PAC_SITE,
        [490, 488, 107],
        [560, 385, 142],
        [656, 353, 38],
        [718, 384, 94],
        leftAtrium,
      ]),
      4.5,
      {
        style: ATRIAL,
        tip: true,
      },
    )
  } else {
    path(
      'internodal',
      [
        SA,
        [471, 363, 139, 14],
        [468, 433, 148, 26],
        [485, 462, 187, 35],
        [523, 470, 204, 42],
        [550, 478, 154, 51],
        [558, 483, 82, 60],
        [565, 487, 25, 67],
        [580, 490, 3, 70],
        [598, 500, -25, 74],
        AV,
      ],
      4.7,
      { style: ATRIAL },
    )
    path(
      'interatrial',
      [
        SA,
        [510, 339, 158, 16],
        [560, 338, 166, 26],
        [599, 343, 136, 35],
        [635, 344, 55, 49],
        [656, 353, 38, 54],
        [718, 384, 94, 69],
        [809, 402, 129, 84],
        [...leftAtrium, 94],
      ],
      4.5,
      { style: ATRIAL, tip: true },
    )
  }

  // For a dropped type II beat the impulse reaches only proximal His.
  // During AV dissociation a separate impulse starts below the block.
  // Split at the landmark so no triangle interpolates across a silent gap.
  const proximal: Knot = [...AV_NODE, 126]
  const junction: Knot = [...HIS_SITE, 143]
  if (escape || condition === 'mobitz2') {
    path('his', [proximal, junction], 6.5, { style: escape ? SILENT : FIBER })
    path('his', [[...HIS_SITE, 126], his], 6.5, { style: escape ? FIBER : SILENT })
  } else {
    path('his', [proximal, junction, his], 6.5, { style: avBlocked ? SILENT : FIBER })
  }
  const distal: Knot[] = [[647, 689, 13, 176], [656, 741, 12, 184], [616, 813, 23, 195], rv]
  if (rightBlocked) {
    path('stub', [his, [636, 622, 14, 167]], 5.5)
    path('rightBundle', [[645, 678, 13, 175], ...distal], 5.5, { style: SILENT })
  } else {
    path('rightBundle', [his, [636, 628, 12, 168], ...distal], 5.5)
  }
  // Interrupt the left trunk before it divides. Neither fascicle nor
  // its downstream Purkinje arborization receives a fast impulse.
  const leftStyle = leftBlocked ? SILENT : FIBER
  if (leftBlocked) path('stub', [his, [642, 579, 28, 162]], 5.5)
  path(
    ['leftBundle', 'leftAnterior'],
    [
      ...(leftBlocked ? [] : [his]),
      bif,
      [678, 613, 39, 169],
      [692, 686, 33, 178],
      [718, 803, 21, 191],
      [742, 858, 2, 197],
      lv,
    ],
    5.5,
    { style: leftStyle },
  )
  path(
    'leftPosterior',
    [
      bif,
      [677, 605, -9, 171],
      [686, 613, -60, 177],
      [698, 662, -97, 182],
      [742, 766, -114, 195],
      lp,
    ],
    3.9,
    { style: leftStyle },
  )

  // Free-wall, apical and anterior arborization on different depth planes.
  const arbor = (id: PathId, style: number) => (knots: Knot[], d: number) =>
    path(id, knots, d, { tip: true, style })
  const rightEnd = arbor('rightPurkinje', rightBlocked ? SILENT : FIBER)
  rightEnd(
    [
      rv,
      [568, 895, 3, 207],
      [536, 869, -20, 210],
      rp,
      [461, 800, 1, 224],
      [437, 735, 78, 236],
      [423, 680, 75, 245],
    ],
    4.5,
  )
  rightEnd([rp, [504, 821, -60, 217], [468, 749, -93, 229], [459, 679, -138, 243]], 3.1)
  rightEnd([rv, [561, 886, 82, 209], rf, rw, [447, 704, 127, 245]], 4.1)
  rightEnd([rf, [515, 799, 178, 222], [524, 731, 224, 232], [539, 690, 246, 242]], 3.0)
  rightEnd([rw, [477, 744, 163, 239], [487, 712, 192, 245]], 2.6)
  rightEnd(
    [rv, [578, 904, 15, 209], [598, 925, 7, 212], ra, [674, 949, -22, 225], [718, 947, -35, 237]],
    4.0,
  )
  rightEnd([ra, [653, 926, -48, 221], [655, 892, -82, 229], [635, 854, -111, 241]], 3.1)
  const end = arbor('leftPurkinje', leftStyle)
  end(
    [lv, [811, 916, -24, 209], lf, [915, 820, -12, 227], [932, 746, 40, 237], [929, 671, 28, 245]],
    4.6,
  )
  end([lf, [861, 873, -63, 220], [876, 793, -106, 230], [874, 753, -123, 240]], 2.9)
  end([lv, [730, 901, 69, 211], la, [723, 766, 147, 229], [751, 698, 160, 244]], 4.1)
  end(
    [la, [733, 812, 167, 223], [766, 770, 190, 229], [770, 718, 186, 236], [764, 659, 167, 245]],
    2.9,
  )
  end(
    [
      lv,
      [764, 925, 18, 205],
      [781, 957, 41, 208],
      [794, 954, 61, 210],
      [803, 939, 101, 213],
      [811, 916, 119, 215],
      [839, 853, 139, 221],
      lm,
      [891, 685, 135, 243],
    ],
    3.8,
  )
  end([lm, [848, 745, 165, 238], [831, 694, 174, 245]], 2.6)
  const posteriorEnd = arbor('posteriorPurkinje', leftStyle)
  posteriorEnd([lp, [850, 811, -115, 214], [897, 777, -87, 224], [911, 703, -96, 238]], 3.6)
  posteriorEnd([lp, [768, 757, -135, 214], [745, 688, -165, 229], [749, 632, -163, 241]], 3.2)
  posteriorEnd([lp, [809, 769, -147, 214], [835, 688, -159, 231], [847, 646, -155, 241]], 3.3)

  const wave = (knots: Knot[]) => path(['crossing', 'freeWall'], knots, 10, { style: MYOCARDIUM })
  if (rightBlocked) {
    // Transient wavefront samples through the septum and around the anterior
    // and posterior RV walls. These model myocardial spread, not extra fibers.
    // The arrival times are illustrative and align with the 140 ms QRS.
    wave([
      [686, 690, 76, 215],
      [675, 688, 160, 225],
      [644, 686, 266, 238],
      [614, 679, 304, 246],
      [545, 666, 277, 264],
      [472, 649, 230, 281],
      [407, 633, 123, 300],
    ])
    wave([
      [686, 725, -63, 217],
      [670, 730, -134, 228],
      [617, 721, -180, 244],
      [545, 706, -177, 262],
      [470, 696, -148, 280],
      [409, 678, -86, 298],
    ])
    wave([
      [700, 759, 109, 215],
      [682, 761, 189, 225],
      [649, 764, 256, 236],
      [608, 763, 273, 246],
      [545, 773, 228, 265],
      [477, 756, 200, 282],
      [412, 721, 110, 300],
    ])
    wave([
      [719, 837, 45, 220],
      [688, 845, 192, 233],
      [622, 853, 216, 249],
      [565, 867, 187, 265],
      [510, 857, 141, 281],
      [457, 828, 103, 296],
    ])
  } else if (leftBlocked) {
    // Right-to-left septal activation, then around the LV cavity to the
    // lateral wall. Paths fitted to the ventricular mesh on four levels.
    // https://pmc.ncbi.nlm.nih.gov/articles/PMC3294208/
    wave([
      [650, 690, 44, 215],
      [680, 687, 144, 225],
      [718, 680, 176, 236],
      [790, 672, 204, 254],
      [860, 659, 177, 272],
      [920, 648, 119, 288],
      [965, 640, 37, 300],
    ])
    wave([
      [670, 742, -77, 217],
      [690, 741, -135, 226],
      [745, 733, -175, 242],
      [825, 724, -179, 264],
      [890, 705, -154, 281],
      [944, 690, -110, 294],
      [970, 677, -49, 300],
    ])
    wave([
      [665, 754, 51, 215],
      [689, 763, 167, 226],
      [738, 766, 200, 240],
      [797, 767, 214, 255],
      [860, 765, 187, 273],
      [918, 758, 134, 287],
      [968, 750, 56, 298],
    ])
    wave([
      [674, 865, 46, 220],
      [700, 867, 139, 231],
      [750, 869, 185, 245],
      [802, 856, 202, 259],
      [866, 837, 165, 275],
      [918, 817, 117, 288],
      [957, 802, 46, 297],
    ])
  }

  if (ventricular) {
    // A myocardial wave from the RV, not an antegrade His/Purkinje pulse.
    const spread = (...points: (readonly [number, number, number])[]) =>
      path(
        'pvc',
        [PVC_SITE, ...points].map((p): Knot => [...p, referencePaths.his.end + pvcDelay(p)]),
        11,
        { style: MYOCARDIUM },
      )
    spread([476, 686, 179], [496, 799, 144], [571, 894, 73], [723, 957, 9])
    spread([598, 681, 124], [660, 734, -31], [773, 786, -122], posteriorLV)
    spread([650, 715, 258], [745, 772, 220], [859, 772, 188], [930, 711, 50])
  }
  const geometry = new THREE.BufferGeometry()
  function dynamicAttr() {
    return new THREE.BufferAttribute(new Float32Array(samples.length * 6), 3).setUsage(
      THREE.DynamicDrawUsage,
    )
  }
  const position = dynamicAttr(),
    tangent = dynamicAttr()
  geometry.setIndex(faces)
  geometry.setAttribute('position', position)
  geometry.setAttribute('direction3', tangent)
  const lineData = new THREE.Float32BufferAttribute(attrs, 4).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('lineData', lineData)
  let previous: Activation | undefined
  function retime(activation?: Activation) {
    if (activation === previous) return
    previous = activation
    const paths = activation?.paths ?? referencePaths
    for (let i = 0; i < samples.length; i++) {
      const { route, ref, style } = samples[i]
      if (style === SILENT || route === 'af' || route === 'afl') continue
      if (route === 'pvc') {
        const ms = ref + (activation?.qrsStart ?? referencePaths.his.end) - referencePaths.his.end
        lineData.setY(2 * i, ms)
        lineData.setY(2 * i + 1, ms)
        continue
      }
      const id = route === 'stub' ? 'his' : route
      const base = referencePaths[id]
      const transit = paths[id]
      let ms = -1
      if (transit) {
        // The stub receives the His impulse independently of any waiting
        // time on the surviving branch.
        const u = (ref - base.start) / (base.end - base.start)
        ms =
          route === 'stub'
            ? (activation?.nodes.his.end ?? base.end) + (ref - base.end)
            : transit.start + u * (transit.end - transit.start)
      }
      for (let j = 2 * i; j < 2 * i + 2; j++) {
        lineData.setY(j, ms)
        lineData.setW(j, transit ? style : SILENT)
      }
    }
    lineData.needsUpdate = true
  }
  const time = { value: 0 }
  const atrialTime = { value: 0 }
  const dim = { value: false }
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ms: time,
      atrialMs: atrialTime,
      dim,
      flutter: { value: flutter },
      waves: { value: waves },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
    vertexShader: `
      attribute vec3 direction3;
      attribute vec4 lineData;
      varying vec4 info;
      varying float style;
      void main() {
        vec4 p = modelViewMatrix * vec4(position,1.);
        vec3 d = mat3(modelViewMatrix) * direction3;
        vec2 dir = d.xy;
        if(projectionMatrix[2][3] < 0.) dir -= p.xy*(d.z / p.z);
        vec2 side = vec2(-dir.y,dir.x) / max(length(dir),.00001);
        float radius = abs(lineData.x)*.5;
        float offset = sign(lineData.x)*(6. + 4.*radius);
        p.xy += side*offset*length(modelViewMatrix[0].xyz);
        info = vec4(offset, radius, lineData.y, lineData.z);
        style = lineData.w;
        gl_Position = projectionMatrix*p;
      }`,
    fragmentShader: `
      uniform float ms, atrialMs;
      uniform bool dim;
      uniform bool flutter;
      uniform vec4 waves[${AF_COUNT}];
      varying vec4 info;
      varying float style;
      void main() {
        float r = abs(info.x);
        float rad = info.y;
        bool atrial = style>.5 && style<1.5;
        float age = (atrial ? atrialMs : ms)-info.z;
        if (flutter && atrial) age = mod(age,${FLUTTER_PERIOD.toFixed(1)});
        if (style > 3.5) age = 100.*(waves[int(style-3.5)].w-info.z);
        // Silent strips carry -1 and must not pulse at the start of a cycle.
        float conducting = step(0.,info.z);
        float pulse = conducting*smoothstep(0.,.5,age) * (1.-smoothstep(3.,35.,age));
        float head = conducting*step(0.,age)*(1.-smoothstep(0.,3.,age));
        float aa = clamp(.62*fwidth(info.x),.12,2.4);
        float width = rad*(1.+.38*pulse+.48*head);
        float core = 1.-smoothstep(width-aa,width+aa,r);
        float dash = 1.-smoothstep(2.6,4.5,abs(mod(info.w+8.,16.)-8.));
        float mask = style < .5 ? 1. : mix(dash,1.,pulse);
        float edge = 1.-smoothstep(width,width+aa+1.45,r);
        float halo = exp(-.98*r*r / ((rad+1.)*(rad+1.)*4.));
        float illumination = max(head,pulse);
        float body = core*mask;
        float under = max(.31*edge*mask, halo*(.04+.48*illumination));
        float alpha = mix(under,.72+.28*illumination,body);
        vec3 base = mix(vec3(.22,.043,.003),vec3(1.,.30,.016),illumination);
        vec3 gold = mix(vec3(1.,.51,.084),vec3(1.,.91,.35),illumination);
        gold = mix(gold,vec3(1.,1.,.85),head);
        gl_FragColor = vec4(mix(base,gold,smoothstep(0.,.8,body)),alpha);
        if (style > 2.5) {
          // Rounded front with a short, fading dashed wake. No permanent
          // line remains before the wave or during repolarization.
          float wake = smoothstep(0.,.8,age)*(1.-smoothstep(2.,28.,age));
          float front = step(0.,age)*exp(-age*age*.14);
          float mark = 1.-smoothstep(7.,10.,abs(mod(info.w+14.,28.)-14.));
          float weight = max(front,mark*wake);
          float fill = 1.-smoothstep(rad*weight-aa,rad*weight+aa,r);
          vec3 hue = mix(vec3(1.,.31,.02),vec3(1.,.95,.55),fill*weight);
          gl_FragColor = vec4(hue,clamp(weight*fill+.58*halo*max(front,wake),0.,1.));
        } else if (style > 1.5) {
          gl_FragColor = vec4(vec3(.46,.46,.53),.38*core*dash);
        }
        // In the supply map keep active impulses, but mute resting fibers
        // so their paths cannot be mistaken for coronary branches.
        if(dim) gl_FragColor.a *= .22 + .7 * illumination;
        #include <colorspace_fragment>
      }`,
  })
  const fibers = new THREE.Mesh(geometry, mat)
  fibers.name = '心房传播、希氏束与浦肯野纤维'
  fibers.frustumCulled = false
  fibers.renderOrder = 30
  electric.add(fibers)

  const quad = new THREE.PlaneGeometry(2, 2)
  function addNode(name: string, knot: Knot, radius: number, blocked = false) {
    const material = new THREE.ShaderMaterial({
      uniforms: { radius: { value: radius }, power: { value: 0 }, blocked: { value: blocked } },
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      vertexShader: `
        varying vec2 local;
        uniform float radius;
        void main() {
          vec4 p = modelViewMatrix * vec4(0.,0.,0.,1.);
          local = position.xy*6.;
          p.xy += local*radius*length(modelViewMatrix[0].xyz);
          gl_Position = projectionMatrix*p;
        }`,
      fragmentShader: `
        varying vec2 local;
        uniform float power;
        uniform bool blocked;
        void main() {
          float d = length(local)/(1.+.23*power);
          float aa = clamp(.5*fwidth(d),.012,.28);
          float body = 1.-smoothstep(1.-aa,1.+aa,d);
          float glow = exp(-d*d*(.47-.23*power))*(.48+.46*power);
          vec3 c = mix(vec3(1.,.27,.006),vec3(1.,.66,.092),body);
          float core = 1.-smoothstep(.64-aa,.64+aa,d);
          c = mix(c,vec3(1.,.83,.37),core);
          c = mix(c,vec3(1.,1.,.95),core*power);
          gl_FragColor = vec4(c,mix(glow,1.,body));
          if (blocked) {
            float ring = 1.-smoothstep(.14,.14+aa,abs(d-1.5));
            gl_FragColor = mix(gl_FragColor,vec4(1.,.15,.1,1.),ring);
          }
          #include <colorspace_fragment>
        }`,
    })
    const node = new THREE.Mesh(quad, material)
    node.name = name
    node.renderOrder = 32
    node.frustumCulled = false
    electric.add(node)
    return (move: Point, power: number) => {
      node.position.copy(move(knot[0], knot[1], knot[2]))
      material.uniforms.power.value = power
    }
  }
  const pacemaker =
    af || flutter
      ? null
      : pac
        ? addNode('房早起点', [...PAC_SITE, 0], 9.8)
        : addNode('窦房结', SA, 9.8)
  const av = addNode('房室结', AV, 8.5, avBlocked)
  const focus = escape ? addNode('交界性逸搏', junction, 8.5) : null
  const ventricularFocus = ventricular
    ? addNode(condition === 'vt' ? '室速起点' : '室早起点', [...PVC_SITE, 160], 10.5)
    : null

  // The marker follows the 3D obstruction but faces the viewer at every angle.
  const marker = blockSite
    ? new THREE.Mesh(
        quad,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          depthTest: false,
          toneMapped: false,
          vertexShader: `
      varying vec2 local;
      void main() {
        local = position.xy*1.65;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(0.,0.,0.,1.);
        float radius = clamp(25.*projectionMatrix[1][1],.043,.082);
        p.xy += radius * local * vec2(projectionMatrix[0][0]/projectionMatrix[1][1],1.) * p.w;
        gl_Position = p;
      }`,
          fragmentShader: `
      varying vec2 local;
      void main() {
        vec2 a = abs(local);
        float r = length(a), aa = clamp(.6*fwidth(r),.01,.18);
        float d = length(vec2(max(0.,(a.x+a.y)*.7071-.53),(a.x-a.y)*.7071));
        float stroke = 1.-smoothstep(.135-aa,.135+aa,d);
        float disc = 1.-smoothstep(1.-aa,1.+aa,r);
        float rim = smoothstep(.86-aa,.86+aa,r);
        vec3 coral = vec3(1.,.13,.115);
        vec3 color = mix(vec3(.10,.006,.015),coral,rim);
        color = mix(color,vec3(1.,.235,.176),stroke);
        gl_FragColor = vec4(color,mix(.4*(1.-smoothstep(1.,1.65,r)),1.,disc));
        #include <colorspace_fragment>
      }`,
        }),
      )
    : null
  if (marker) {
    marker.name = rightBlocked ? '右束支阻滞' : leftBlocked ? '左束支阻滞' : '希氏束阻滞'
    marker.renderOrder = 60
    marker.frustumCulled = false
    electric.add(marker)
  }

  function ramp(a: number, b: number, t: number) {
    const x = Math.min(1, Math.max(0, (t - a) / (b - a)))
    return x * x * (3 - 2 * x)
  }
  const diff = new THREE.Vector3()
  function update(
    s: Pick<BeatState, 't'>,
    move = point,
    activation?: Activation,
    atrialMs = s.t,
    period = 1000,
  ) {
    retime(activation)
    time.value = s.t
    const t = (atrialTime.value = atrialMs)
    const rr = activation?.rr ?? 800
    const paths = activation?.paths ?? referencePaths
    const incoming = paths.internodal,
      outgoing = paths.his
    if (af) {
      const angles = fibrillationAngles(t, period)
      for (let i = 0; i < AF_COUNT; i++) waves[4 * i + 3] = wavePhase(angles, i)
    }
    pacemaker?.(move, 1 - ramp(5, 62, t) + (pac ? 0 : ramp(rr - 10, rr, t)))
    // Only the atrial impulses that actually conduct activate AV and His.
    const avMs = af || flutter ? s.t : t
    const rise = ramp(incoming.end, incoming.end + 4, avMs)
    const scale =
      (outgoing.end - outgoing.start) / (referencePaths.his.end - referencePaths.his.start)
    av(move, rise * (1 - ramp(outgoing.start + scale, outgoing.end - 2 * scale, avMs)))
    if (focus) {
      const age = s.t - outgoing.start
      focus(move, age < 0 ? 0 : 1 - ramp(6, 45, age))
    }
    if (ventricularFocus) {
      const age = s.t - (activation?.qrsStart ?? referencePaths.his.end)
      ventricularFocus(move, age < 0 ? 0 : 1 - ramp(6, 65, age))
    }
    if (marker && blockSite) marker.position.copy(move(...blockSite))
    for (const p of samples) p.current = move(p.x, p.y, p.z)
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i]
      diff.subVectors((p.last ? p : samples[i + 1]).current, (p.first ? p : samples[i - 1]).current)
      for (let j = i * 2; j < i * 2 + 2; j++) {
        p.current.toArray(position.array, 3 * j)
        diff.toArray(tangent.array, 3 * j)
      }
    }
    position.needsUpdate = tangent.needsUpdate = true
  }
  update({ t: 0 })
  return { electric, update, dim }
}
