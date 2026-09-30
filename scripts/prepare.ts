// Read the OBJ source in millimeters, weld duplicate coordinates and smooth the surface.
// Rest coordinates match the original four-chamber projection. Y is inverted on upload.
import fs from 'node:fs'
import { CatmullRomCurve3, Vector3 } from 'three'
import path from 'node:path'
import type { HeartModel, PackedMesh } from '../src/model.ts'

const root = path.resolve(import.meta.dir, '..')
const dir = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? path.join(root, 'mesh')
type Vertex = [x: number, y: number, z: number]
type Triangle = [number, number, number]
type Surface = { verts: Vertex[]; f: Triangle[] }
type Part = [id: number, kind: number]
function mapVector([x, y, z]: Vertex, fn: (value: number, index: number) => number): Vertex {
  return [fn(x, 0), fn(y, 1), fn(z, 2)]
}
const [az, el, roll] = [36, 47, 2].map((d) => (d * Math.PI) / 180)
const { sin, cos } = Math
const unitsPerMm = 5.97
function project([x, y, z]: Vertex): Vertex {
  x -= 18
  y += 122
  z -= 1224
  const a = cos(az) * x + sin(az) * y
  const b = -sin(az) * sin(el) * x + cos(az) * sin(el) * y + cos(el) * z
  const c = sin(az) * cos(el) * x - cos(az) * cos(el) * y + sin(el) * z
  return [
    677 + unitsPerMm * (a * cos(roll) + b * sin(roll)),
    597 - unitsPerMm * (b * cos(roll) - a * sin(roll)),
    unitsPerMm * c,
  ]
}
function load(id: number, rounds = 4): Surface {
  const map = new Map<string, number>(),
    remap: number[] = [-1],
    v: Vertex[] = [],
    f: Triangle[] = [],
    adj: number[][] = []
  const lines = fs.readFileSync(path.join(dir, 'FJ' + id + '.obj'), 'utf8').split('\n')
  for (const line of lines) {
    if (line.startsWith('v ')) {
      const p = line.trim().split(/\s+/).slice(1, 4).map(Number)
      const k = p.join(',')
      let index = map.get(k)
      if (index === undefined) {
        index = v.length
        map.set(k, index)
        v.push(project([p[0], p[1], p[2]]))
        adj.push([])
      }
      remap.push(index)
    }
    if (line.startsWith('f ')) {
      const face = line
        .trim()
        .split(/\s+/)
        .slice(1)
        .map((q) => remap[parseInt(q)])
      if (face.length !== 3 || face.some((v) => v === undefined || v < 0))
        throw Error('Invalid triangle in FJ' + id)
      if (new Set(face).size < 3) continue
      f.push([face[0], face[1], face[2]])
      for (const a of face) for (const b of face) if (a !== b) adj[a].push(b)
    }
  }
  let verts = v
  for (let n = 0; n < rounds; n++)
    for (const r of [0.49, id < 2500 ? -0.382 : -0.443]) {
      const prev = verts
      verts = prev.map((p, i) =>
        !adj[i].length
          ? p
          : mapVector(
              p,
              (x, j) => x + r * (adj[i].reduce((s, k) => s + prev[k][j], 0) / adj[i].length - x),
            ),
      )
    }
  return { verts, f }
}
// The three separate atlas sections have closed, non-matching caps. A continuous
// sweep follows measured centers and radii from FJ3413, FJ3411 and FJ3427.
function aorticSurface(): Surface {
  const profile = [
    [691, 521, 63, 53],
    [675, 490, 93, 66],
    [639, 429, 151, 75],
    [614, 369, 199, 74],
    [613, 314, 245, 73],
    [635, 263, 274, 73],
    [709, 206, 287, 75],
    [802, 166, 257, 75],
    [872, 149, 209, 74],
    [916, 153, 146, 72],
    [940, 180, 65, 68],
    [946, 221, -21, 65],
    [938, 298, -120, 64],
    [924, 357, -171, 63],
  ]
  const rail = new CatmullRomCurve3(
    profile.map(([x, y, z]) => new Vector3(x, y, z)),
    false,
    'centripetal',
  )
  const n = 86,
    m = 48,
    verts: Vertex[] = [],
    f: Triangle[] = []
  const par = rail.computeFrenetFrames(n, false)
  for (let j = 0; j <= n; j++) {
    const t = j / n,
      c = rail.getPointAt(t),
      u = rail.getUtoTmapping(t, t * rail.getLength()) * (profile.length - 1)
    const i = Math.min(Math.floor(u), profile.length - 2)
    const r = profile[i][3] + (profile[i + 1][3] - profile[i][3]) * (u - i)
    for (let l = 0; l < m; l++) {
      const a = (l * Math.PI * 2) / m
      verts.push(
        c
          .clone()
          .addScaledVector(par.normals[j], Math.cos(a) * r)
          .addScaledVector(par.binormals[j], Math.sin(a) * r)
          .toArray(),
      )
      if (j) {
        const p = (j - 1) * m + l,
          q = (j - 1) * m + ((l + 1) % m)
        f.push([p, p + m, q], [q, p + m, q + m])
      }
    }
  }
  return { verts, f }
}
// Clip vessel ends against oblique planes before packing, with shared cut vertices.
const planes: Partial<Record<number, (v: Vertex) => number>> = {
  3645: ([, y, z]) => 157 + (z - 226) * 0.78 - y,
  2955: ([x, y]) => y + 0.6 * (x - 980) - 512,
  3427: ([x, y, z]) => y - 0.82 * (z + 166) - 0.26 * (x - 928) - 350,
  2924: ([x, y, z]) => x + 0.47 * (y - 360) + 0.43 * (z - 88) - 1063,
  3019: ([x]) => 425 - x,
  3441: ([, y, z]) => y - (z + 370) - 733,
}
function packLayer(group: keyof HeartModel, ids: Part[]): PackedMesh {
  const pos: number[] = [],
    idx: number[] = [],
    keys: number[] = [],
    rims: number[] = []
  const segments = new Map<number, [number, number]>()
  for (const [id, kind] of ids) {
    if (id === 3413 || id === 3427) continue
    const first = keys.length
    const { verts, f } = id === 3411 ? aorticSurface() : load(id, id <= 2425 ? 6 : 4)
    const dist = planes[id] || (() => -1)
    const inds = new Map<string, number>()
    function get(p: Vertex) {
      const quantized = p.map((x) => Math.round(x * 24))
      const k = quantized.join(',')
      const found = inds.get(k)
      if (found !== undefined) return found
      const index = pos.length / 3
      inds.set(k, index)
      pos.push(...quantized)
      keys.push(kind)
      rims.push(
        planes[id]
          ? Math.round(255 * Math.max(0, 1 + dist(p) / 44))
          : id === 3411
            ? Math.round(
                255 * Math.max(0, Math.min(1, 1 - (357 - p[1] - 0.84 * (-171 - p[2])) / 42)),
              )
            : 0,
      )
      return index
    }
    for (const face of f) {
      const poly = []
      for (let j = 0; j < 3; j++) {
        const a = verts[face[j]],
          b = verts[face[(j + 1) % 3]],
          u = dist(a),
          w = dist(b)
        if (u <= 0) poly.push(get(a))
        if (u > 0 !== w > 0) poly.push(get(mapVector(a, (x, k) => x + ((b[k] - x) * u) / (u - w))))
      }
      for (let k = 1; k < poly.length - 1; k++) idx.push(poly[0], poly[k], poly[k + 1])
    }
    if (group === 'coronary') segments.set(id, [first, keys.length])
  }
  if (pos.some((x) => !Number.isFinite(x) || Math.abs(x) > 32766) || keys.length > 65535)
    throw Error('quantization overflow')
  const b64 = (arr: Int16Array | Uint16Array | Uint8Array) =>
    Buffer.from(arr.buffer).toString('base64')
  console.log(group, keys.length, idx.length / 3)
  return {
    pos: b64(new Int16Array(pos)),
    idx: b64(new Uint16Array(idx)),
    k: b64(new Uint8Array(keys)),
    rims: b64(group === 'coronary' ? coronaryBands(pos, idx, segments) : new Uint8Array(rims)),
    ids: ids.map((k) => k[0]),
  }
}
// BodyParts3D FMA part_of names in the OBJ headers determine the territory.
// Odd kinds keep the brighter trunk shading. The third field identifies the
// upstream segment, or the proximal cap in the original atlas mm coordinates.
const coronaries: [id: number, kind: number, upstream: number | Vertex][] = [
  [2737, 15, [23.4, -119, 1259]], // Left main
  [2631, 9, 2737], // LAD
  [2633, 10, 2642],
  [2634, 10, 2633],
  [2635, 10, 2631],
  [2636, 10, 2635],
  [2641, 10, 2631],
  [2642, 10, 2631],
  [2643, 10, 2631],
  [2645, 10, 2631],
  [2646, 10, 2631],
  [2647, 10, 2641],
  [2649, 13, 2737], // Circumflex
  [2650, 14, 2649],
  [2651, 14, 2650],
  [2652, 14, 2651],
  [2692, 11, 2723], // Posterior descending (RCA in this atlas)
  [2693, 12, 2723],
  [2694, 12, 2693],
  [2695, 12, 2693],
  [2696, 12, 2692],
  [2667, 12, 2672],
  [2668, 12, 2667],
  [2670, 12, 2723],
  [2671, 12, 2723],
  [2672, 12, 2723],
  [2673, 12, 2671],
  [2674, 12, 2672],
  [2676, 12, 2670],
  [2714, 12, 2723],
  [2715, 12, 2714],
  [2716, 12, 2714],
  [2717, 12, 2714],
  [2719, 12, 2714],
  [2723, 11, [5, -132, 1248]], // RCA
]
function coronaryBands(pos: number[], idx: number[], segments: Map<number, [number, number]>) {
  const points = Array.from({ length: pos.length / 3 }, (_, i) =>
    new Vector3().fromArray(pos, i * 3).divideScalar(24),
  )
  const links = points.map(() => new Set<number>())
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i],
      b = idx[i + 1],
      c = idx[i + 2]
    links[a].add(b).add(c)
    links[b].add(c).add(a)
    links[c].add(a).add(b)
  }
  const distances = new Float64Array(points.length).fill(Infinity)
  const queue: number[] = []
  for (const [id, , upstream] of coronaries) {
    const [begin, end] = segments.get(id)!
    if (typeof upstream !== 'number') {
      const root = new Vector3(...project(upstream))
      let seed = begin
      for (let i = begin + 1; i < end; i++)
        if (points[i].distanceToSquared(root) < points[seed].distanceToSquared(root)) seed = i
      distances[seed] = 0
      queue.push(seed)
      continue
    }
    // The OBJ surfaces overlap but share no vertices. Connect all contacts
    // within 1 mm of the parent so the two sides of a fork stay in phase.
    const [first, last] = segments.get(upstream)!
    let from = first,
      to = begin,
      shortest = Infinity
    for (let i = first; i < last; i++) {
      for (let j = begin; j < end; j++) {
        const d = points[i].distanceToSquared(points[j])
        if (d <= unitsPerMm ** 2) links[i].add(j)
        if (d < shortest) {
          shortest = d
          from = i
          to = j
        }
      }
    }
    // The atlas has gaps between LCx segments FJ2649–2652. Bridge only in
    // the distance graph, retaining the actual gap in the path length.
    if (shortest > unitsPerMm ** 2) links[from].add(to)
  }
  // Relax weighted triangle edges from both ostia. Reuse the unused rim
  // channel for distance (0–320 mm) so the renderer needs no extra buffers.
  for (const i of queue) {
    for (const j of links[i]) {
      const d = distances[i] + points[i].distanceTo(points[j])
      if (d >= distances[j]) continue
      distances[j] = d
      queue.push(j)
    }
  }
  return Uint8Array.from(distances, (d) => {
    const mm = d / unitsPerMm
    if (mm > 320) throw Error('Unreachable coronary surface or path longer than 320 mm')
    return Math.round((mm * 255) / 320)
  })
}
const model: HeartModel = {
  wall: packLayer('wall', [
    [2428, 0],
    [2438, 1],
    [2439, 2],
  ]),
  cavity: packLayer('cavity', [
    [2422, 3],
    [2423, 4],
    [2424, 5],
    [2425, 6],
  ]),
  vessels: packLayer(
    'vessels',
    [3411, 3413, 3427, 2966, 3019, 2924, 3645, 3441, 2925, 2955, 3020, 3040].map((i) => [
      i,
      [2966, 3019, 2924, 3645, 3441].includes(i) ? 7 : 8,
    ]),
  ),
  coronary: packLayer(
    'coronary',
    coronaries.map(([id, kind]) => [id, kind]),
  ),
}
const file = path.join(root, 'heart.json')
const content = JSON.stringify(model)
if (process.argv.includes('--check')) {
  if (content !== (await Bun.file(file).text()))
    throw new Error('heart.json is stale. Regenerate it with bun run mesh.')
  console.log('Verified heart.json')
} else {
  await Bun.write(file, content)
}
