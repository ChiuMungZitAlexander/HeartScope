import type { Artery } from './perfusion.ts'

// Same order as the three components of the supply attribute on the ventricle.
export const arteries: readonly Artery[] = ['lad', 'lcx', 'rca']
export const territories = {
  lad: {
    name: '前降支',
    abbr: 'LAD',
    region: '左室前壁、前间隔与心尖',
    color: '#ff927d',
    site: [736, 734, 236],
  },
  lcx: {
    name: '回旋支',
    abbr: 'LCx',
    region: '左室侧壁与后外侧壁',
    color: '#c6a0ff',
    site: [902, 520, 107],
  },
  rca: {
    name: '右冠',
    abbr: 'RCA',
    region: '右室游离壁与左室下壁',
    color: '#68caff',
    site: [433, 611, 127],
  },
} as const

// Schematic territories in the uncontracted FJ2428 frame. The anterior
// interventricular groove, obtuse margin and right-sided posterior descending
// branch orient the boundaries. These anchors are not patient segmentations.
const anchors = {
  lad: [
    [760, 555, 207],
    [755, 678, 218],
    [651, 756, 243],
    [831, 765, 199],
    [705, 743, 78],
    [713, 854, 190],
    [750, 963, 73],
    [724, 1000, 46],
  ],
  lcx: [
    [864, 552, 65],
    [932, 629, -49],
    [948, 721, 19],
    [914, 795, 34],
    [881, 878, 52],
    [875, 674, -96],
  ],
  rca: [
    [538, 557, 209],
    [504, 652, 121],
    [474, 761, 45],
    [541, 841, 51],
    [575, 716, -118],
    [657, 797, -105],
    [748, 891, -103],
    [805, 718, -173],
    [615, 888, 11],
  ],
} as const

export function territoryWeights(x: number, y: number, z: number) {
  // Blend neighboring supply beds, then normalize so a border is never
  // mistaken for unperfused muscle. Compute only once per rest vertex.
  function score(artery: Artery) {
    let sum = 0
    for (const [u, v, w] of anchors[artery])
      sum += Math.exp(-((x - u) ** 2 + (y - v) ** 2 + (z - w) ** 2) / (2 * 66 ** 2))
    return sum
  }
  const a = score('lad'),
    b = score('lcx'),
    c = score('rca')
  const total = a + b + c
  return [a / total, b / total, c / total]
}
