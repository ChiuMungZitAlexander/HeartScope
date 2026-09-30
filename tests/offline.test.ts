import { beforeAll, expect, test } from 'bun:test'
import { renderPage } from '../scripts/page.ts'
import { presets } from '../src/conduction.ts'
import { arteries } from '../src/territories.ts'
import { sequences } from '../src/sequence.ts'
import model from '../heart.json'

let html: string
beforeAll(async () => {
  html = await renderPage(true)
})

test('production HTML embeds the heart meshes and the ownership notices', () => {
  for (const layer of Object.values(model)) {
    expect(html.includes(layer.pos)).toBe(true)
    expect(html.includes(layer.idx)).toBe(true)
  }
  expect(html.includes('BodyParts3D')).toBe(true)
  expect(html.includes('Permission is hereby granted')).toBe(true)
})

test('browser scripts are parseable and need no external modules or assets', () => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  expect(scripts.length).toBeGreaterThan(0)
  const parser = new Bun.Transpiler({ loader: 'js', target: 'browser' })
  for (const [, script] of scripts) {
    expect(parser.scan(script).imports).toEqual([])
  }
  expect(/<script\b[^>]*\bsrc\s*=|<link\b[^>]*stylesheet/i.test(html)).toBe(false)
  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)]
  expect(styles.length).toBeGreaterThan(0)
  for (const [, css] of styles) {
    expect(/@import\s/i.test(css)).toBe(false)
    for (const [, url] of css.matchAll(/url\(\s*['"]?([^'")]+)/gi)) {
      expect(url).toMatch(/^(data:|#)/)
    }
  }
})

test('playback presets expose the four exact rates and their visible multipliers', () => {
  const speeds = html.match(/<div id="speeds"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? ''
  const buttons = [...speeds.matchAll(/<button value="([^"]+)">([^<]+)<\/button\s*>/g)]
  expect(buttons.map(([, rate, label]) => [Number(rate), label])).toEqual([
    [0.01, '0.01×'],
    [0.1, '0.1×'],
    [0.25, '0.25×'],
    [1, '1×'],
  ])
})

test('First paint shows the normal heart with no disease chosen', () => {
  const header = html.slice(html.indexOf('<body>'), html.indexOf('</header>'))
  expect(header).toContain('<div id="app" data-scene="normal" data-edition="basic">')
  expect(header).toMatch(/<nav id="scenes"[^>]* hidden>/)
  expect(header).toContain('data-scene="normal" aria-pressed="true"')
  expect(header).toContain('<div id="tuning" hidden>')
  const menu = header.split('id="example"')[1].split('</select>')[0]
  expect(menu.match(/<option[^>]* selected[^>]*>[^<]+/g)).toEqual([
    '<option value="normal" selected>无疾病',
  ])
})

test('The offline lesson selector includes every rhythm while the lab imports single beats only', () => {
  function options(id: string) {
    const menu = html.split('id="' + id + '"')[1].split('</select>')[0]
    return [...menu.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]).sort()
  }
  expect(options('example')).toEqual(
    ['normal', ...arteries, ...Object.keys(presets), ...Object.keys(sequences)].sort(),
  )
  expect(options('labSource')).toEqual(Object.keys(presets).sort())
})

test('Pressure and volume share one chamber selector, while ECG stays the default', () => {
  const trace = html.slice(
    html.indexOf('<section id="trace"'),
    html.indexOf('<section id="hemodynamics"'),
  )
  expect(trace).toMatch(/<button[^>]+id="curveToggle"[^>]+aria-pressed="false"/)
  const chamber = trace.match(/<select id="chamber"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? ''
  expect([...chamber.matchAll(/<option value="(\w+)"/g)].map((m) => m[1]).sort()).toEqual([
    'la',
    'lv',
    'ra',
    'rv',
  ])
  expect(chamber).toContain('value="lv" selected')
  const pump = trace.match(/<table id="pump"[\s\S]*?<\/table>/)?.[0] ?? ''
  for (const unit of ['mmHg', 'mL', 'L/min', '每搏量', '心输出量']) expect(pump).toContain(unit)
})

test('The offline perfusion view opens separately from ECG and has three artery choices', () => {
  expect(html).toMatch(/<button[^>]+id="perfusionToggle"[^>]+aria-pressed="false"/)
  const buttons = [...html.matchAll(/<button[^>]+data-artery="(\w+)"/g)]
  expect(buttons.map((m) => m[1])).toEqual(['lad', 'lcx', 'rca'])
  expect(html).toContain('供血区')
  expect(html).toContain('mL/min')
})

test('A single offline page exposes both editions and starts with the basic single lead', () => {
  const ui = html.slice(html.indexOf('<body>'), html.indexOf('<script>'))
  expect(ui).toMatch(/<button\s+data-edition="basic" aria-pressed="true">普通版/)
  expect(ui).toMatch(/<button\s+data-edition="advanced" aria-pressed="false">进阶版/)
  expect(ui).toMatch(/<button\s+data-layout="single" aria-pressed="true"/)
  for (const id of ['story', 'flowGuide', 'exampleGuide', 'freeMode', 'guide', 'basicHelp'])
    expect(ui.includes('id="' + id + '"')).toBe(true)
})
