/**
 * Optional JSON-only HTTP server for replica-anizip (NO UI, NO disk writes).
 * Runs on port 3001 by default so it never conflicts with replica-anizip/server.js (port 3000).
 *
 * Endpoints:
 *   GET /mappings?anilist_id=59,21
 *   GET /mappings?mal_id=40746
 *   GET /mappings?anidb_id=15274
 *   GET /verify
 *   GET /sources
 */

import http from 'http'
import { VALID_ID_TYPES, loadReplicaDatabases, queryMappings, runVerificationReport } from './resolver.js'

const PORT = Number(process.env.REPLICA_ANIZIP_PORT) || 3001
const SUPPORTED_PARAMS = VALID_ID_TYPES

let dbPromise = null
function getDb() {
  if (!dbPromise) {
    dbPromise = loadReplicaDatabases({ includeAnibridgeFallback: true })
  }
  return dbPromise
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  const url = new URL(req.url || '/', `http://localhost:${PORT}`)

  try {
    if (url.pathname === '/sources') {
      const db = await getDb()
      res.writeHead(200)
      res.end(JSON.stringify({ loadedAt: db.loadedAt, loadTimeMs: db.loadTimeMs, meta: db.meta }, null, 2))
      return
    }

    if (url.pathname === '/verify') {
      const db = await getDb()
      const report = await runVerificationReport(db)
      res.writeHead(200)
      res.end(JSON.stringify(report, null, 2))
      return
    }

    if (url.pathname === '/mappings') {
      const db = await getDb()
      const param = SUPPORTED_PARAMS.find(p => url.searchParams.has(p))
      if (!param) {
        res.writeHead(400)
        res.end(JSON.stringify({ error: `Provide one of: ${SUPPORTED_PARAMS.join(', ')}` }))
        return
      }
      const rawValue = url.searchParams.get(param) || ''
      const enrichAnilist = url.searchParams.get('anilist') !== '0'
      const result = await queryMappings(db, param, rawValue, { enrichAnilist })
      if (!result) {
        res.writeHead(404)
        res.end(JSON.stringify({ error: 'Not found' }))
        return
      }
      res.writeHead(200)
      res.end(JSON.stringify(result, null, 2))
      return
    }

    res.writeHead(404)
    res.end(JSON.stringify({ error: 'Not found', endpoints: ['/mappings?anilist_id=59,21', '/verify', '/sources'] }))
  } catch (err) {
    res.writeHead(500)
    res.end(JSON.stringify({ error: err.message }))
  }
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(`replica-anizip JSON API listening on http://localhost:${PORT}`)
})
