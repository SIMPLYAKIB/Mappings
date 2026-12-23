import express from 'express'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import {
  VALID_ID_TYPES,
  loadReplicaDatabases,
  queryMappings,
  searchAnilistByTitle,
  runVerificationReport,
  runBatchTestSuite
} from './resolver.js'
import { compareWithAniZip, runParityBenchmark } from './parity.js'
import { createTvdbClient } from './tvdb.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 3000
const DATA_DIR = path.resolve(__dirname, '../data')
const DIST_DIR = path.resolve(__dirname, 'dist')
const IS_PROD = process.env.NODE_ENV === 'production'

const tvdbClient = createTvdbClient()

let dbPromise = null
function getDb() {
  if (!dbPromise) {
    dbPromise = loadReplicaDatabases({ includeAnibridgeFallback: true }).catch(err => {
      dbPromise = null
      throw err
    })
  }
  return dbPromise
}

// Warm up in-memory databases immediately on server boot (zero disk writes)
getDb()
  .then(db => {
    const okCount = db.health.filter(s => s.status === 'ok').length
    console.log(
      `replica-anizip databases ready (${okCount}/${db.health.length} ok, ${db.loadTimeMs}ms, TVDB v4: ${tvdbClient.isConfigured() ? 'configured' : 'not configured'})`
    )
  })
  .catch(err => {
    console.error('Initial database load failed (will retry on request):', err.message)
  })

const app = express()
app.use(express.json())

// Legacy static JSON data files (preserved untouched)
const ALLOWED_DATA_FILES = new Map([
  ['/mappings.json', 'mappings.json'],
  ['/tracks.json', 'tracks.json'],
  ['/data/mappings.json', 'mappings.json'],
  ['/data/tracks.json', 'tracks.json']
])

for (const [routePath, fileName] of ALLOWED_DATA_FILES.entries()) {
  app.get(routePath, (_req, res) => {
    const filePath = path.join(DATA_DIR, fileName)
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found' })
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    fs.createReadStream(filePath).pipe(res)
  })
}

// Server & TVDB health endpoint (never exposes secrets)
app.get('/api/health', async (_req, res) => {
  try {
    const db = await getDb()
    const tvdbHealth = await tvdbClient.checkHealth()
    res.json({
      status: 'ok',
      loadedAt: db.loadedAt,
      loadTimeMs: db.loadTimeMs,
      tvdbConfigured: tvdbClient.isConfigured(),
      tvdbStatus: tvdbHealth.status,
      supportedIds: VALID_ID_TYPES
    })
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message })
  }
})

