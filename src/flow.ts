import type { Object3D } from 'three'
import type { Coordinates, Drawing, Point } from './anatomy.ts'
import type { MotionState } from './cycle.ts'
import type { ValveState } from './hemodynamics.ts'

type ValveSpec = [name: string, leaflets: 2 | 3, radiusX: number, radiusY: number, rotation: number]
interface RouteSpec {
  aperture?: ValveSpec
  valveId: keyof ValveState
  pulmonaryRight?: boolean
  slot: number
  count: number
  seed: number
  spread: number
  path: Coordinates[]
}

// Anatomical coordinates use the oblique frame of the parent heart rig.
// Inspecting the FJ2422–25 cavities, valve leaflets and vessel roots in that
// frame sets the annulus centers. The leaflet surfaces themselves are schematic.
export function makeFlow(THREE: Drawing, root: Object3D, point: Point) {
  const {
    Vector3,
    Group,
    BufferGeometry,
    BufferAttribute,
    Mesh,
    ShaderMaterial,
    DoubleSide,
    DynamicDrawUsage,
    CatmullRomCurve3,
    Matrix4,
  } = THREE
  const valves = new Group(),
    blood = new Group()
  valves.name = '瓣膜'
  blood.name = '心腔血流'
  root.add(valves, blood)
  const clamp = (x: number) => Math.min(1, Math.max(0, x))
  function smooth(lo: number, hi: number, x: number) {
    const v = clamp((x - lo) / (hi - lo))
    return v * v * (3 - 2 * v)
  }

  // Free edges meet on a Y (three cusps) or a line (two leaflets).
  // Commissures stay attached. Opening rolls each cusp toward the rim and
  // moves its free edge downstream. Local +Z always points with the flow.
  function valve(out: boolean, right: boolean, [name, n, rx, ry, rotation]: ValveSpec) {
    const closed: number[] = [],
      opened: number[] = [],
      uv: number[] = [],
      index: number[] = []
    const slices = 48,
      rows = 15
    for (let l = 0; l < n; l++) {
      const center = rotation + (2 * Math.PI * l) / n
      for (let j = 0; j <= slices; j++) {
        const u = (j * 2) / slices - 1
        const angle = center + (Math.PI * u) / n
        const seam = center + (Math.PI * Math.sign(u)) / n
        const x = Math.cos(angle),
          y = Math.sin(angle)
        const m = Math.pow(Math.abs(u), 1.2)
        const f = Math.max(0, 1 - u * u)
        for (let k = 0; k <= rows; k++) {
          const v = k / rows
          const a = closed.length / 3
          const bow = Math.sin(v * Math.PI) * f
          const base = out ? 0.27 * u * u : -0.075 * Math.cos(2 * angle) + 0.075 * u * u
          const tip = out
            ? 0.41 - 0.14 * m
            : 0.09 * (1 - m) + (0.075 - 0.075 * Math.cos(2 * seam)) * m
          const bulge = out ? -0.32 : -0.17
          closed.push(
            x * (1 - v) + Math.cos(seam) * m * v,
            y * (1 - v) + Math.sin(seam) * m * v,
            base * (1 - v) + tip * v + bulge * bow,
          )
          const ro = 1 - (out ? 0.23 : 0.38) * v * f - 0.085 * bow
          opened.push(ro * x, ro * y, base + v * (out ? 0.89 : 0.8) * f - 0.08 * bow)
          uv.push(j / slices, v)
          if (j < slices && k < rows) {
            const b = a + rows + 1
            index.push(a, b, b + 1, a, b + 1, a + 1)
          }
        }
      }
    }
    const geo = new BufferGeometry()
    geo.setAttribute('position', new BufferAttribute(new Float32Array(closed), 3))
    geo.setAttribute('opened', new BufferAttribute(new Float32Array(opened), 3))
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
    geo.setIndex(index)
    const mat = new ShaderMaterial({
      transparent: true,
      side: DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
      uniforms: { aperture: { value: 0 }, cool: { value: right ? 1 : 0 } },
      vertexShader: `
        attribute vec3 opened;
        uniform float aperture;
        varying vec2 leaf;
        varying vec3 eye;
        void main(){
          vec4 p = modelViewMatrix * vec4(mix(position,opened,aperture),1.);
          eye=p.xyz;
          leaf=uv;
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader: `
        varying vec2 leaf;
        varying vec3 eye;
        uniform float cool;
        void main(){
          vec3 n=normalize(cross(dFdx(eye),dFdy(eye)));
          vec3 dark=mix(vec3(.50,.235,.31),vec3(.165,.36,.49),cool);
          vec3 pale=mix(vec3(1.,.85,.85),vec3(.77,.93,1.),cool);
          float diffuse=abs(dot(n,vec3(-.39,.57,.72)));
          float sheen=pow(abs(dot(n,vec3(-.25,.36,.89))),11.);
          float fold=sin(3.14159*leaf.x);
          float band=clamp(fwidth(leaf.y)*1.1,.042,.19);
          float edge=1.-smoothstep(.0,band,min(leaf.y,1.-leaf.y));
          vec3 tint=mix(dark,pale,.16+.34*diffuse+.15*fold+.19*sheen);
          tint=mix(tint,pale,.94*edge);
          gl_FragColor=vec4(tint,.72+.21*edge);
        }`,
    })
    const mesh = new Mesh(geo, mat)
    mesh.name = name
    mesh.frustumCulled = false
    mesh.renderOrder = 41
    valves.add(mesh)
    return { mesh, rx, ry }
  }

  // Fourth coordinate identifies a deformation field. The inlet and outlet
  // paths belong to the same cycle state as the myocardial displacement.
  const trunk: Coordinates[] = [
    [594, 836, 46, 1],
    [562, 774, 103, 1],
    [558, 700, 132, 1],
    [580, 638, 166, 1],
    [612, 593, 203, 1],
    [648, 552, 244, 3],
    [670, 493, 283, 3],
    [696, 429, 285, 3],
    [727, 368, 262, 3],
  ]
  const specs: RouteSpec[] = [
    {
      valveId: 'tricuspid',
      slot: 4,
      aperture: ['三尖瓣', 3, 60, 50, -0.2],
      count: 12,
      seed: 1,
      spread: 37,
      path: [
        [537, 301, 55],
        [512, 363, -24],
        [508, 424, -87],
        [508, 480, -92],
        [518, 540, -56],
        [522, 600, -8, 1],
        [521, 669, 24, 1],
        [553, 747, 34, 1],
        [594, 818, 49, 1],
        [634, 860, 51, 1],
      ],
    },
    {
      valveId: 'mitral',
      slot: 4,
      aperture: ['二尖瓣', 2, 59, 48, Math.PI / 2 - 0.19],
      count: 12,
      seed: 2,
      spread: 37,
      path: [
        [744, 320, -91],
        [768, 367, -82],
        [797, 413, -100],
        [810, 464, -115],
        [815, 516, -86],
        [823, 580, -40, 2],
        [837, 653, -5, 2],
        [828, 737, 18, 2],
        [803, 805, 51, 2],
        [783, 862, 64, 2],
      ],
    },
    {
      valveId: 'aortic',
      slot: 5,
      aperture: ['主动脉瓣', 3, 36, 35, 0.38],
      count: 16,
      seed: 3,
      spread: 28,
      path: [
        [788, 862, 79, 2],
        [776, 765, 85, 2],
        [764, 688, 55, 2],
        [739, 615, 29, 2],
        [715, 554, 42, 2],
        [688, 506, 78, 3],
        [655, 453, 125, 3],
        [623, 387, 179, 3],
        [612, 323, 243, 3],
        [634, 261, 281, 3],
        [711, 208, 295, 3],
        [793, 171, 262, 3],
        [869, 151, 206, 3],
        [925, 156, 138, 3],
      ],
    },
    {
      valveId: 'pulmonary',
      slot: 5,
      aperture: ['肺动脉瓣', 3, 40, 38, -0.15],
      count: 8,
      seed: 4,
      spread: 26,
      path: [
        ...trunk,
        [806, 322, 233, 3],
        [898, 308, 181, 3],
        [982, 315, 133, 3],
        [1048, 355, 94, 3],
      ],
    },
    {
      valveId: 'pulmonary',
      slot: 5,
      count: 8,
      seed: 5,
      spread: 26,
      pulmonaryRight: true,
      path: [
        ...trunk,
        [721, 308, 188, 3],
        [670, 259, 115, 3],
        [617, 221, 44, 3],
        [562, 189, -21, 3],
        [516, 174, -140, 3],
      ],
    },
  ]
  const routes = specs.map((r) => {
    const pulmonary = r.valveId === 'pulmonary'
    const right = pulmonary || r.valveId === 'tricuspid'
    const out = pulmonary || r.valveId === 'aortic'
    const opening = r.aperture ? valve(out, right, r.aperture) : undefined
    const curve = new CatmullRomCurve3(
      r.path.map((p) => point(...p)),
      false,
      'catmullrom',
      0.5,
    )
    // Transport lateral directions parallel to each curve so that the streams
    // stay separated around bends and converge through the moving orifice.
    const x = r.path.map(() => new Vector3())
    const y = r.path.map(() => new Vector3())
    const z = r.path.map(() => new Vector3())
    // One head crosses the orifice per 5 mL, centered in each 5 mL interval.
    // Interleave the two pulmonary branches on one transport scale.
    const count = pulmonary ? 2 * r.count : r.count
    const orifice = r.slot / (r.path.length - 1)
    const lanes = Array.from({ length: r.count }, (_, i) => {
      const order = pulmonary ? 2 * i + (r.pulmonaryRight ? 1 : 0) : i
      const a = i * 2.4 + r.seed,
        d = 0.38 + (0.55 * ((i * 5 + 3) % 11)) / 10
      return {
        x: d * Math.cos(a),
        y: d * Math.sin(a),
        offset: 1 + orifice - (order + 0.5) / count,
        size: 0.98 + 0.17 * Math.sin(i * 5 + r.seed),
      }
    })
    return { ...r, valve: opening, right, out, curve, x, y, z, lanes, cycleMl: 5 * count }
  })
  type Route = (typeof routes)[number]
  const orientation = new Matrix4()
  function rig(r: Route, move: Point, s: Pick<MotionState, 'k'>, op: number) {
    const p = r.curve.points
    const end = p.length - 1,
      h = r.slot
    for (let j = 0; j <= end; j++) p[j].copy(move(...r.path[j]))
    for (let j = 0; j <= end; j++)
      r.z[j].subVectors(p[Math.min(j + 1, end)], p[Math.max(j - 1, 0)]).normalize()
    // Walk from the valve to the distal end, then upstream from the valve.
    for (let j = 0; j <= end; j++) {
      const i = h + j <= end ? h + j : end - j
      const x = r.x[i],
        z = r.z[i]
      if (i === h) x.set(1, 0, 0)
      else x.copy(r.x[i < h ? i + 1 : i - 1])
      x.addScaledVector(z, -x.dot(z)).normalize()
      r.y[i].crossVectors(z, x)
    }
    if (r.valve) {
      const { mesh, rx, ry } = r.valve
      const size = 1 - s.k * (r.out ? 0.065 : 0.12)
      mesh.position.copy(p[h])
      mesh.quaternion.setFromRotationMatrix(orientation.makeBasis(r.x[h], r.y[h], r.z[h]))
      mesh.scale.set(rx * size, ry * size, ry * size)
      mesh.material.uniforms.aperture.value = op
    }
  }

  // Each highlight is a camera-facing feathered dot and a curved, tapered
  // strip sampled in 3D. All strips and heads share one dynamic draw call.
  const seg = 7,
    verts = (seg + 1) * 2 + 4
  const capacity = routes.reduce((n, r) => n + r.count, 0) * verts
  const particles = new BufferGeometry()
  const attr = (name: string, n: number) => {
    const a = new BufferAttribute(new Float32Array(n * capacity), n).setUsage(DynamicDrawUsage)
    particles.setAttribute(name, a)
    return a
  }
  const pos = attr('position', 3),
    tangent = attr('direction', 3),
    data = attr('glyph', 4)
  const distal = attr('distalRight', 1)
  const indices: number[] = []
  for (let v = 0; v < capacity; v += verts) {
    for (let j = 0; j < seg; j++) {
      const k = v + 2 * j
      indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
    }
    const head = v + 2 * (seg + 1)
    indices.push(head, head + 1, head + 2, head + 2, head + 1, head + 3)
  }
  particles.setIndex(indices)
  const ink = new ShaderMaterial({
    side: DoubleSide,
    transparent: true,
    forceSinglePass: true,
    toneMapped: false,
    depthWrite: false,
    vertexShader: `
      attribute vec3 direction;
      attribute vec4 glyph;
      attribute float distalRight;
      varying vec4 info;
      void main(){
        vec4 p = modelViewMatrix * vec4(position,1.);
        vec3 t = mat3(modelViewMatrix)*direction;
        bool dotHead = glyph.z<0.;
        float scale = length(modelViewMatrix[0].xyz);
        if(dotHead){
          p.xy += glyph.xy*(-glyph.z)*scale;
        } else {
          if(projectionMatrix[2][3]<0.) t.xy -= p.xy*(t.z/p.z);
          vec2 side = vec2(-t.y,t.x) / max(length(t.xy),.0001);
          p.xy += side*glyph.x*glyph.z*(.47+.53*glyph.y)*scale;
        }
        info=glyph;
        // The distal right pulmonary artery runs behind the ascending aorta
        // and superior vena cava. Restore full intensity from the rear.
        float anterior=smoothstep(-.16,.52,modelViewMatrix[2].z/scale);
        float zView=(mat3(modelViewMatrix)*position).z/scale;
        float farBranch=1.-smoothstep(115.,255.,zView);
        info.w*=1.-.84*anterior*distalRight*farBranch;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      varying vec4 info;
      void main(){
        float alpha=abs(info.w);
        vec3 hue=info.w>0.?vec3(.29,.91,1.):vec3(1.,.50,.59);
        if(info.z<0.){
          float r=length(info.xy);
          float disc=1.-smoothstep(.175,.28,r);
          float core=1.-smoothstep(.02,.21,r);
          hue=mix(hue,vec3(1.),.88*core);
          alpha*=disc+(1.-disc)*.52*exp(-5.6*r*r);
        } else {
          float d=abs(info.x);
          alpha*=pow(max(info.y,.0),.72)*(.82*exp(-9.*d*d)+.13*exp(-2.6*d*d));
          hue=mix(hue,vec3(1.),.23);
        }
        gl_FragColor=vec4(hue,alpha);
      }`,
  })
  const marks = new Mesh(particles, ink)
  marks.name = '血流示踪粒子'
  marks.frustumCulled = false
  marks.renderOrder = 42
  blood.add(marks)

  const samples = Array.from({ length: seg + 1 }, () => new Vector3()),
    v = new Vector3()
  let cursor = 0
  function stream(r: Route, op: number, transport: number, flow: number) {
    // Only brightness and tail length saturate at 500 mL/s. Position is an
    // absolute function of transported mL, including when seeking in reverse.
    const speed = clamp(flow / 500)
    const visibility = Math.sqrt(op) * (0.32 + 0.68 * Math.sqrt(speed))
    const n = r.path.length - 1
    const advance = transport / r.cycleMl
    for (const lane of r.lanes) {
      const u = (lane.offset + advance) % 1
      const alpha = visibility * smooth(0, 0.115, u) * (1 - smooth(0.88, 1, u))
      if (alpha <= 0) continue
      const tail = Math.min(u, (r.out ? 0.023 : 0.028) + speed * 0.046)
      for (let i = 0; i <= seg; i++) {
        const t = u - tail * (1 - i / seg)
        const knot = t * n,
          j = Math.min(n - 1, Math.floor(knot)),
          f = knot - j
        const throat = 1 - smooth(0.16, 1.65, Math.abs(knot - r.slot))
        const width = r.spread * (1 - throat * (1 - op * 0.45))
        const p = r.curve.getPoint(t, samples[i])
        p.addScaledVector(v.lerpVectors(r.x[j], r.x[j + 1], f), lane.x * width).addScaledVector(
          v.lerpVectors(r.y[j], r.y[j + 1], f),
          lane.y * width,
        )
      }
      const opacity = alpha * (r.right ? 1 : -1)
      distal.array.fill(r.pulmonaryRight ? smooth(0.58, 0.7, u) : 0, cursor, cursor + verts)
      for (let i = 0; i <= seg; i++) {
        const p = samples[i]
        v.subVectors(samples[Math.min(i + 1, seg)], samples[Math.max(i - 1, 0)])
        for (let j = 0; j < 2; j++, cursor++) {
          pos.setXYZ(cursor, p.x, p.y, p.z)
          tangent.setXYZ(cursor, v.x, v.y, v.z)
          data.setXYZW(cursor, 2 * j - 1, i / seg, lane.size * 5.9, opacity)
        }
      }
      const p = samples[seg]
      for (let i = 0; i < 4; i++, cursor++) {
        pos.setXYZ(cursor, p.x, p.y, p.z)
        data.setXYZW(cursor, i % 2 ? 1 : -1, i < 2 ? -1 : 1, -lane.size * 18, opacity)
      }
    }
  }
  function update(s: MotionState, move: Point, state: ValveState) {
    cursor = 0
    for (const r of routes) {
      const side = r.right && s.rv ? s.rv : s
      const { opening, flow, transport } = state[r.valveId]
      const show = blood.visible && opening > 0 && flow > 0
      if (!show && !(valves.visible && r.valve)) continue
      rig(r, move, side, opening)
      if (show) stream(r, opening, transport, flow)
    }
    marks.visible = cursor > 0
    particles.setDrawRange(0, (cursor / verts) * (seg + 1) * 6)
    if (cursor) {
      pos.needsUpdate = true
      tangent.needsUpdate = true
      data.needsUpdate = true
      distal.needsUpdate = true
    }
  }
  return { valves, blood, update }
}
