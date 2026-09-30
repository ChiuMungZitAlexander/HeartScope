import { resolve } from 'node:path'
import { version, dependencies } from '../package.json'

const root = resolve(import.meta.dir, '..')
const read = (file: string) => Bun.file(resolve(root, file)).text()
// Preserve the established v0.3 filename while including future patch releases.
const label = 'v' + version.replace(/^(\d+\.\d+)\.0$/, '$1')
export const output = resolve(root, 'dist', `HeartScope-${label}.html`)

async function browserBundle(minify: boolean) {
  const { outputs } = await Bun.build({
    entrypoints: [resolve(root, 'src/app.ts')],
    target: 'browser',
    format: 'iife',
    minify,
    splitting: false,
  })
  if (outputs.length !== 1 || outputs[0].kind !== 'entry-point') {
    throw new Error('The offline application requires one self-contained browser script')
  }
  return outputs[0].text()
}

export async function renderPage(minify: boolean) {
  const [
    template,
    main,
    compare,
    lab,
    hemodynamics,
    curves,
    stenosis,
    basic,
    header,
    license,
    bundle,
  ] = await Promise.all([
    read('index.html'),
    read('src/styles/main.css'),
    read('src/styles/compare.css'),
    read('src/styles/lab.css'),
    read('src/styles/hemodynamics.css'),
    read('src/styles/curves.css'),
    read('src/styles/stenosis.css'),
    read('src/styles/basic.css'),
    read('src/styles/level-header.css'),
    read('THREE-LICENSE.txt'),
    browserBundle(minify),
  ])
  // Insert via a callback so dollar sequences in the generated code stay literal.
  const replacements = new Map([
    ['{{VERSION}}', label],
    ['{{THREE}}', dependencies.three],
    [
      '/* STYLES */',
      [main, compare, lab, hemodynamics, curves, stenosis, basic, header].join('\n'),
    ],
    ['<!--LICENSE-->', license.replaceAll('&', '&amp;').replaceAll('<', '&lt;')],
    ['<!--APP-->', '<script>' + bundle.replace(/<\/script/gi, '<\\/script') + '</script>'],
  ])
  let html = template
  for (const [marker, value] of replacements) {
    if (!html.includes(marker)) throw new Error('Missing template marker ' + marker)
    html = html.replaceAll(marker, () => value)
  }
  return html
}
