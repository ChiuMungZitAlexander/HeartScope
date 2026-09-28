import { beforeAll, expect, test } from 'bun:test'
import { renderPage } from '../scripts/page.ts'
import { presets } from '../src/conduction.ts'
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

test('The offline lesson selector includes every rhythm while the lab imports single beats only', () => {
  function options(id: string) {
    const menu = html.split('id="' + id + '"')[1].split('</select>')[0]
    return [...menu.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]).sort()
  }
  expect(options('example')).toEqual(Object.keys({ ...presets, ...sequences }).sort())
  expect(options('labSource')).toEqual(Object.keys(presets).sort())
})
