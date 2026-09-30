import * as T from 'three'
import { phases } from './cycle.ts'
import {
  AF_SITE,
  AV_NODE,
  BLOCK_SITE,
  FLUTTER_SITE,
  HIS_SITE,
  LEFT_BLOCK_SITE,
  PAC_SITE,
  PVC_SITE,
  SA_NODE,
  flutterDelay,
  pacDelay,
  pvcDelay,
  waveletTime,
} from './electric.ts'
import { $, context2d } from './dom.ts'
import { FLUTTER_PEAK, LBBB_R, QRS_START, R_PRIME } from './leads.ts'
import type { Coordinates, LayerOptions, Project } from './anatomy.ts'
import type { Rhythm } from './rhythm.ts'
import type { Artery } from './perfusion.ts'
import { arteries, territories } from './territories.ts'
import { stenosisSites } from './stenosis-render.ts'
import type { Transit } from './network.ts'

export interface ViewState {
  q: T.Quaternion
  zoom: number
  dx: number
  dy: number
}

interface Pointer {
  x: number
  y: number
  pan: boolean
  moved: boolean
}

const bound = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
function axis(x: number, y: number, z: number, r: number) {
  return new T.Quaternion().setFromAxisAngle(new T.Vector3(x, y, z), r)
}
// Convert the oblique atlas frame to a conventional anterior or posterior view.
function anatomical(reverse: boolean) {
  const { sin, cos, PI } = Math,
    a = PI / 5,
    b = (47 * PI) / 180,
    c = (2 * PI) / 180
  const right = new T.Vector3(cos(a), sin(a), 0)
  const up = new T.Vector3(-sin(a) * sin(b), cos(a) * sin(b), cos(b))
  const front = right.clone().cross(up)
  const R = right.clone().multiplyScalar(cos(c)).addScaledVector(up, sin(c))
  const U = up.clone().multiplyScalar(cos(c)).addScaledVector(right, -sin(c))
  const matrix = new T.Matrix4().makeBasis(R, U, front)
  return new T.Quaternion().setFromRotationMatrix(
    new T.Matrix4()
      .makeRotationZ(reverse ? Math.PI : 0)
      .premultiply(new T.Matrix4().makeRotationX(-Math.PI / 2))
      .multiply(matrix),
  )
}
export function navigation(
  primary: HTMLCanvasElement,
  change: () => void,
  peer?: HTMLCanvasElement,
): ViewState {
  const visibleCanvas = () => (primary.clientWidth ? primary : (peer ?? primary))
  const view: ViewState = { q: new T.Quaternion(), zoom: 1, dx: 0, dy: 0 }
  const targets = [view.q.clone(), anatomical(false), anatomical(true)]
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-view]'))
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let transition = 0
  const select = (i: number) =>
    buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)))
  function refresh() {
    const canvas = visibleCanvas()
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    view.dx = bound(view.dx, -w * 0.47, w * 0.47)
    view.dy = bound(view.dy, -h * 0.47, h * 0.47)
    $('scale').textContent = Math.round(view.zoom * 100) + '%'
    change()
  }
  function reset(i: number) {
    const serial = ++transition,
      a = view.q.clone(),
      { dx, dy, zoom } = view,
      t0 = performance.now()
    select(i)
    function tick(now: number) {
      if (serial !== transition) return
      const x = reduced.matches ? 1 : bound((now - t0) / 360, 0, 1),
        t = x * x * (3 - 2 * x)
      view.q.slerpQuaternions(a, targets[i], t)
      view.zoom = zoom + (1 - zoom) * t
      view.dx = dx * (1 - t)
      view.dy = dy * (1 - t)
      refresh()
      if (x < 1) requestAnimationFrame(tick)
    }
    tick(t0)
  }
  function zoom(f: number, x = 0, y = 0) {
    ++transition
    const z = bound(view.zoom * f, 0.52, 4)
    view.dx = x + ((view.dx - x) * z) / view.zoom
    view.dy = y + ((view.dy - y) * z) / view.zoom
    view.zoom = z
    refresh()
  }
  function rotate(x: number, y: number) {
    ++transition
    select(-1)
    const canvas = visibleCanvas()
    const scale = 3.4 / Math.min(canvas.clientWidth, canvas.clientHeight)
    view.q
      .premultiply(axis(1, 0, 0, y * scale))
      .premultiply(axis(0, 1, 0, x * scale))
      .normalize()
    refresh()
  }
  // One shared camera, with pointer capture and pinch state per viewport.
  function bind(canvas: HTMLCanvasElement) {
    const pointers = new Map<number, Pointer>()
    const pair = (): [number, number, number] => {
      const [a, b] = [...pointers.values()]
      return [(a.x + b.x) * 0.5, (a.y + b.y) * 0.5, Math.max(2, Math.hypot(b.x - a.x, b.y - a.y))]
    }
    let tap: { t: number; x: number; y: number } | null = null
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button > 2) return
      ++transition
      canvas.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        pan: e.button !== 0 || e.shiftKey,
        moved: false,
      })
      if (pointers.size > 1) {
        tap = null
        for (const p of pointers.values()) p.moved = true
      }
    })
    canvas.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId)
      if (!p) return
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y
      const prev = pointers.size === 2 ? pair() : null
      if (dx || dy) p.moved = true
      p.x = e.clientX
      p.y = e.clientY
      if (prev) {
        const [x, y, dist] = pair(),
          r = canvas.getBoundingClientRect()
        view.dx += x - prev[0]
        view.dy += y - prev[1]
        zoom(dist / prev[2], x - r.left - r.width * 0.5, y - r.top - r.height * 0.5)
      } else if (pointers.size === 1) {
        if (p.pan || e.shiftKey) {
          view.dx += dx
          view.dy += dy
          refresh()
        } else rotate(dx, dy)
      }
    })
    function release(e: PointerEvent) {
      const p = pointers.get(e.pointerId)
      if (e.type === 'pointerup' && p && !p.moved && e.pointerType === 'touch') {
        if (tap && performance.now() - tap.t < 340 && Math.hypot(tap.x - p.x, tap.y - p.y) < 36) {
          reset(0)
          tap = null
        } else tap = { t: performance.now(), x: p.x, y: p.y }
      }
      pointers.delete(e.pointerId)
    }
    for (const evt of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      canvas.addEventListener(evt, release)
    canvas.addEventListener('dblclick', () => reset(0))
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        const r = canvas.getBoundingClientRect(),
          dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1)
        zoom(
          Math.exp(-bound(dy, -170, 170) * (e.ctrlKey ? 0.009 : 0.00155)),
          e.clientX - r.left - r.width * 0.5,
          e.clientY - r.top - r.height * 0.5,
        )
      },
      { passive: false },
    )
    canvas.addEventListener('keydown', (e) => {
      const p = { ArrowLeft: [-30, 0], ArrowRight: [30, 0], ArrowUp: [0, -30], ArrowDown: [0, 30] }[
        e.key
      ]
      if (p) {
        rotate(p[0], p[1])
        e.preventDefault()
        e.stopPropagation()
      }
    })
  }
  bind(primary)
  if (peer) bind(peer)
  $('home').onclick = () => reset(0)
  $('plus').onclick = () => zoom(1.2)
  $('minus').onclick = () => zoom(1 / 1.2)
  buttons.forEach((b, i) => (b.onclick = () => reset(i)))
  if (matchMedia('(pointer: coarse)').matches)
    $('gestures').textContent = '轻点标注定位　拖动旋转　双指缩放'
  return view
}