// Full database health & metadata endpoint
app.get('/api/sources', async (_req, res) => {
  try {
    const db = await getDb()
    const tvdbHealth = await tvdbClient.checkHealth()
    const sources = [
      ...db.health,
      {
        id: 'anilist-graphql',
        name: 'AniList GraphQL',
        role: 'Live titles (en, x-jat, ja), format, episode count, cover/banner art, and isAdult flag',
        priority: 8,
        url: 'https://graphql.anilist.co',
        status: 'ok',
        httpStatus: 200,
        entries: null,
        loadTimeMs: null,
        generatedAt: null,
        error: null
      },
      {
        id: 'thetvdb-v4',
        name: 'TheTVDB v4 API',
        role: 'Live episode titles, air dates, runtimes, finaleType, overviews, and official artworks',
        priority: 9,
        url: 'https://api4.thetvdb.com/v4',
        status: tvdbHealth.status,
        httpStatus: tvdbHealth.status === 'ok' ? 200 : null,
        entries: tvdbHealth.cachedSeries,
        loadTimeMs: null,
        generatedAt: tvdbHealth.lastAuthAt,
        error: tvdbHealth.error
      }
    ]
    res.json({
      loadedAt: db.loadedAt,
      loadTimeMs: db.loadTimeMs,
      tvdbConfigured: tvdbClient.isConfigured(),
      meta: db.meta,
      sources
    })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// Exact api.ani.zip-compatible endpoint (/api/mappings and /mappings alias)
async function handleMappings(req, res) {
  try {
    const matchedParam = VALID_ID_TYPES.find(k => {
      const val = req.query[k]
      return typeof val === 'string' && val.trim().length > 0
    })

    if (!matchedParam) {
      return res.status(400).json({
        error: `Provide one of: ${VALID_ID_TYPES.join(', ')}`,
        example: '/api/mappings?anilist_id=59,21'
      })
    }

    const rawIds = String(req.query[matchedParam]).trim()
    const enrichAnilist = req.query.enrich !== '0'
    const includeExtra = req.query.extra === '1' || req.query.extra === 'true'
    const useTvdb = req.query.tvdb !== '0'

    const db = await getDb()
    const data = await queryMappings(db, matchedParam, rawIds, {
      enrichAnilist,
      includeExtra,
      tvdbClient: useTvdb ? tvdbClient : null
    })

    if (!data) {
      return res.status(404).json({ error: `No mapping found for ${matchedParam}=${rawIds}` })
    }

    res.setHeader('Access-Control-Allow-Origin', '*')
    res.json(data)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
}

app.get('/api/mappings', handleMappings)
app.get('/mappings', handleMappings)

// Live AniList title search (read-only helper so users can search by name or ID)
app.get('/api/search', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    if (q.length < 2) {
      return res.json({ query: q, results: [] })
    }
    const results = await searchAnilistByTitle(q, Number(req.query.limit) || 8)
    res.json({ query: q, results })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// Cross-source conflict & confidence audit endpoint
app.get('/api/audit', async (req, res) => {
  try {
    const matchedParam = VALID_ID_TYPES.find(k => {
      const val = req.query[k]
      return typeof val === 'string' && val.trim().length > 0
    })
    if (!matchedParam) {
      return res.status(400).json({ error: `Provide one of: ${VALID_ID_TYPES.join(', ')}` })
    }
    const rawIds = String(req.query[matchedParam]).trim()
    const db = await getDb()
    const data = await queryMappings(db, matchedParam, rawIds, {
      enrichAnilist: req.query.enrich !== '0',
      includeExtra: true,
      tvdbClient: null
    })
    if (!data) {
      return res.status(404).json({ error: `No mapping found for ${matchedParam}=${rawIds}` })
    }
    const isSingle = Boolean(data && typeof data === 'object' && 'mappings' in data)
    if (isSingle) {
      return res.json({
        anilist_id: data.mappings.anilist_id,
        title: data.titles?.en || data.titles?.['x-jat'] || data.titles?.ja || null,
        mappings: data.mappings,
        episodeCount: data.episodeCount,
        specialCount: data.specialCount,
        audit: data.extra?.audit ?? null
      })
    }
    const summary = {}
    for (const [k, entry] of Object.entries(data)) {
      summary[k] = entry
        ? {
            anilist_id: entry.mappings.anilist_id,
            title: entry.titles?.en || entry.titles?.['x-jat'] || entry.titles?.ja || null,
            audit: entry.extra?.audit ?? null
          }
        : null
    }
    res.json(summary)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// Live parity check against https://api.ani.zip/mappings for a single entry
app.get('/api/parity', async (req, res) => {
  try {
    const matchedParam = VALID_ID_TYPES.find(k => {
      const val = req.query[k]
      return typeof val === 'string' && val.trim().length > 0
    })
    if (!matchedParam) {
      return res.status(400).json({ error: `Provide one of: ${VALID_ID_TYPES.join(', ')}` })
    }
    const id = String(req.query[matchedParam]).split(',')[0].trim()
    const db = await getDb()
    const report = await compareWithAniZip(db, matchedParam, id, { tvdbClient: null })
    res.json(report)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// Live parallel parity benchmark across 24 iconic & edge-case anime vs api.ani.zip
app.get('/api/parity/batch', async (_req, res) => {
  try {
    const db = await getDb()
    const report = await runParityBenchmark(db, { concurrency: 8 })
    res.json(report)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// 10 core edge-case verification checks
app.get('/api/verify', async (_req, res) => {
  try {
    const db = await getDb()
    const report = await runVerificationReport(db, { tvdbClient })
    res.json(report)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// Parallel batch test runner (100–500 anime IDs in one call)
app.get('/api/tests/batch', async (req, res) => {
  try {
    const rawLimit = Number(req.query.limit)
    const limit = Number.isFinite(rawLimit) ? Math.max(20, Math.min(rawLimit, 500)) : 200
    const useTvdb = req.query.tvdb !== '0'
    const db = await getDb()
    const report = await runBatchTestSuite(db, {
      limit,
      concurrency: 24,
      enrichAnilist: req.query.enrich !== '0',
      tvdbClient: useTvdb ? tvdbClient : null,
      enrichTvdbLimit: useTvdb ? 10 : 0
    })
    res.json(report)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// Mount Vite middleware in dev, serve dist/ in production
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      configFile: path.resolve(__dirname, 'vite.config.ts'),
      root: __dirname,
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa'
    })
    app.use(vite.middlewares)
  } else if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR))
    app.use((_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'))
    })
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`replica-anizip server listening on http://localhost:${PORT}`)
  })
}

startServer().catch(err => {
  console.error('Server startup error:', err)
  process.exit(1)
})
