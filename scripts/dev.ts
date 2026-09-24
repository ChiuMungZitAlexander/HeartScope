import { renderPage } from './page.ts'

// Rebuild on refresh using the same offline template as the release artifact.
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: Number(Bun.env.PORT ?? 3000),
  routes: {
    '/': async () =>
      new Response(await renderPage(false), {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      }),
  },
  fetch: () => new Response('Not found', { status: 404 }),
})
console.log(`HeartScope at ${server.url}`)
