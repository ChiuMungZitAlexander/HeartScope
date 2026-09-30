import type { Layout } from './comparison.ts'
import type { ComparisonClock } from './conduction.ts'

export type Edition = 'basic' | 'advanced'

// Display preferences are independent of playback. Never store a time,
// rhythm, camera, rate or simulation parameter in either edition's view.
export interface ChartView {
  lesson: string
  layout: Layout
  previous: Layout
  plotting: 'chamber' | 'perfusion' | null
  volume: boolean
  mode: string
  windows: Record<Layout, string>
}

export function lessonId(clock: ComparisonClock) {
  if (clock.free) return 'lab'
  return clock.stenosis ? 'coronary' : clock.condition
}

export function initialChart(edition: Edition, clock: ComparisonClock): ChartView {
  const basic = edition === 'basic'
  const lesson = lessonId(clock)
  const unit = clock.sequence ? 'group' : 'beat'
  const overview = basic || clock.sequence ? unit : '2500'
  return {
    lesson,
    layout: basic || clock.sequence ? 'single' : lesson === 'normal' ? 'grid' : 'key',
    previous: 'grid',
    plotting: !basic && clock.stenosis ? 'perfusion' : null,
    volume: false,
    mode: 'fixed',
    windows: { key: unit, single: unit, grid: overview, list: overview },
  }
}

export function chartFor(edition: Edition, clock: ComparisonClock, saved?: ChartView) {
  return saved?.lesson === lessonId(clock) ? saved : initialChart(edition, clock)
}