type Site = 'av' | 'rightBundle' | 'leftBundle' | 'freeWall'
type Annotation = [
  name: string,
  abbr: string,
  coords: Coordinates,
  color: 0 | 1 | 2 | 3,
  ms: number,
  site?: Site,
]
interface HitBox {
  site: Site | undefined
  artery: Artery | undefined
  name: string
  x: number
  y: number
  w: number
  h: number
  ms: number
}

// Each label jumps on its own heart's physical clock. A conducting branch
// follows its path. A block marker points to the associated ECG finding.
export function landmarks(clock: Rhythm, time = 0, plain = false) {
  const { condition, sequence, fromRef: at } = clock
  const frame = sequence?.frame(time)
  const activation = frame?.activation ?? clock.activation
  const atrialOrigin = frame ? time - frame.atrialMs : 0
  const pac = frame?.atrialEctopic
  const ventricular = frame?.ventricularEctopic
  const ventricularOnset =
    frame && ventricular ? time - (frame.ventricularMs - activation.qrsStart) : 0
  const atrialArrhythmia = condition === 'af' || condition === 'afl'
  // Keep all four chamber names on screen during a dropped beat in the
  // introductory view. Their links point to the next conducted impulse.
  const ventricularOrigin =
    sequence && (condition === 'complete' || atrialArrhythmia || (plain && frame?.dropped))
      ? sequence.jump(time, QRS_START) - activation.qrsStart
      : atrialOrigin
  const mechanical = (ref: number) =>
    sequence ? sequence.jump(time, ref, true) : clock.mechanicalTime(ref)
  const { paths } = activation
  const along = (span: Transit, fraction: number) => span.start + (span.end - span.start) * fraction
  function lateTime(peak: number) {
    const time = at(peak),
      wall = paths.freeWall
    return wall && (time < wall.start || time > wall.end) ? along(wall, 0.5) : time
  }
  const ra = [475, 405, 18] as const,
    la = [875, 431, -45] as const
  const rv = [527, 699, 84, 1] as const,
    lv = [831, 707, 48, 2] as const
  function inAtrium(point: Coordinates, left: boolean) {
    if (condition === 'af' && sequence)
      return waveletTime(time, sequence.period, left ? 4 : 0, point)
    if (condition === 'afl') return atrialOrigin + flutterDelay(point, left)
    if (pac) return atrialOrigin + pacDelay(point)
    return atrialOrigin + (left ? along(paths.interatrial, 0.83) : along(paths.internodal, 0.5))
  }
  const chambers: Annotation[] = [
    ['右心房', 'RA', ra, 0, inAtrium(ra, false)],
    ['左心房', 'LA', la, 1, inAtrium(la, true)],
  ]
  if (ventricular) {
    chambers.push(
      ['右心室', 'RV', rv, 0, ventricularOnset + pvcDelay(rv)],
      ['左心室', 'LV', lv, 1, ventricularOnset + pvcDelay(lv)],
    )
  } else if (plain || !frame?.dropped)
    chambers.push(
      [
        '右心室',
        'RV',
        rv,
        0,
        paths.rightPurkinje
          ? ventricularOrigin + along(paths.rightPurkinje, 0.25)
          : lateTime(R_PRIME),
      ],
      [
        '左心室',
        'LV',
        lv,
        1,
        paths.leftPurkinje ? ventricularOrigin + along(paths.leftPurkinje, 0.25) : lateTime(LBBB_R),
      ],
    )
  const ejection = mechanical(phases[4][3])
  const filling = mechanical(phases[6][3])
  const valves: Annotation[] = [
    ['三尖瓣', 'TV', [518, 540, -56, 1], 0, filling],
    ['二尖瓣', 'MV', [815, 516, -86, 2], 1, filling],
    ['肺动脉瓣', 'PV', [648, 552, 244, 3], 0, ejection],
    ['主动脉瓣', 'AV', [688, 506, 78, 3], 1, ejection],
  ]
  const avBlocked = condition === 'complete' || (frame?.dropped && condition === 'mobitz1')
  function atrialLabel(): Annotation {
    if (condition === 'af') return ['局部颤动', 'AF', AF_SITE, 2, inAtrium(AF_SITE, false)]
    if (condition === 'afl') return ['右房折返', 'F', FLUTTER_SITE, 2, atrialOrigin + FLUTTER_PEAK]
    if (pac) return ['房早起点', 'P′', PAC_SITE, 2, atrialOrigin]
    return ['窦房结', 'SA', SA_NODE, 2, atrialOrigin + 4]
  }
  const nodes: Annotation[] = [
    atrialLabel(),
    [
      avBlocked ? '房室阻断' : '房室结',
      'AV',
      AV_NODE,
      avBlocked ? 3 : 2,
      (atrialArrhythmia ? ventricularOrigin : atrialOrigin) + along(activation.nodes.av, 0.75),
      'av',
    ],
  ]
  const branches: Annotation[] = [
    paths.rightBundle
      ? [
          condition === 'irbbb' ? '右束支延迟' : '右束支',
          'RBB',
          BLOCK_SITE,
          2,
          ventricularOrigin + along(paths.rightBundle, 0.25),
          'rightBundle',
        ]
      : ['阻滞点', 'RBB', BLOCK_SITE, 3, lateTime(R_PRIME), 'freeWall'],
    paths.leftBundle
      ? [
          condition === 'ilbbb' ? '左束支延迟' : '左束支',
          'LBB',
          LEFT_BLOCK_SITE,
          2,
          ventricularOrigin + along(paths.leftBundle, 2 / 3),
          'leftBundle',
        ]
      : ['阻滞点', 'LBB', LEFT_BLOCK_SITE, 3, lateTime(LBBB_R), 'freeWall'],
  ]
  if (ventricular) {
    nodes.push(
      condition === 'vt'
        ? ['室速起点', 'VT', PVC_SITE, 2, ventricularOnset]
        : ['室早起点', 'PVC', PVC_SITE, 2, ventricularOnset],
    )
  } else if (condition === 'complete') {
    nodes.push(['交界逸搏', 'ESC', HIS_SITE, 2, ventricularOrigin + paths.his.start])
  } else if (frame?.dropped && condition === 'mobitz2') {
    nodes.push(['希氏束阻断', 'His', HIS_SITE, 3, atrialOrigin + along(paths.his, 0.5)])
  }
  const stopped = frame?.dropped || ventricular || condition === 'complete'
  return {
    chambers,
    valves,
    electrical: stopped ? nodes : [...nodes, ...branches],
    compact: sequence || condition === 'avb' ? nodes : branches,
    withNodes: [...chambers, ...nodes],
  }
}

