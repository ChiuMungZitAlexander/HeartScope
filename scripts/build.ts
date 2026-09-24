import { output, renderPage } from './page.ts'

const bytes = await Bun.write(output, await renderPage(true))
console.log(`Built ${output} (${bytes.toLocaleString('en')} bytes)`)
