// One forward sinus impulse. This is a teaching network, independent of the
// renderer. The reference times calibrate propagation and locate the original
// geometry samples along each route. They are not patient measurements.
export interface Transit {
  readonly start: number
  readonly end: number
}

export const referencePaths = {
  internodal: { start: 0, end: 78 },
  interatrial: { start: 0, end: 94 },
  his: { start: 126, end: 160 },
  rightBundle: { start: 160, end: 203 },
  leftBundle: { start: 160, end: 166 },
  leftAnterior: { start: 166, end: 203 },
  leftPosterior: { start: 166, end: 203 },
  rightPurkinje: { start: 203, end: 245 },
  leftPurkinje: { start: 203, end: 245 },
  posteriorPurkinje: { start: 203, end: 241 },
  septum: { start: 203, end: 215 },
  crossing: { start: 215, end: 245 },
  freeWall: { start: 245, end: 300 },
} as const
for (const path of Object.values(referencePaths)) Object.freeze(path)
Object.freeze(referencePaths)

export type PathId = keyof typeof referencePaths
export type Bundle = 'rightBundle' | 'leftBundle'
const relays = [
  'av',
  'his',
  'rightApex',
  'bifurcation',
  'leftApex',
  'posterior',
  'septum',
  'wall',
] as const
export type NodeId = (typeof relays)[number]
interface PathSettings {
  /** Relative to this route's calibrated speed. 1 preserves the reference transit time. */
  readonly speed?: number
  /** Waiting time before this route conducts, independent of the upstream node. */
  readonly delayMs?: number
}
export interface NetworkParameters {
  readonly block?: Bundle
  /** Select a delayed-bundle ECG template. The path settings supply the actual delay. */
  readonly incomplete?: Bundle
  /** Absolute dwell at a relay, overriding its default. SA fires at beat time zero. */
  readonly nodeDelayMs?: Partial<Record<NodeId, number>>
  readonly paths?: Partial<Record<PathId, PathSettings>>
}

type Schedule<Id extends string, RequiredId extends Id> = Readonly<
  Record<Id, Transit | null> & Record<RequiredId, Transit>
>

export interface Activation {
  readonly rr: number
  readonly nodes: Schedule<NodeId, 'av' | 'his'>
  readonly paths: Schedule<PathId, 'internodal' | 'interatrial' | 'his'>
  readonly pStart: number
  readonly pEnd: number
  readonly qrsStart: number
  readonly qrsEnd: number
}

export class AtrialOverlapError extends RangeError {}

const referenceAV = referencePaths.his.start - referencePaths.internodal.end
/** AV dwell for a target PR when the atrial and His paths retain their reference speeds. */
export function avDelayForPR(pr: number) {
  const { internodal, his } = referencePaths
  return pr - internodal.end - (his.end - his.start)
}

function checkFields(value: object, keys?: readonly string[]) {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (keys && Object.keys(value).some((key) => !keys.includes(key)))
  )
    throw new RangeError('Invalid conduction settings')
}

function validate(parameters: NetworkParameters) {
  checkFields(parameters, ['block', 'incomplete', 'nodeDelayMs', 'paths'])
  const { block, incomplete, nodeDelayMs = {}, paths = {} } = parameters
  checkFields(nodeDelayMs, relays)
  checkFields(paths)
  if (block !== undefined && incomplete !== undefined)
    throw new RangeError('Complete and incomplete bundle settings cannot be combined')
  for (const bundle of [block, incomplete]) {
    if (bundle !== undefined && bundle !== 'leftBundle' && bundle !== 'rightBundle')
      throw new RangeError('Unknown bundle branch')
  }
  for (const [id, delay] of Object.entries(nodeDelayMs)) {
    if (!Number.isFinite(delay) || delay < 0) throw new RangeError(`Invalid node delay at ${id}`)
  }
  for (const [id, settings] of Object.entries(paths)) {
    checkFields(settings, ['speed', 'delayMs'])
    const { speed = 1, delayMs = 0 } = settings
    if (
      !Object.hasOwn(referencePaths, id) ||
      !Number.isFinite(speed) ||
      speed <= 0 ||
      !Number.isFinite(delayMs) ||
      delayMs < 0
    )
      throw new RangeError(`Invalid conduction parameters for ${id}`)
  }
}