export function annotate(
  canvas: HTMLCanvasElement,
  jump: (ms: number, site?: Site) => void,
  heart: HTMLCanvasElement,
  selectArtery: (id: Artery) => void,
) {
  let lastClock: Rhythm | undefined
  let tags: ReturnType<typeof landmarks>
  const clicks: HitBox[] = []
  function hit(e: PointerEvent) {
    const r = heart.getBoundingClientRect()
    const x = e.clientX - r.left,
      y = e.clientY - r.top
    return clicks.find((c) => Math.abs(c.x - x) < c.w && Math.abs(c.y - y) < c.h)
  }
  let down: (HitBox & { originX: number; originY: number }) | null = null
  heart.addEventListener('pointermove', (e) => {
    if (e.buttons) {
      if (down && Math.hypot(e.clientX - down.originX, e.clientY - down.originY) > 6) down = null
      return
    }
    const part = hit(e)
    heart.style.cursor = part ? 'pointer' : ''
    heart.title = part?.artery
      ? '查看' + part.name + '供血区'
      : part
        ? '点击' + part.name + '标注定位心动时相'
        : ''
  })
  heart.addEventListener('pointerdown', (e) => {
    const part = hit(e)
    down =
      e.isPrimary && e.button === 0 && part
        ? { ...part, originX: e.clientX, originY: e.clientY }
        : null
  })
  heart.addEventListener('pointerup', (e) => {
    if (down && down.name === hit(e)?.name) {
      if (down.artery) selectArtery(down.artery)
      else jump(down.ms, down.site)
    }
    down = null
  })
  heart.addEventListener('pointercancel', () => (down = null))
  const g = context2d(canvas)
  return function draw(
    project: Project,
    opts: LayerOptions,
    view: ViewState,
    paired: boolean,
    clock: Rhythm,
    time = 0,
  ) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      dpr = Math.min(2, globalThis.devicePixelRatio || 1)
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    clicks.length = 0
    g.clearRect(0, 0, w, h)
    if (opts.coronary && clock.stenosis?.percent) {
      const [x, y] = project(stenosisSites[clock.stenosis.artery])
      const r = bound(Math.min(w, h) * view.zoom * 0.029, 7, 26)
      g.save()
      g.beginPath()
      g.arc(x, y, r, 0, 2 * Math.PI)
      g.strokeStyle = '#291807ce'
      g.lineWidth = 4
      g.stroke()
      g.strokeStyle = '#ffcf78'
      g.lineWidth = 1.8
      g.stroke()
      g.restore()
    }
    const compact = opts.plain && paired && w < 290
    if (!opts.labels || (paired ? w < (compact ? 156 : 290) || h < 85 : h < 205)) return
    // The nearest escape impulse and valve events may change mid-P cycle.
    if (clock !== lastClock || clock.sequence) {
      tags = landmarks(clock, time, opts.plain)
      if (clock !== lastClock) down = null
      lastClock = clock
    }
    let labels: Annotation[] = []
    if (opts.plain) labels = tags.chambers
    else if (paired && opts.electric) labels = h >= 160 ? tags.electrical : tags.compact
    else if (opts.wall || opts.cavity)
      labels = opts.electric && h >= 315 && w >= 420 ? tags.withNodes : tags.chambers
    else if (opts.valves) labels = tags.valves
    else if (opts.electric) labels = tags.electrical
    const cx = w / 2 + view.dx
    const width = bound(Math.min(w / 1140, h / 1078) * 535 * view.zoom, w * 0.21, w * 0.39)
    const size = paired ? (w < 435 ? 11 : 13) : w < 590 ? 12 : w < 850 ? 14 : 16
    const font = '"Avenir Next","PingFang SC","Microsoft YaHei",sans-serif'
    const items = (
      opts.artery
        ? (opts.coronary ? arteries : []).map((artery) => {
            const { name, abbr, site, color } = territories[artery]
            return {
              name,
              abbr,
              pos: project(site),
              color,
              artery,
              ms: time,
              site: undefined,
              marker: false,
              node: false,
            }
          })
        : labels.map(([name, abbr, p, i, ms, site]) => ({
            name,
            abbr,
            artery: undefined,
            ms,
            site,
            pos: project(p),
            marker: i === 3,
            node:
              p === SA_NODE ||
              p === AV_NODE ||
              p === HIS_SITE ||
              p === PAC_SITE ||
              p === PVC_SITE ||
              p === AF_SITE ||
              p === FLUTTER_SITE,
            color: ['#79d9ff', '#ffacb8', '#ffd170', '#ff958d'][i],
          }))
    ).filter(({ pos: [x, y] }) => x > 4 && x < w - 4 && y > 14 && y < h - 14)
    items.sort((a, b) => a.pos[0] - b.pos[0])
    // In the paired view give each side one node and one bundle. Otherwise
    // both bundle leaders can run across the same ventricular wavefront.
    if (!opts.plain && paired && opts.electric && items.length === 4) {
      const nodes = items.filter((p) => p.node)
      const branches = items.filter((p) => !p.node)
      items.splice(0, 4, nodes[0], branches[0], nodes[1], branches[1])
    }
    for (const dir of [-1, 1]) {
      const list = items
        .filter((p, i) =>
          items.length === 1
            ? (p.pos[0] < w / 2 ? -1 : 1) === dir
            : (i < items.length / 2 ? -1 : 1) === dir,
        )
        .sort((a, b) => a.pos[1] - b.pos[1])
      const top = compact ? 14 : paired ? 24 : 76,
        bottom = compact ? 14 : paired ? 35 : 85
      const spacing = Math.min(compact ? 44 : 54, (h - top - bottom) / Math.max(1, list.length - 1))
      let prev = top - spacing
      for (let idx = 0; idx < list.length; idx++) {
        const {
          name,
          abbr,
          ms,
          site,
          artery,
          pos: [x, y],
          color,
          marker,
          node,
        } = list[idx]
        const margin = size * name.length + (compact ? 5 : 14)
        const tx = bound(cx + width * dir, margin, w - margin)
        const ty = bound(y, prev + spacing, h - bottom - (list.length - idx - 1) * spacing)
        prev = ty
        const gap = (tx - x) * dir
        if (gap < 8) continue
        clicks.push({
          site,
          artery,
          name,
          x: tx + dir * size * name.length * 0.5,
          y: opts.plain ? ty : ty + 5,
          w: size * name.length * 0.5 + 9,
          h: 21,
          ms,
        })
        g.save()
        g.shadowColor = '#041322'
        g.shadowBlur = 4
        const selected = artery === opts.artery
        g.lineWidth = selected ? 1.6 : 1
        g.strokeStyle = selected ? color : '#c1daedac'
        g.beginPath()
        g.moveTo(tx - dir * 9, ty)
        // Preserve the luminous SA/AV nodes and red obstruction markers.
        const radius = marker ? 0.023 : node ? 0.012 : 0
        const inset = radius ? Math.min(gap - 2, Math.max(6, h * view.zoom * radius)) : 0
        g.lineTo(x + (tx - x) * 0.46, ty)
        g.lineTo(x + dir * inset, y)
        g.stroke()
        if (!marker && !node) {
          g.beginPath()
          g.arc(x, y, compact ? 2 : 3.25, 0, Math.PI * 2)
          g.fillStyle = artery ? color : '#e3f4ff'
          g.fill()
          g.lineWidth = 1.5
          g.strokeStyle = '#091a2c'
          g.stroke()
        }
        g.textAlign = dir < 0 ? 'right' : 'left'
        g.fillStyle = selected || (opts.plain && !artery) ? color : '#ecf6ff'
        g.font = '550 ' + size + 'px ' + font
        g.fillText(name, tx, ty + 4)
        if (!opts.plain) {
          g.font = '600 ' + (size - 3) + 'px ' + font
          g.fillStyle = color
          g.fillText(abbr, tx, ty + size + 7)
        }
        g.restore()
      }
    }
  }
}
