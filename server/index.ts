import fs from 'node:fs'
import path from 'node:path'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { app } from './app.ts'

// Serve built frontend in production if dist/ exists
const distDir = path.resolve(process.cwd(), 'dist')
if (fs.existsSync(distDir)) {
  app.use('/*', serveStatic({ root: './dist' }))
  app.get('*', (c) => {
    const html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf-8')
    return c.html(html)
  })
}

const port = Number(process.env.PORT) || 3001
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`[drubken-api] listening on http://127.0.0.1:${info.port}`)
})