export function activate(bpm: number, parameters: NetworkParameters = {}): Activation {
  if (!Number.isInteger(bpm) || bpm < 60 || bpm > 100)
    throw new RangeError('心率需为 60 至 100 之间的整数')
  validate(parameters)
  const rr = 60000 / bpm
  const { block, nodeDelayMs, paths } = parameters

  function transit(id: PathId, ready: number): Transit {
    const { start: a, end: b } = referencePaths[id]
    const { speed = 1, delayMs = 0 } = paths?.[id] ?? {}
    const start = ready + delayMs
    const end = start + (b - a) / speed
    if (!(end > start && end < rr)) throw new RangeError(`${id} must conduct within one beat`)
    return Object.freeze({ start, end })
  }
  function dwell(id: NodeId, incoming: Transit): Transit {
    // Rate adjustment affects only the AV node unless explicitly overridden.
    const normal = id === 'av' ? referenceAV - 0.351 * (bpm - 75) : 0
    const start = incoming.end
    return Object.freeze({ start, end: start + (nodeDelayMs?.[id] ?? normal) })
  }

  const internodal = transit('internodal', 0)
  const interatrial = transit('interatrial', 0)
  const av = dwell('av', internodal)
  const his = transit('his', av.end)
  const distalHis = dwell('his', his)

  // A disconnected relay is unreachable, not a second, late fast impulse.
  const rightBundle = block === 'rightBundle' ? null : transit('rightBundle', distalHis.end)
  const rightApex = rightBundle && dwell('rightApex', rightBundle)
  const rightPurkinje = rightApex && transit('rightPurkinje', rightApex.end)
  const leftBundle = block === 'leftBundle' ? null : transit('leftBundle', distalHis.end)
  const bifurcation = leftBundle && dwell('bifurcation', leftBundle)
  const leftAnterior = bifurcation && transit('leftAnterior', bifurcation.end)
  const leftPosterior = bifurcation && transit('leftPosterior', bifurcation.end)
  const leftApex = leftAnterior && dwell('leftApex', leftAnterior)
  const posterior = leftPosterior && dwell('posterior', leftPosterior)
  const leftPurkinje = leftApex && transit('leftPurkinje', leftApex.end)
  const posteriorPurkinje = posterior && transit('posteriorPurkinje', posterior.end)

  // In a bundle block the opposite apex is the source of the slow route.
  const source = block ? (rightApex ?? leftApex) : null
  const septum = source && transit('septum', source.end)
  const septalNode = septum && dwell('septum', septum)
  const crossing = septalNode && transit('crossing', septalNode.end)
  const wall = crossing && dwell('wall', crossing)
  const freeWall = wall && transit('freeWall', wall.end)

  // Shared waiting time before either route starts is outside the waveform.
  const pStart = Math.min(internodal.start, interatrial.start)
  const pEnd = Math.max(internodal.end, interatrial.end) + 10
  const qrsStart = Math.min(rightBundle?.start ?? Infinity, leftBundle?.start ?? Infinity)
  const qrsEnd = Math.max(
    rightPurkinje?.end ?? 0,
    leftPurkinje?.end ?? 0,
    posteriorPurkinje?.end ?? 0,
    freeWall?.end ?? 0,
  )
  if (pEnd >= qrsStart)
    throw new AtrialOverlapError('The sinus template requires P to finish before QRS')
  return Object.freeze({
    rr,
    pStart,
    pEnd,
    qrsStart,
    qrsEnd,
    nodes: Object.freeze({
      av,
      his: distalHis,
      rightApex,
      bifurcation,
      leftApex,
      posterior,
      septum: septalNode,
      wall,
    }),
    paths: Object.freeze({
      internodal,
      interatrial,
      his,
      rightBundle,
      leftBundle,
      leftAnterior,
      leftPosterior,
      rightPurkinje,
      leftPurkinje,
      posteriorPurkinje,
      septum,
      crossing,
      freeWall,
    }),
  })
}
