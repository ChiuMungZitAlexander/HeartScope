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
function project([x, y, z]: Vertex): Vertex {
  x -= 18
  y += 122
  z -= 1224
  const a = cos(az) * x + sin(az) * y
  const b = -sin(az) * sin(el) * x + cos(az) * sin(el) * y + cos(el) * z
  const c = sin(az) * cos(el) * x - cos(az) * cos(el) * y + sin(el) * z
  return [
    677 + 5.97 * (a * cos(roll) + b * sin(roll)),
    597 - 5.97 * (b * cos(roll) - a * sin(roll)),
    5.97 * c,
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
  for (const [id, kind] of ids) {
    if (id === 3413 || id === 3427) continue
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
    rims: b64(new Uint8Array(rims)),
    ids: ids.map((k) => k[0]),
  }
}
const coronaries = [
  2737, 2631, 2633, 2634, 2635, 2636, 2641, 2642, 2643, 2645, 2646, 2647, 2649, 2650, 2651, 2652,
  2692, 2693, 2694, 2695, 2696, 2667, 2668, 2670, 2671, 2672, 2673, 2674, 2676, 2714, 2715, 2716,
  2717, 2719, 2723,
]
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
    coronaries.map((i) => [i, [2631, 2649, 2723, 2737, 2692].includes(i) ? 9 : 10]),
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
