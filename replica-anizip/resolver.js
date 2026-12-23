/**
 * In-memory replica-anizip engine.
 *
 * Combines multiple verified anime mapping databases WITHOUT saving any fetched
 * datasets or generated output files to disk.
 *
 * Priority hierarchy (designed to avoid conflicts like AniBridge's One Piece
 * 542/590 bug, Air S00E01 movie mixup, K-ON! S00E18 movie mixup, and api.ani.zip's
 * missing Overflow / AoT Final Season Special 2 links):
 *   1. Curated overrides (`./overrides.js`) — verified split/edge cases only
 *   2. `cplieger/animap` — primary TVDB episode & split-part mapper (with TVDB ep IDs)
 *   3. `Anime-Lists/anime-lists` — XML `<mapping-list>` rules & TMDB TV season/offset mapper
 *   4. `Fribb/anime-lists` — cross-platform IDs & type
 *   5. `nattadasu/animeApi` — extra cross-platform IDs
 *   6. `kawaiioverflow/arm` — extra AniList <-> MAL links
 *   7. `anibridge/anibridge-mappings` — lowest-priority fallback ONLY (never overrides 1–3)
 *   8. AniList GraphQL — live metadata + `isAdult` hentai verification
 *   9. TheTVDB v4 API (server-side via `process.env.TVDB_API_KEY`) — episode titles, air dates, overviews, artwork
 */

import { parseAnimeListsXml, resolveAnimeListEpisode } from './xml-parser.js'
import { CURATED_OVERRIDES, findMatchingOverrides } from './overrides.js'
import { auditResolvedEntry, evaluateAnibridgeFallbackSafety } from './auditor.js'

const ANILIST_CACHE_TTL_MS = 15 * 60 * 1000
const anilistMetaCache = new Map() // anilistId -> { expiresAt, data }

export const REPLICA_SOURCES = {
  animap: 'https://github.com/cplieger/animap/releases/latest/download/animap.json',
  animeListsXml: 'https://raw.githubusercontent.com/Anime-Lists/anime-lists/master/anime-list-master.xml',
  fribb: 'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json',
  animeapi: 'https://raw.githubusercontent.com/nattadasu/animeApi/refs/heads/v3/database/animeapi.json',
  arm: 'https://raw.githubusercontent.com/kawaiioverflow/arm/refs/heads/master/arm.json',
  anibridge: 'https://github.com/anibridge/anibridge-mappings/releases/latest/download/mappings.json'
}

export const VALID_ID_TYPES = [
  'anilist_id',
  'mal_id',
  'anidb_id',
  'thetvdb_id',
  'tvdb_id',
  'themoviedb_id',
  'tmdb_id',
  'kitsu_id',
  'imdb_id',
  'simkl_id',
  'animeplanet_id',
  'anisearch_id',
  'livechart_id',
  'animenewsnetwork_id',
  'animecountdown_id'
]

function toPositiveInt(value) {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  return Number.isInteger(num) && num > 0 ? num : null
}

function toStr(value) {
  if (value === null || value === undefined) return null
  const s = String(value).trim()
  return s.length > 0 ? s : null
}

function normalizeImdb(value) {
  const s = toStr(value)
  if (!s) return null
  return s.toLowerCase()
}

function parseAnibridgeRange(raw) {
  if (raw === null || raw === undefined) return null
  const s = String(raw).trim()
  if (!s) return null
  const segments = []
  for (const part of s.split(',')) {
    const clean = part.split('|')[0].trim()
    if (!clean) continue
    if (clean.includes('-')) {
      const [a, b] = clean.split('-')
      const start = Number(a)
      const end = b === '' || b === undefined ? null : Number(b)
      if (!Number.isInteger(start) || start < 0) continue
      segments.push({ start, end: end !== null && Number.isInteger(end) ? end : null })
    } else {
      const n = Number(clean)
      if (Number.isInteger(n) && n >= 0) segments.push({ start: n, end: n })
    }
  }
  return segments.length ? segments : null
}

function mapKeyToAnibridge(key, rangeMap) {
  const result = {}
  if (!rangeMap || typeof rangeMap !== 'object') return result
  for (const [k, v] of Object.entries(rangeMap)) {
    const m = k.match(new RegExp(`^${key}:(\\d+):s(\\d+)$`, 'i'))
    if (!m) continue
    const showId = Number(m[1])
    const season = Number(m[2])
    const ranges = []
    for (const [lhs, rhs] of Object.entries(v || {})) {
      ranges.push({
        source: parseAnibridgeRange(lhs),
        target: parseAnibridgeRange(rhs),
        raw: `${lhs}->${rhs}`
      })
    }
    if (!result[showId]) result[showId] = {}
    result[showId][season] = ranges
  }
  return result
}

function pickFirst(arr) {
  return Array.isArray(arr) && arr.length > 0 ? arr[0] : null
}

function firstNonNull(...vals) {
  for (const v of vals) {
    if (v !== null && v !== undefined && v !== '') return v
  }
  return null
}

function addUnique(list, value) {
  if (value === null || value === undefined || value === '') return
  if (!list.includes(value)) list.push(value)
}

function normalizeQueryType(queryType) {
  if (queryType === 'tvdb_id') return 'thetvdb_id'
  if (queryType === 'tmdb_id') return 'themoviedb_id'
  return queryType
}

/**
 * Loads all upstream databases purely in memory (zero disk writes) with
 * per-source health tracking.
 */
export async function loadReplicaDatabases({ includeAnibridgeFallback = true } = {}) {
  const startedAt = Date.now()
  const sourceHealth = []

  const fetchTracked = async ({ id, name, role, priority, url, parser }) => {
    const t0 = Date.now()
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'replica-anizip/2.0' },
        signal: AbortSignal.timeout(30000)
      })
      if (!res.ok) {
        sourceHealth.push({
          id,
          name,
          role,
          priority,
          url,
          status: 'error',
          httpStatus: res.status,
          entries: 0,
          loadTimeMs: Date.now() - t0,
          generatedAt: null,
          error: `HTTP ${res.status}`
        })
        return null
      }
      const data = parser === 'text' ? await res.text() : await res.json()
      const loadTimeMs = Date.now() - t0
      sourceHealth.push({
        id,
        name,
        role,
        priority,
        url,
        status: 'ok',
        httpStatus: res.status,
        entries: 0,
        loadTimeMs,
        generatedAt: null,
        error: null
      })
      return data
    } catch (err) {
      sourceHealth.push({
        id,
        name,
        role,
        priority,
        url,
        status: 'error',
        httpStatus: null,
        entries: 0,
        loadTimeMs: Date.now() - t0,
        generatedAt: null,
        error: err instanceof Error ? err.message : String(err)
      })
      return null
    }
  }

  const [animapRaw, xmlText, fribbRaw, animeapiRaw, armRaw, anibridgeRaw] = await Promise.all([
    fetchTracked({
      id: 'animap',
      name: 'cplieger/animap',
      role: 'Primary TVDB episode & split-part mapper (with TVDB episode IDs & AniDB episode IDs)',
      priority: 2,
      url: REPLICA_SOURCES.animap,
      parser: 'json'
    }),
    fetchTracked({
      id: 'anime-lists-xml',
      name: 'Anime-Lists/anime-lists',
      role: 'XML <mapping-list> rules & TMDB TV season/offset mapper (handles mid-season specials)',
      priority: 3,
      url: REPLICA_SOURCES.animeListsXml,
      parser: 'text'
    }),
    fetchTracked({
      id: 'fribb',
      name: 'Fribb/anime-lists',
      role: 'Cross-platform IDs (MAL, AniList, AniDB, Kitsu, TVDB, TMDB, IMDb, AniSearch, LiveChart, Simkl)',
      priority: 4,
      url: REPLICA_SOURCES.fribb,
      parser: 'json'
    }),
    fetchTracked({
      id: 'animeapi',
      name: 'nattadasu/animeApi',
      role: 'Secondary cross-platform ID lookup & IMDb / ANN / Simkl backfill',
      priority: 5,
      url: REPLICA_SOURCES.animeapi,
      parser: 'json'
    }),
    fetchTracked({
      id: 'arm',
      name: 'kawaiioverflow/arm',
      role: 'Lightweight AniList <-> MAL ID bridge',
      priority: 6,
      url: REPLICA_SOURCES.arm,
      parser: 'json'
    }),
    includeAnibridgeFallback
      ? fetchTracked({
          id: 'anibridge',
          name: 'anibridge/anibridge-mappings',
          role: 'Lowest-priority fallback only (never overrides animap, XML, or curated rules)',
          priority: 7,
          url: REPLICA_SOURCES.anibridge,
          parser: 'json'
        })
      : Promise.resolve(null)
  ])

  const animap = animapRaw || { entries: [], anime: [] }
  const fribb = Array.isArray(fribbRaw) ? fribbRaw : []
  const animeapi = Array.isArray(animeapiRaw) ? animeapiRaw : []
  const arm = Array.isArray(armRaw) ? armRaw : []
  const anibridge = anibridgeRaw || null

  // Index animap
  const animapByAl = new Map()
  const animapByMal = new Map()
  const animapByAnidb = new Map()
  const animapAnimeById = new Map()

  for (const a of animap.anime || []) {
    animapAnimeById.set(a.anidb_id, a)
  }
  for (const e of animap.entries || []) {
    if (e.anilist_id) animapByAl.set(e.anilist_id, e)
    for (const malId of e.ids?.mal || []) {
      if (!animapByMal.has(malId)) animapByMal.set(malId, [])
      animapByMal.get(malId).push(e)
    }
    for (const adbId of e.ids?.anidb || []) {
      if (!animapByAnidb.has(adbId)) animapByAnidb.set(adbId, [])
      animapByAnidb.get(adbId).push(e)
    }
  }

  // Index Anime-Lists XML
  const xmlByAnidb = xmlText ? parseAnimeListsXml(xmlText) : new Map()
  const xmlByImdb = new Map()
  const xmlByTvdb = new Map()
  const xmlByTmdb = new Map()
  for (const entry of xmlByAnidb.values()) {
    const imdbNorm = normalizeImdb(entry.imdbId)
    if (imdbNorm && !xmlByImdb.has(imdbNorm)) xmlByImdb.set(imdbNorm, entry)
    if (entry.tvdbId && !xmlByTvdb.has(entry.tvdbId)) xmlByTvdb.set(entry.tvdbId, entry)
    if (entry.tmdbTvId && !xmlByTmdb.has(entry.tmdbTvId)) xmlByTmdb.set(entry.tmdbTvId, entry)
  }

  // Index Fribb
  const fribbByAl = new Map()
  const fribbByMal = new Map()
  const fribbByAnidb = new Map()
  const fribbByTvdb = new Map()
  const fribbByTmdb = new Map()
  const fribbByKitsu = new Map()
  const fribbByImdb = new Map()
  const fribbByAnisearch = new Map()
  const fribbByLivechart = new Map()
  const fribbBySimkl = new Map()
  const fribbByAnimePlanet = new Map()
  const fribbByAnn = new Map()
  const fribbByAnimeCountdown = new Map()

  for (const item of fribb) {
    const al = toPositiveInt(item.anilist_id)
    const mal = toPositiveInt(item.mal_id)
    const adb = toPositiveInt(item.anidb_id)
    const tvdb = toPositiveInt(item.tvdb_id)
    const tmdb = toPositiveInt(
      Array.isArray(item.themoviedb_id?.tv) ? item.themoviedb_id.tv[0] : item.themoviedb_id?.tv
    ) ?? toPositiveInt(
      Array.isArray(item.themoviedb_id?.movie) ? item.themoviedb_id.movie[0] : item.themoviedb_id?.movie
    )
    const kitsu = toPositiveInt(item.kitsu_id)
    const anisearch = toPositiveInt(item.anisearch_id)
    const livechart = toPositiveInt(item.livechart_id)
    const simkl = toPositiveInt(item.simkl_id)
    const animePlanet = normalizeImdb(item['anime-planet_id'])
    const ann = toPositiveInt(item.animenewsnetwork_id)
    const countdown = toPositiveInt(item.animecountdown_id)
    const imdbList = Array.isArray(item.imdb_id) ? item.imdb_id : item.imdb_id ? [item.imdb_id] : []

    if (al && !fribbByAl.has(al)) fribbByAl.set(al, item)
    if (mal && !fribbByMal.has(mal)) fribbByMal.set(mal, item)
    if (adb && !fribbByAnidb.has(adb)) fribbByAnidb.set(adb, item)
    if (tvdb && !fribbByTvdb.has(tvdb)) fribbByTvdb.set(tvdb, item)
    if (tmdb && !fribbByTmdb.has(tmdb)) fribbByTmdb.set(tmdb, item)
    if (kitsu && !fribbByKitsu.has(kitsu)) fribbByKitsu.set(kitsu, item)
    if (anisearch && !fribbByAnisearch.has(anisearch)) fribbByAnisearch.set(anisearch, item)
    if (livechart && !fribbByLivechart.has(livechart)) fribbByLivechart.set(livechart, item)
    if (simkl && !fribbBySimkl.has(simkl)) fribbBySimkl.set(simkl, item)
    if (animePlanet && !fribbByAnimePlanet.has(animePlanet)) fribbByAnimePlanet.set(animePlanet, item)
    if (ann && !fribbByAnn.has(ann)) fribbByAnn.set(ann, item)
    if (countdown && !fribbByAnimeCountdown.has(countdown)) fribbByAnimeCountdown.set(countdown, item)
    for (const rawImdb of imdbList) {
      const norm = normalizeImdb(rawImdb)
      if (norm && !fribbByImdb.has(norm)) fribbByImdb.set(norm, item)
    }
  }

  // Index AnimeAPI
  const apiByAl = new Map()
  const apiByMal = new Map()
  const apiByAnidb = new Map()
  const apiByTvdb = new Map()
  const apiByTmdb = new Map()
  const apiByKitsu = new Map()
  const apiByImdb = new Map()
  const apiByAnisearch = new Map()
  const apiByLivechart = new Map()
  const apiBySimkl = new Map()
  const apiByAnimePlanet = new Map()
  const apiByAnn = new Map()

  for (const item of animeapi) {
    const al = toPositiveInt(item.anilist)
    const mal = toPositiveInt(item.myanimelist)
    const adb = toPositiveInt(item.anidb)
    const tvdb = toPositiveInt(item.thetvdb)
    const tmdb = toPositiveInt(item.themoviedb)
    const kitsu = toPositiveInt(item.kitsu)
    const anisearch = toPositiveInt(item.anisearch)
    const livechart = toPositiveInt(item.livechart)
    const simkl = toPositiveInt(item.simkl)
    const animePlanet = normalizeImdb(item.animeplanet)
    const ann = toPositiveInt(item.animenewsnetwork)
    const imdb = normalizeImdb(item.imdb)

    if (al && !apiByAl.has(al)) apiByAl.set(al, item)
    if (mal && !apiByMal.has(mal)) apiByMal.set(mal, item)
    if (adb && !apiByAnidb.has(adb)) apiByAnidb.set(adb, item)
    if (tvdb && !apiByTvdb.has(tvdb)) apiByTvdb.set(tvdb, item)
    if (tmdb && !apiByTmdb.has(tmdb)) apiByTmdb.set(tmdb, item)
    if (kitsu && !apiByKitsu.has(kitsu)) apiByKitsu.set(kitsu, item)
    if (anisearch && !apiByAnisearch.has(anisearch)) apiByAnisearch.set(anisearch, item)
    if (livechart && !apiByLivechart.has(livechart)) apiByLivechart.set(livechart, item)
    if (simkl && !apiBySimkl.has(simkl)) apiBySimkl.set(simkl, item)
    if (animePlanet && !apiByAnimePlanet.has(animePlanet)) apiByAnimePlanet.set(animePlanet, item)
    if (ann && !apiByAnn.has(ann)) apiByAnn.set(ann, item)
    if (imdb && !apiByImdb.has(imdb)) apiByImdb.set(imdb, item)
  }

  // Index ARM (MAL <-> AniList only)
  const armByAl = new Map()
  const armByMal = new Map()
  for (const item of arm) {
    const al = toPositiveInt(item.anilist_id)
    const mal = toPositiveInt(item.mal_id)
    if (al && mal) {
      if (!armByAl.has(al)) armByAl.set(al, mal)
      if (!armByMal.has(mal)) armByMal.set(mal, al)
    }
  }

  // Finalize per-source health counts
  const anibridgeKeysCount = anibridge
    ? Object.keys(anibridge).filter(k => !k.startsWith('$')).length
    : 0

  for (const s of sourceHealth) {
    if (s.id === 'animap') {
      s.entries = (animap.entries || []).length
      s.generatedAt = animap.generated_at ?? null
    } else if (s.id === 'anime-lists-xml') {
      s.entries = xmlByAnidb.size
    } else if (s.id === 'fribb') {
      s.entries = fribb.length
    } else if (s.id === 'animeapi') {
      s.entries = animeapi.length
    } else if (s.id === 'arm') {
      s.entries = arm.length
    } else if (s.id === 'anibridge') {
      s.entries = anibridgeKeysCount
      s.generatedAt = anibridge?.$meta?.generated_on ?? null
    }
  }

  // Prepend curated overrides info
  sourceHealth.unshift({
    id: 'curated-overrides',
    name: 'Curated Overrides',
    role: 'Verified split/edge-case patches (Overflow 113417, AoT Final Season Special 2 162314)',
    priority: 1,
    url: 'internal://replica-anizip/overrides.js',
    status: 'ok',
    httpStatus: null,
    entries: CURATED_OVERRIDES.length,
    loadTimeMs: 0,
    generatedAt: null,
    error: null
  })

  return {
    loadedAt: new Date().toISOString(),
    loadTimeMs: Date.now() - startedAt,
    health: sourceHealth,
    meta: {
      animapGeneratedAt: animap.generated_at ?? null,
      animapEntries: (animap.entries || []).length,
      animapAnime: (animap.anime || []).length,
      animeListsEntries: xmlByAnidb.size,
      fribbEntries: fribb.length,
      animeApiEntries: animeapi.length,
      armEntries: arm.length,
      anibridgeLoaded: Boolean(anibridge),
      anibridgeEntries: anibridgeKeysCount,
      anibridgeGeneratedAt: anibridge?.$meta?.generated_on ?? null,
      curatedOverrides: CURATED_OVERRIDES.length
    },
    animapByAl,
    animapByMal,
    animapByAnidb,
    animapAnimeById,
    xmlByAnidb,
    xmlByImdb,
    xmlByTvdb,
    xmlByTmdb,
    fribbByAl,
    fribbByMal,
    fribbByAnidb,
    fribbByTvdb,
    fribbByTmdb,
    fribbByKitsu,
    fribbByImdb,
    fribbByAnisearch,
    fribbByLivechart,
    fribbBySimkl,
    fribbByAnimePlanet,
    fribbByAnn,
    fribbByAnimeCountdown,
    apiByAl,
    apiByMal,
    apiByAnidb,
    apiByTvdb,
    apiByTmdb,
    apiByKitsu,
    apiByImdb,
    apiByAnisearch,
    apiByLivechart,
    apiBySimkl,
    apiByAnimePlanet,
    apiByAnn,
    armByAl,
    armByMal,
    anibridge
  }
}

/**
 * Fetches live AniList metadata for titles, format, episode count, images, and
 * `isAdult` (hentai/adult verification) — purely in memory.
 */
export async function fetchAnilistMetadataBatch(anilistIds) {
  const result = new Map()
  const uniqueIds = [...new Set(anilistIds.filter(id => Number.isInteger(id) && id > 0))]
  if (uniqueIds.length === 0) return result

  const now = Date.now()
  const uncached = []
  for (const id of uniqueIds) {
    const cached = anilistMetaCache.get(id)
    if (cached && now < cached.expiresAt) {
      result.set(id, cached.data)
    } else {
      uncached.push(id)
    }
  }
  if (uncached.length === 0) return result

  const query = `query($ids:[Int]){Page(page:1,perPage:50){media(id_in:$ids,type:ANIME){id idMal format episodes isAdult title{romaji english native} coverImage{large extraLarge} bannerImage}}}`

  const chunks = []
  for (let i = 0; i < uncached.length; i += 50) chunks.push(uncached.slice(i, i + 50))

  await Promise.all(chunks.map(async chunk => {
    try {
      const res = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query, variables: { ids: chunk } }),
        signal: AbortSignal.timeout(12000)
      })
      if (!res.ok) return
      const json = await res.json()
      const expiresAt = Date.now() + ANILIST_CACHE_TTL_MS
      for (const m of json?.data?.Page?.media || []) {
        anilistMetaCache.set(m.id, { expiresAt, data: m })
        result.set(m.id, m)
      }
    } catch {
      // Non-fatal: resolver still returns complete mapping data without live AniList enrichment
    }
  }))

  return result
}

/**
 * Live AniList anime title search (purely read-only, returns real IDs & covers).
 */
export async function searchAnilistByTitle(searchText, limit = 8) {
  const q = String(searchText || '').trim()
  if (q.length < 2) return []
  const perPage = Math.max(1, Math.min(Number(limit) || 8, 15))
  const query = `query($search:String,$perPage:Int){Page(page:1,perPage:$perPage){media(search:$search,type:ANIME,sort:[SEARCH_MATCH,POPULARITY_DESC]){id idMal format episodes seasonYear isAdult title{english romaji native} coverImage{medium}}}}`
  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables: { search: q, perPage } }),
      signal: AbortSignal.timeout(8000)
    })
    if (!res.ok) return []
    const json = await res.json()
    return (json?.data?.Page?.media || []).map(m => ({
      anilist_id: m.id,
      mal_id: m.idMal ?? null,
      title: m.title?.english || m.title?.romaji || m.title?.native || `AniList #${m.id}`,
      romaji: m.title?.romaji ?? null,
      format: m.format ?? null,
      episodes: m.episodes ?? null,
      year: m.seasonYear ?? null,
      isAdult: Boolean(m.isAdult),
      cover: m.coverImage?.medium ?? null
    }))
  } catch {
    return []
  }
}

function buildEpisodesFromAnimap(animapEntry, animapAnimeById, xmlEntry, partFilterOverride = null) {
  const episodes = {}
  let regularCount = 0
  let specialCount = 0

  const parts = partFilterOverride
    ? [partFilterOverride]
    : (animapEntry?.parts || [])

  for (const part of parts) {
    const anime = animapAnimeById.get(part.anidb_id)
    if (!anime) continue
    const pStart = part.start ?? -Infinity
    const pEnd = part.end ?? Infinity
    const isRegularPart = part.kind === 'regular'

    for (const block of anime.episodes || []) {
      if (block.kind !== part.kind) continue
      const oStart = Math.max(block.start, pStart)
      const oEnd = Math.min(block.end, pEnd)
      if (oStart > oEnd) continue

      const tvdbEntry = pickFirst(block.tvdb)
      for (let srcEp = oStart; srcEp <= oEnd; srcEp++) {
        const blockOffset = srcEp - block.start
        const outEpNum = partFilterOverride ? (srcEp - oStart + 1) : srcEp
        const epKey = isRegularPart ? String(outEpNum) : `S${outEpNum}`

        const tvdbSeason = tvdbEntry ? tvdbEntry.season : null
        const tvdbEpNum = tvdbEntry && blockOffset < (tvdbEntry.episode_ids?.length || 0)
          ? tvdbEntry.episode + blockOffset
          : null
        const tvdbEpId = tvdbEntry?.episode_ids?.[blockOffset] ?? null
        const anidbEid = block.anidb_episode_ids?.[blockOffset] ?? null

        const tmdbResolved = xmlEntry
          ? resolveAnimeListEpisode(xmlEntry, 'tmdb', isRegularPart ? 1 : 0, srcEp)
          : null

        const isSpecialPlacement = isRegularPart && tvdbSeason === 0
        const record = {
          episode: epKey,
          sourceEpisode: String(srcEp),
          anidbId: part.anidb_id,
          anidbEid,
          tvdbShowId: anime.tvdb_id ?? xmlEntry?.tvdbId ?? null,
          tvdbId: tvdbEpId,
          seasonNumber: tvdbSeason,
          episodeNumber: tvdbEpNum,
          absoluteEpisodeNumber: null,
          tmdbShowId: xmlEntry?.tmdbTvId ?? null,
          tmdbSeasonNumber: tmdbResolved && !tmdbResolved.ignored ? tmdbResolved.season : null,
          tmdbEpisodeNumber: tmdbResolved && !tmdbResolved.ignored ? tmdbResolved.episode : null,
          isSpecialPlacement,
          placementReason: isSpecialPlacement
            ? `AniDB regular ep ${srcEp} maps to TVDB S00E${tvdbEpNum}`
            : null,
          mappedBy: tvdbEntry ? 'cplieger/animap' : (tmdbResolved ? 'Anime-Lists/anime-lists' : 'unmapped')
        }

        if (isRegularPart) regularCount++
        else specialCount++
        episodes[epKey] = record
      }
    }

    if (!partFilterOverride && isRegularPart) {
      for (const block of anime.episodes || []) {
        if (block.kind !== 'special') continue
        const tvdbEntry = pickFirst(block.tvdb)
        for (let srcEp = block.start; srcEp <= block.end; srcEp++) {
          const blockOffset = srcEp - block.start
          const epKey = `S${srcEp}`
          if (episodes[epKey]) continue
          const tvdbSeason = tvdbEntry ? tvdbEntry.season : null
          const tvdbEpNum = tvdbEntry && blockOffset < (tvdbEntry.episode_ids?.length || 0)
            ? tvdbEntry.episode + blockOffset
            : null
          const tvdbEpId = tvdbEntry?.episode_ids?.[blockOffset] ?? null
          const anidbEid = block.anidb_episode_ids?.[blockOffset] ?? null
          const tmdbResolved = xmlEntry
            ? resolveAnimeListEpisode(xmlEntry, 'tmdb', 0, srcEp)
            : null

          episodes[epKey] = {
            episode: epKey,
            sourceEpisode: `S${srcEp}`,
            anidbId: part.anidb_id,
            anidbEid,
            tvdbShowId: anime.tvdb_id ?? xmlEntry?.tvdbId ?? null,
            tvdbId: tvdbEpId,
            seasonNumber: tvdbSeason,
            episodeNumber: tvdbEpNum,
            absoluteEpisodeNumber: null,
            tmdbShowId: xmlEntry?.tmdbTvId ?? null,
            tmdbSeasonNumber: tmdbResolved && !tmdbResolved.ignored ? tmdbResolved.season : null,
            tmdbEpisodeNumber: tmdbResolved && !tmdbResolved.ignored ? tmdbResolved.episode : null,
            isSpecialPlacement: tvdbSeason === 0,
            placementReason: null,
            mappedBy: tvdbEntry ? 'cplieger/animap' : (tmdbResolved ? 'Anime-Lists/anime-lists' : 'unmapped')
          }
          specialCount++
        }
      }
    }
  }

  return { episodes, episodeCount: regularCount, specialCount }
}

function buildFallbackEpisodesFromXml(xmlEntry, expectedEpisodeCount = null) {
  const episodes = {}
  if (!xmlEntry) return { episodes, episodeCount: 0, specialCount: 0 }

  let maxEp = expectedEpisodeCount || 0
  for (const rule of xmlEntry.rules) {
    if (rule.anidbSeason !== 1) continue
    if (rule.end !== null && rule.end > maxEp) maxEp = rule.end
    for (const p of rule.pairs) {
      if (p.src > maxEp) maxEp = p.src
    }
  }

  let regularCount = 0
  for (let ep = 1; ep <= maxEp; ep++) {
    const tvdbRes = resolveAnimeListEpisode(xmlEntry, 'tvdb', 1, ep)
    const tmdbRes = resolveAnimeListEpisode(xmlEntry, 'tmdb', 1, ep)
    episodes[String(ep)] = {
      episode: String(ep),
      sourceEpisode: String(ep),
      anidbId: xmlEntry.anidbId,
      anidbEid: null,
      tvdbShowId: xmlEntry.tvdbId,
      tvdbId: null,
      seasonNumber: tvdbRes && !tvdbRes.ignored ? tvdbRes.season : null,
      episodeNumber: tvdbRes && !tvdbRes.ignored ? tvdbRes.episode : null,
      absoluteEpisodeNumber: null,
      tmdbShowId: xmlEntry.tmdbTvId,
      tmdbSeasonNumber: tmdbRes && !tmdbRes.ignored ? tmdbRes.season : null,
      tmdbEpisodeNumber: tmdbRes && !tmdbRes.ignored ? tmdbRes.episode : null,
      isSpecialPlacement: tvdbRes?.season === 0,
      placementReason: tvdbRes?.season === 0 ? `Anime-Lists XML rule (${tvdbRes.via})` : null,
      mappedBy: 'Anime-Lists/anime-lists'
    }
    regularCount++
  }

  return { episodes, episodeCount: regularCount, specialCount: 0 }
}

function buildFallbackEpisodesFromAnibridge(abEntry) {
  const episodes = {}
  if (!abEntry) return { episodes, episodeCount: 0, specialCount: 0, tvdbId: null, tmdbId: null }

  const tvdbShows = mapKeyToAnibridge('tvdb_show', abEntry)
  const tmdbShows = mapKeyToAnibridge('tmdb_show', abEntry)
  const tvdbId = Number(Object.keys(tvdbShows)[0]) || null
  const tmdbId = Number(Object.keys(tmdbShows)[0]) || null

  const seen = new Set()
  if (tvdbId && tvdbShows[tvdbId]) {
    for (const [seasonStr, ranges] of Object.entries(tvdbShows[tvdbId])) {
      const season = Number(seasonStr)
      for (const r of ranges) {
        const src = r.source?.[0]
        const dst = r.target?.[0]
        if (!src || !dst || src.end === null || dst.end === null) continue
        const len = src.end - src.start + 1
        if (len <= 0 || len > 500) continue
        for (let i = 0; i < len; i++) {
          const epNum = src.start + i
          const mappedEp = dst.start + i <= dst.end ? dst.start + i : dst.start
          const key = String(epNum)
          if (seen.has(key)) continue
          seen.add(key)
          episodes[key] = {
            episode: key,
            sourceEpisode: key,
            anidbId: null,
            anidbEid: null,
            tvdbShowId: tvdbId,
            tvdbId: null,
            seasonNumber: season,
            episodeNumber: mappedEp,
            absoluteEpisodeNumber: null,
            tmdbShowId: tmdbId,
            tmdbSeasonNumber: null,
            tmdbEpisodeNumber: null,
            isSpecialPlacement: season === 0,
            placementReason: season === 0 ? 'AniBridge fallback (verify manually)' : null,
            mappedBy: 'anibridge/anibridge-mappings (fallback)'
          }
        }
      }
    }
  }

  return { episodes, episodeCount: seen.size, specialCount: 0, tvdbId, tmdbId }
}

/**
 * Formats an internal resolved entry into either exact `api.ani.zip` shape
 * or enriched shape including non-conflicting `extra` metadata.
 */
export function formatAniZipResponse(entry, { includeExtra = false } = {}) {
  if (!entry) return null

  const formattedEpisodes = {}
  for (const [epKey, ep] of Object.entries(entry.episodes || {})) {
    const out = {
      tvdbShowId: ep.tvdbShowId ?? null,
      tvdbId: ep.tvdbId ?? null,
      seasonNumber: ep.seasonNumber ?? null,
      episodeNumber: ep.episodeNumber ?? null,
      absoluteEpisodeNumber: ep.absoluteEpisodeNumber ?? null,
      ...(ep.airedBeforeSeasonNumber !== undefined && ep.airedBeforeSeasonNumber !== null
        ? { airedBeforeSeasonNumber: ep.airedBeforeSeasonNumber }
        : {}),
      ...(ep.airedBeforeEpisodeNumber !== undefined && ep.airedBeforeEpisodeNumber !== null
        ? { airedBeforeEpisodeNumber: ep.airedBeforeEpisodeNumber }
        : {}),
      title: ep.title && Object.keys(ep.title).length > 0 ? ep.title : {},
      airDate: ep.airDate ?? null,
      runtime: ep.runtime ?? null,
      ...(ep.finaleType ? { finaleType: ep.finaleType } : {}),
      overview: ep.overview ?? null,
      image: ep.image ?? null,
      episode: ep.episode ?? epKey,
      anidbEid: ep.anidbEid ?? null
    }

    if (includeExtra) {
      out.sourceEpisode = ep.sourceEpisode ?? epKey
      out.anidbId = ep.anidbId ?? null
      out.tmdbShowId = ep.tmdbShowId ?? null
      out.tmdbSeasonNumber = ep.tmdbSeasonNumber ?? null
      out.tmdbEpisodeNumber = ep.tmdbEpisodeNumber ?? null
      out.isSpecialPlacement = Boolean(ep.isSpecialPlacement)
      out.placementReason = ep.placementReason ?? null
      out.mappedBy = ep.mappedBy ?? null
    }

    formattedEpisodes[epKey] = out
  }

  const base = {
    titles: entry.titles || {},
    episodes: formattedEpisodes,
    episodeCount: entry.episodeCount ?? 0,
    specialCount: entry.specialCount ?? 0,
    images: entry.images || [],
    mappings: {
      animeplanet_id: entry.mappings?.animeplanet_id ?? null,
      kitsu_id: entry.mappings?.kitsu_id ?? null,
      mal_id: entry.mappings?.mal_id ?? null,
      type: entry.mappings?.type ?? null,
      anilist_id: entry.mappings?.anilist_id ?? null,
      anisearch_id: entry.mappings?.anisearch_id ?? null,
      anidb_id: entry.mappings?.anidb_id ?? null,
      notifymoe_id: entry.mappings?.notifymoe_id ?? null,
      livechart_id: entry.mappings?.livechart_id ?? null,
      thetvdb_id: entry.mappings?.thetvdb_id ?? null,
      imdb_id: entry.mappings?.imdb_id ?? null,
      themoviedb_id: entry.mappings?.themoviedb_id ?? null,
      simkl_id: entry.mappings?.simkl_id ?? null,
      animenewsnetwork_id: entry.mappings?.animenewsnetwork_id ?? null,
      animecountdown_id: entry.mappings?.animecountdown_id ?? null
    }
  }

  if (includeExtra) {
    base.extra = {
      ...entry.extra
    }
  }

  return base
}

/**
 * Resolves a single anime entry across all loaded in-memory databases.
 */
export function resolveSingleMapping(db, queryType, rawId, anilistMetaMap = new Map()) {
  const normalizedType = normalizeQueryType(queryType)
  if (!VALID_ID_TYPES.includes(normalizedType)) return null

  const isStringId = normalizedType === 'imdb_id' || normalizedType === 'animeplanet_id'
  const idNum = isStringId ? null : toPositiveInt(rawId)
  const stringQuery = isStringId ? normalizeImdb(rawId) : null
  if (!isStringId && idNum === null) return null
  if (isStringId && !stringQuery) return null

  let alId = normalizedType === 'anilist_id' ? idNum : null
  let malId = normalizedType === 'mal_id' ? idNum : null
  let anidbId = normalizedType === 'anidb_id' ? idNum : null
  let tvdbId = normalizedType === 'thetvdb_id' ? idNum : null
  let tmdbId = normalizedType === 'themoviedb_id' ? idNum : null
  let kitsuId = normalizedType === 'kitsu_id' ? idNum : null
  let imdbIdSeed = normalizedType === 'imdb_id' ? stringQuery : null
  const animePlanetSeed = normalizedType === 'animeplanet_id' ? stringQuery : null
  const anisearchSeed = normalizedType === 'anisearch_id' ? idNum : null
  const livechartSeed = normalizedType === 'livechart_id' ? idNum : null
  const simklSeed = normalizedType === 'simkl_id' ? idNum : null
  const annSeed = normalizedType === 'animenewsnetwork_id' ? idNum : null
  const countdownSeed = normalizedType === 'animecountdown_id' ? idNum : null

  const sourcesUsed = []

  // Step 1: Resolve primary identifiers across Fribb, AnimeAPI, XML, and ARM
  const initialFribb =
    (alId && db.fribbByAl.get(alId)) ||
    (malId && db.fribbByMal.get(malId)) ||
    (anidbId && db.fribbByAnidb.get(anidbId)) ||
    (tvdbId && db.fribbByTvdb.get(tvdbId)) ||
    (tmdbId && db.fribbByTmdb.get(tmdbId)) ||
    (kitsuId && db.fribbByKitsu.get(kitsuId)) ||
    (imdbIdSeed && db.fribbByImdb.get(imdbIdSeed)) ||
    (animePlanetSeed && db.fribbByAnimePlanet.get(animePlanetSeed)) ||
    (anisearchSeed && db.fribbByAnisearch.get(anisearchSeed)) ||
    (livechartSeed && db.fribbByLivechart.get(livechartSeed)) ||
    (simklSeed && db.fribbBySimkl.get(simklSeed)) ||
    (annSeed && db.fribbByAnn.get(annSeed)) ||
    (countdownSeed && db.fribbByAnimeCountdown.get(countdownSeed)) ||
    null

  if (initialFribb) {
    alId = firstNonNull(alId, toPositiveInt(initialFribb.anilist_id))
    malId = firstNonNull(malId, toPositiveInt(initialFribb.mal_id))
    anidbId = firstNonNull(anidbId, toPositiveInt(initialFribb.anidb_id))
    tvdbId = firstNonNull(tvdbId, toPositiveInt(initialFribb.tvdb_id))
    kitsuId = firstNonNull(kitsuId, toPositiveInt(initialFribb.kitsu_id))
    if (!tmdbId) {
      tmdbId = toPositiveInt(
        Array.isArray(initialFribb.themoviedb_id?.tv) ? initialFribb.themoviedb_id.tv[0] : initialFribb.themoviedb_id?.tv
      ) ?? toPositiveInt(
        Array.isArray(initialFribb.themoviedb_id?.movie) ? initialFribb.themoviedb_id.movie[0] : initialFribb.themoviedb_id?.movie
      )
    }
  }

  // Fallback seed from AnimeAPI if Fribb missed the queried ID
  const initialApi =
    (alId && db.apiByAl.get(alId)) ||
    (malId && db.apiByMal.get(malId)) ||
    (anidbId && db.apiByAnidb.get(anidbId)) ||
    (tvdbId && db.apiByTvdb.get(tvdbId)) ||
    (tmdbId && db.apiByTmdb.get(tmdbId)) ||
    (kitsuId && db.apiByKitsu.get(kitsuId)) ||
    (imdbIdSeed && db.apiByImdb.get(imdbIdSeed)) ||
    (animePlanetSeed && db.apiByAnimePlanet.get(animePlanetSeed)) ||
    (anisearchSeed && db.apiByAnisearch.get(anisearchSeed)) ||
    (livechartSeed && db.apiByLivechart.get(livechartSeed)) ||
    (simklSeed && db.apiBySimkl.get(simklSeed)) ||
    (annSeed && db.apiByAnn.get(annSeed)) ||
    null

  if (initialApi) {
    alId = firstNonNull(alId, toPositiveInt(initialApi.anilist))
    malId = firstNonNull(malId, toPositiveInt(initialApi.myanimelist))
    anidbId = firstNonNull(anidbId, toPositiveInt(initialApi.anidb))
    tvdbId = firstNonNull(tvdbId, toPositiveInt(initialApi.thetvdb))
    tmdbId = firstNonNull(tmdbId, toPositiveInt(initialApi.themoviedb))
    kitsuId = firstNonNull(kitsuId, toPositiveInt(initialApi.kitsu))
  }

  // Seed from XML when queried directly by imdb_id / tvdb_id / tmdb_id
  if (!anidbId) {
    const xmlSeed =
      (imdbIdSeed && db.xmlByImdb.get(imdbIdSeed)) ||
      (tvdbId && db.xmlByTvdb.get(tvdbId)) ||
      (tmdbId && db.xmlByTmdb.get(tmdbId)) ||
      null
    if (xmlSeed) {
      anidbId = xmlSeed.anidbId
      tvdbId = firstNonNull(tvdbId, xmlSeed.tvdbId)
      tmdbId = firstNonNull(tmdbId, xmlSeed.tmdbTvId, xmlSeed.tmdbMovieId)
    }
  }

  // ARM fill for MAL <-> AniList
  if (alId && !malId && db.armByAl.has(alId)) malId = db.armByAl.get(alId)
  if (malId && !alId && db.armByMal.has(malId)) alId = db.armByMal.get(malId)

  // Curated overrides check (handles Overflow 113417 & AoT Special 2 162314 cleanly)
  const overrides = findMatchingOverrides({ anilist_id: alId, mal_id: malId, anidb_id: anidbId })
  const primaryOverride = overrides[0] || null
  if (primaryOverride) {
    addUnique(sourcesUsed, 'Curated Overrides')
    alId = firstNonNull(alId, primaryOverride.ids?.anilist_id)
    malId = firstNonNull(malId, primaryOverride.ids?.mal_id)
    anidbId = firstNonNull(anidbId, primaryOverride.ids?.anidb_id)
    tvdbId = firstNonNull(tvdbId, primaryOverride.ids?.thetvdb_id)
    tmdbId = firstNonNull(tmdbId, toPositiveInt(primaryOverride.ids?.themoviedb_id))
    kitsuId = firstNonNull(kitsuId, primaryOverride.ids?.kitsu_id)
  }

  // animap lookup (AniList -> MAL -> AniDB)
  const animapEntry =
    (alId && db.animapByAl.get(alId)) ||
    (malId && pickFirst(db.animapByMal.get(malId))) ||
    (anidbId && pickFirst(db.animapByAnidb.get(anidbId))) ||
    null

  if (animapEntry) {
    addUnique(sourcesUsed, 'cplieger/animap')
    alId = firstNonNull(alId, toPositiveInt(animapEntry.anilist_id))
    malId = firstNonNull(malId, toPositiveInt(pickFirst(animapEntry.ids?.mal)))
    anidbId = firstNonNull(anidbId, toPositiveInt(pickFirst(animapEntry.ids?.anidb)))
  }

  // Re-check Fribb & AnimeAPI with newly discovered IDs
  const fribbEntry =
    (alId && db.fribbByAl.get(alId)) ||
    (malId && db.fribbByMal.get(malId)) ||
    (anidbId && db.fribbByAnidb.get(anidbId)) ||
    initialFribb ||
    null

  const apiEntry =
    (alId && db.apiByAl.get(alId)) ||
    (malId && db.apiByMal.get(malId)) ||
    (anidbId && db.apiByAnidb.get(anidbId)) ||
    initialApi ||
    null

  if (fribbEntry) addUnique(sourcesUsed, 'Fribb/anime-lists')
  if (apiEntry) addUnique(sourcesUsed, 'nattadasu/animeApi')
  if ((alId && db.armByAl.has(alId)) || (malId && db.armByMal.has(malId))) {
    addUnique(sourcesUsed, 'kawaiioverflow/arm')
  }

  if (apiEntry) {
    alId = firstNonNull(alId, toPositiveInt(apiEntry.anilist))
    malId = firstNonNull(malId, toPositiveInt(apiEntry.myanimelist))
    anidbId = firstNonNull(anidbId, toPositiveInt(apiEntry.anidb))
    kitsuId = firstNonNull(kitsuId, toPositiveInt(apiEntry.kitsu))
    tvdbId = firstNonNull(tvdbId, toPositiveInt(apiEntry.thetvdb))
    tmdbId = firstNonNull(tmdbId, toPositiveInt(apiEntry.themoviedb))
  }

  const animapAnime = anidbId ? db.animapAnimeById.get(anidbId) : null
  const xmlEntry = anidbId ? db.xmlByAnidb.get(anidbId) : null
  if (xmlEntry) addUnique(sourcesUsed, 'Anime-Lists/anime-lists')

  // Priority for TVDB ID: override > animap > Anime-Lists XML > Fribb > AnimeAPI > AniBridge
  const resolvedTvdbId = firstNonNull(
    primaryOverride?.ids?.thetvdb_id,
    animapAnime?.tvdb_id,
    xmlEntry?.tvdbId,
    toPositiveInt(fribbEntry?.tvdb_id),
    toPositiveInt(apiEntry?.thetvdb)
  )

  // Priority for TMDB ID: override > Anime-Lists XML > Fribb > AnimeAPI > AniBridge
  const resolvedTmdbId = firstNonNull(
    toPositiveInt(primaryOverride?.ids?.themoviedb_id),
    xmlEntry?.tmdbTvId,
    xmlEntry?.tmdbMovieId,
    toPositiveInt(Array.isArray(fribbEntry?.themoviedb_id?.tv) ? fribbEntry.themoviedb_id.tv[0] : fribbEntry?.themoviedb_id?.tv),
    toPositiveInt(Array.isArray(fribbEntry?.themoviedb_id?.movie) ? fribbEntry.themoviedb_id.movie[0] : fribbEntry?.themoviedb_id?.movie),
    toPositiveInt(apiEntry?.themoviedb)
  )

  const alMeta = alId ? anilistMetaMap.get(alId) : null
  if (alMeta) addUnique(sourcesUsed, 'AniList GraphQL')

  const abKey = alId ? `anilist:${alId}` : malId ? `mal:${malId}` : anidbId ? `anidb:${anidbId}:R` : null
  const abEntry = db.anibridge && abKey ? db.anibridge[abKey] : null

  let epData = { episodes: {}, episodeCount: 0, specialCount: 0 }
  let primaryEpisodeSource = null

  if (animapEntry && (animapEntry.parts?.length || primaryOverride?.part_filter)) {
    epData = buildEpisodesFromAnimap(
      animapEntry,
      db.animapAnimeById,
      xmlEntry,
      primaryOverride?.part_filter || null
    )
    primaryEpisodeSource = 'cplieger/animap'
  }

  if (epData.episodeCount === 0 && xmlEntry) {
    epData = buildFallbackEpisodesFromXml(xmlEntry, alMeta?.episodes ?? null)
    primaryEpisodeSource = 'Anime-Lists/anime-lists'
  }

  let finalTvdbId = resolvedTvdbId
  let finalTmdbId = resolvedTmdbId
  let anibridgeRejectedReason = null

  if (epData.episodeCount === 0 && abEntry) {
    const abEp = buildFallbackEpisodesFromAnibridge(abEntry)
    if (abEp.episodeCount > 0) {
      const safety = evaluateAnibridgeFallbackSafety({
        alMeta,
        xmlEntry,
        animapEntry,
        abEpisodes: abEp.episodes,
        abTvdbId: abEp.tvdbId,
        fribbEntry,
        expectedAnidbId: anidbId,
        db
      })
      if (safety.safe) {
        epData = { episodes: abEp.episodes, episodeCount: abEp.episodeCount, specialCount: abEp.specialCount }
        primaryEpisodeSource = 'anibridge/anibridge-mappings (fallback)'
        addUnique(sourcesUsed, 'anibridge/anibridge-mappings (fallback)')
        finalTvdbId = firstNonNull(finalTvdbId, abEp.tvdbId)
        finalTmdbId = firstNonNull(finalTmdbId, abEp.tmdbId)
      } else {
        anibridgeRejectedReason = safety.reason
      }
    }
  }

  if (primaryOverride?.explicit_episodes) {
    for (const [epKey, patch] of Object.entries(primaryOverride.explicit_episodes)) {
      epData.episodes[epKey] = {
        ...(epData.episodes[epKey] || {}),
        ...patch,
        mappedBy: 'Curated Overrides'
      }
    }
    epData.episodeCount = Object.keys(epData.episodes).filter(k => !k.startsWith('S')).length
    epData.specialCount = Object.keys(epData.episodes).filter(k => k.startsWith('S')).length
  }

  if (!alId && !malId && !anidbId && !finalTvdbId && !finalTmdbId && !kitsuId && !initialFribb && !initialApi) {
    return null
  }

  const extraMalIds = []
  for (const m of animapAnime?.mal_ids || []) addUnique(extraMalIds, m)
  for (const m of animapEntry?.ids?.mal || []) addUnique(extraMalIds, m)
  for (const m of primaryOverride?.extra_mal_ids || []) addUnique(extraMalIds, m)
  for (const m of primaryOverride?.related_mal_ids || []) addUnique(extraMalIds, m)
  if (malId) addUnique(extraMalIds, malId)
  if (alMeta?.idMal) addUnique(extraMalIds, alMeta.idMal)

  const specialPlacements = Object.values(epData.episodes)
    .filter(ep => ep.isSpecialPlacement && !ep.episode.startsWith('S'))
    .map(ep => ({
      episode: ep.episode,
      sourceEpisode: ep.sourceEpisode,
      tvdbSeason: ep.seasonNumber,
      tvdbEpisode: ep.episodeNumber,
      tvdbId: ep.tvdbId,
      reason: ep.placementReason
    }))

  const imdbId = firstNonNull(
    primaryOverride?.ids?.imdb_id,
    xmlEntry?.imdbId,
    Array.isArray(fribbEntry?.imdb_id) ? fribbEntry.imdb_id[0] : fribbEntry?.imdb_id,
    toStr(apiEntry?.imdb)
  )

  const titles = {}
  if (alMeta?.title?.english) titles.en = alMeta.title.english
  if (alMeta?.title?.romaji) titles['x-jat'] = alMeta.title.romaji
  if (alMeta?.title?.native) titles.ja = alMeta.title.native
  if (!titles['x-jat'] && xmlEntry?.name) titles['x-jat'] = xmlEntry.name

  const images = []
  if (alMeta?.coverImage?.extraLarge || alMeta?.coverImage?.large) {
    images.push({ coverType: 'Poster', url: alMeta.coverImage.extraLarge || alMeta.coverImage.large })
  }
  if (alMeta?.bannerImage) {
    images.push({ coverType: 'Banner', url: alMeta.bannerImage })
  }

  const isAdult = Boolean(alMeta?.isAdult ?? primaryOverride?.isAdult ?? false)
  const tmdbMediaType = xmlEntry?.tmdbTvId
    ? 'tv'
    : xmlEntry?.tmdbMovieId
      ? 'movie'
      : fribbEntry?.themoviedb_id?.tv
        ? 'tv'
        : fribbEntry?.themoviedb_id?.movie
          ? 'movie'
          : null

  const entry = {
    titles,
    episodes: epData.episodes,
    episodeCount: epData.episodeCount,
    specialCount: epData.specialCount,
    images,
    mappings: {
      animeplanet_id: firstNonNull(primaryOverride?.ids?.animeplanet_id, fribbEntry?.['anime-planet_id'], apiEntry?.animeplanet),
      kitsu_id: firstNonNull(primaryOverride?.ids?.kitsu_id, kitsuId, toPositiveInt(fribbEntry?.kitsu_id), toPositiveInt(apiEntry?.kitsu)),
      mal_id: firstNonNull(malId, alMeta?.idMal),
      type: firstNonNull(primaryOverride?.ids?.type, animapEntry?.type, fribbEntry?.type, alMeta?.format),
      anilist_id: alId,
      anisearch_id: firstNonNull(primaryOverride?.ids?.anisearch_id, toPositiveInt(fribbEntry?.anisearch_id), toPositiveInt(apiEntry?.anisearch)),
      anidb_id: anidbId,
      notifymoe_id: null,
      livechart_id: firstNonNull(primaryOverride?.ids?.livechart_id, toPositiveInt(fribbEntry?.livechart_id), toPositiveInt(apiEntry?.livechart)),
      thetvdb_id: finalTvdbId,
      imdb_id: imdbId,
      themoviedb_id: finalTmdbId !== null ? String(finalTmdbId) : null,
      simkl_id: firstNonNull(toPositiveInt(fribbEntry?.simkl_id), toPositiveInt(apiEntry?.simkl)),
      animenewsnetwork_id: firstNonNull(toPositiveInt(fribbEntry?.animenewsnetwork_id), toPositiveInt(apiEntry?.animenewsnetwork)),
      animecountdown_id: toPositiveInt(fribbEntry?.animecountdown_id)
    },
    extra: {
      isAdult,
      tmdbMediaType,
      extraMalIds,
      primaryEpisodeSource,
      sourcesUsed,
      hasCuratedOverride: Boolean(primaryOverride),
      overrideReason: primaryOverride?.reason ?? null,
      tvdbEnriched: false,
      tmdbDefaults: xmlEntry
        ? { tmdbTvId: xmlEntry.tmdbTvId, season: xmlEntry.tmdbSeason, offset: xmlEntry.tmdbOffset }
        : (primaryOverride?.tmdb_default ? { tmdbTvId: finalTmdbId, ...primaryOverride.tmdb_default } : null),
      xmlMappingRuleCount: xmlEntry?.rules?.length ?? 0,
      specialPlacements
    }
  }

  entry.extra.audit = auditResolvedEntry({
    entry,
    db,
    animapEntry,
    animapAnime,
    xmlEntry,
    fribbEntry,
    apiEntry,
    alMeta,
    primaryOverride,
    anibridgeRejectedReason
  })

  return entry
}

/**
 * Enriches a resolved entry with live TheTVDB v4 episode titles, overviews,
 * air dates, runtimes, finaleType, images, and artwork (when TVDB_API_KEY is configured).
 */
export async function enrichEntryWithTvdb(entry, tvdbClient) {
  if (!entry || !tvdbClient || !tvdbClient.isConfigured()) return entry
  const tvdbId = entry.mappings?.thetvdb_id
  if (!tvdbId) return entry

  const series = await tvdbClient.getSeries(tvdbId)
  if (!series) return entry

  let enrichedEpisodes = 0
  for (const ep of Object.values(entry.episodes || {})) {
    const match =
      (ep.tvdbId && series.episodesById.get(ep.tvdbId)) ||
      (ep.seasonNumber !== null && ep.episodeNumber !== null
        ? series.episodesByCoord.get(`${ep.seasonNumber}:${ep.episodeNumber}`)
        : null)
    if (!match) continue

    ep.tvdbShowId = match.tvdbShowId
    ep.tvdbId = ep.tvdbId ?? match.tvdbId
    if (match.absoluteEpisodeNumber !== null && ep.absoluteEpisodeNumber === null) {
      ep.absoluteEpisodeNumber = match.absoluteEpisodeNumber
    }
    if (match.airedBeforeSeasonNumber !== null) ep.airedBeforeSeasonNumber = match.airedBeforeSeasonNumber
    if (match.airedBeforeEpisodeNumber !== null) ep.airedBeforeEpisodeNumber = match.airedBeforeEpisodeNumber

    const mergedTitle = { ...(match.title || {}), ...(ep.title || {}) }
    ep.title = mergedTitle
    if (!ep.airDate && match.airDate) ep.airDate = match.airDate
    if (!ep.runtime && match.runtime) ep.runtime = match.runtime
    if (!ep.finaleType && match.finaleType) ep.finaleType = match.finaleType
    if (!ep.overview && match.overview) ep.overview = match.overview
    if (!ep.image && match.image) ep.image = match.image
    enrichedEpisodes++
  }

  // Merge series titles cleanly (keep AniList romaji/native when available)
  entry.titles = {
    ...(series.titles.en && !entry.titles.en ? { en: series.titles.en } : {}),
    ...(series.titles.ja && !entry.titles.ja ? { ja: series.titles.ja } : {}),
    ...entry.titles
  }

  // Prefer TVDB artworks in api.ani.zip coverType order (Banner, Poster, Fanart, Clearlogo)
  if (series.images.length > 0) {
    entry.images = series.images
  }

  entry.extra.tvdbEnriched = enrichedEpisodes > 0 || series.images.length > 0
  entry.extra.tvdbEpisodesMatched = enrichedEpisodes
  if (!entry.extra.sourcesUsed.includes('TheTVDB v4')) {
    entry.extra.sourcesUsed.push('TheTVDB v4')
  }

  return entry
}

/**
 * Queries one or more comma-separated IDs (e.g. `queryMappings(db, 'anilist_id', '59,21')`).
 * - Single ID -> returns exact `api.ani.zip`-style object (or null if missing).
 * - Multiple comma-separated IDs -> returns `{ [id]: resultOrNull }`.
 */
export async function queryMappings(
  db,
  queryType,
  rawIds,
  { enrichAnilist = true, tvdbClient = null, includeExtra = false } = {}
) {
  const normalizedType = normalizeQueryType(queryType)
  if (!VALID_ID_TYPES.includes(normalizedType)) {
    throw new Error(`Unsupported query parameter "${queryType}". Use one of: ${VALID_ID_TYPES.join(', ')}`)
  }

  const ids = [...new Set(String(rawIds).split(',').map(s => s.trim()).filter(Boolean))]
  if (ids.length === 0) return null

  // Resolve once to discover AniList IDs even when queried by MAL/AniDB/TVDB/TMDB/IMDb/etc.
  const preResolved = ids.map(id => resolveSingleMapping(db, normalizedType, id, new Map()))
  const discoveredAlIds = preResolved.map(r => r?.mappings?.anilist_id).filter(Boolean)

  const anilistMetaMap = enrichAnilist && discoveredAlIds.length > 0
    ? await fetchAnilistMetadataBatch(discoveredAlIds)
    : new Map()

  const resolvedEntries = await Promise.all(ids.map(async id => {
    const entry = resolveSingleMapping(db, normalizedType, id, anilistMetaMap)
    if (entry && tvdbClient?.isConfigured()) {
      await enrichEntryWithTvdb(entry, tvdbClient)
    }
    return [id, formatAniZipResponse(entry, { includeExtra })]
  }))

  if (ids.length === 1) {
    return resolvedEntries[0][1]
  }

  const results = {}
  for (const [id, data] of resolvedEntries) {
    results[id] = data
  }
  return results
}

const CORE_EDGE_CASES = [
  { id: 59, label: 'Chobits (ep 9 = S00E01, ep 18 = S00E02)', check: r => r.episodes['9']?.seasonNumber === 0 && r.episodes['9']?.episodeNumber === 1 && r.episodes['18']?.seasonNumber === 0 && r.episodes['18']?.episodeNumber === 2 },
  { id: 21, label: 'One Piece (542 = S15E26, 590 = S00E39)', check: r => r.episodes['542']?.seasonNumber === 15 && r.episodes['542']?.episodeNumber === 26 && r.episodes['590']?.seasonNumber === 0 && r.episodes['590']?.episodeNumber === 39 },
  { id: 113417, label: 'Overflow (isAdult ONA -> AniDB 15274, TVDB 373728)', check: r => r.mappings.anidb_id === 15274 && r.mappings.thetvdb_id === 373728 && r.mappings.themoviedb_id === '95897' && r.episodeCount === 8 && r.extra.isAdult === true },
  { id: 162314, label: 'AoT Final Season Special 2 (ep 1 = S04E30)', check: r => r.mappings.anidb_id === 17303 && r.mappings.thetvdb_id === 267440 && r.episodes['1']?.seasonNumber === 4 && r.episodes['1']?.episodeNumber === 30 },
  { id: 101, label: 'Air (S00E01 must NOT be ep 1)', check: r => r.episodes['1']?.seasonNumber === 1 && r.episodes['1']?.episodeNumber === 1 },
  { id: 5680, label: 'K-ON! (S00E18 must NOT be ep 1)', check: r => r.episodes['1']?.seasonNumber === 1 && r.episodes['1']?.episodeNumber === 1 },
  { id: 1743, label: 'Super Milk-Chan (S01E01-14 only)', check: r => r.episodes['1']?.seasonNumber === 1 && r.episodeCount === 14 },
  { id: 19603, label: 'Fate/stay night UBW (ep 1 = S00E01, ep 2 = S01E01)', check: r => r.episodes['1']?.seasonNumber === 0 && r.episodes['2']?.seasonNumber === 1 && r.episodes['2']?.episodeNumber === 1 },
  { id: 146065, label: 'Mushoku Tensei S2 (ep 1 = S02E01, S1 = S00)', check: r => r.episodes['1']?.seasonNumber === 2 && r.episodes['1']?.episodeNumber === 1 && r.episodes['S1']?.seasonNumber === 0 },
  { id: 144451, label: 'stars*collection! (fallback test)', check: r => r.mappings.thetvdb_id === 418274 }
]

/**
 * Runs the 10 strict edge-case assertion checks in parallel.
 */
export async function runVerificationReport(db, { tvdbClient = null } = {}) {
  const startedAt = Date.now()
  const metaMap = await fetchAnilistMetadataBatch(CORE_EDGE_CASES.map(t => t.id))

  const checks = await Promise.all(CORE_EDGE_CASES.map(async tc => {
    const res = resolveSingleMapping(db, 'anilist_id', tc.id, metaMap)
    if (res && tvdbClient?.isConfigured()) {
      await enrichEntryWithTvdb(res, tvdbClient)
    }
    const passed = res ? Boolean(tc.check(res)) : false
    return {
      anilist_id: tc.id,
      label: tc.label,
      passed,
      isAdult: res?.extra?.isAdult ?? false,
      anidb_id: res?.mappings?.anidb_id ?? null,
      mal_id: res?.mappings?.mal_id ?? null,
      tvdb_id: res?.mappings?.thetvdb_id ?? null,
      tmdb_id: res?.mappings?.themoviedb_id ?? null,
      episodeCount: res?.episodeCount ?? 0,
      specialCount: res?.specialCount ?? 0,
      tvdbEnriched: Boolean(res?.extra?.tvdbEnriched),
      primaryEpisodeSource: res?.extra?.primaryEpisodeSource ?? null,
      specialPlacements: res?.extra?.specialPlacements ?? []
    }
  }))

  return {
    checkedAt: new Date().toISOString(),
    elapsedMs: Date.now() - startedAt,
    databases: db.meta,
    passedCount: checks.filter(c => c.passed).length,
    totalChecks: checks.length,
    checks
  }
}

const CURATED_BATCH_IDS = [
  59, 21, 113417, 162314, 101, 5680, 1743, 19603, 146065, 144451,
  16498, 20958, 99147, 104578, 110277, 131681, 146984, 153845,
  1535, 5114, 11061, 9253, 20, 1735, 269, 1575, 2904, 20464,
  101922, 113415, 154587, 151807, 140960, 127230, 150672, 130003,
  21507, 101348, 21519, 199, 47, 1, 30, 19, 918, 21355, 5081,
  849, 2167, 21827, 101921, 21087, 11757, 10087, 12189, 10793,
  19815, 9919, 21459, 20605, 114129, 44, 87, 94, 151, 312
]

async function runWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length)
  let nextIdx = 0
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++
      results[idx] = await fn(items[idx], idx)
    }
  })
  await Promise.all(workers)
  return results
}

/**
 * Runs a fast parallel batch test across 100–500 real anime IDs (curated edge cases +
 * conflict audit cases + deterministically sampled entries from animap).
 */
export async function runBatchTestSuite(
  db,
  { limit = 150, concurrency = 24, enrichAnilist = true, tvdbClient = null, enrichTvdbLimit = 12 } = {}
) {
  const startedAt = Date.now()
  const targetCount = Math.max(20, Math.min(Number(limit) || 150, 500))

  const idSet = new Set(CURATED_BATCH_IDS)
  const animapIds = [...db.animapByAl.keys()].sort((a, b) => a - b)
  if (animapIds.length > 0 && idSet.size < targetCount) {
    const step = Math.max(1, Math.floor(animapIds.length / Math.max(1, targetCount - idSet.size)))
    for (let i = 0; i < animapIds.length && idSet.size < targetCount; i += step) {
      idSet.add(animapIds[i])
    }
  }
  const allIds = [...idSet].slice(0, targetCount)

  const metaMap = enrichAnilist ? await fetchAnilistMetadataBatch(allIds) : new Map()
  const edgeCheckById = new Map(CORE_EDGE_CASES.map(c => [c.id, c]))

  const results = await runWithConcurrency(allIds, concurrency, async (id, idx) => {
    const res = resolveSingleMapping(db, 'anilist_id', id, metaMap)
    if (res && tvdbClient?.isConfigured() && idx < enrichTvdbLimit) {
      await enrichEntryWithTvdb(res, tvdbClient)
    }

    const edgeCase = edgeCheckById.get(id)
    const validStructure = Boolean(
      res &&
      res.mappings?.anilist_id === id &&
      Object.values(res.episodes).every(ep =>
        (ep.seasonNumber === null || Number.isInteger(ep.seasonNumber)) &&
        (ep.episodeNumber === null || Number.isInteger(ep.episodeNumber))
      )
    )
    const passed = edgeCase
      ? Boolean(res && validStructure && edgeCase.check(res))
      : validStructure

    const title = res?.titles?.en || res?.titles?.['x-jat'] || res?.titles?.ja || `AniList #${id}`
    const audit = res?.extra?.audit

    return {
      anilist_id: id,
      title,
      type: res?.mappings?.type ?? 'UNKNOWN',
      isCoreCheck: Boolean(edgeCase),
      coreLabel: edgeCase?.label ?? null,
      passed,
      isAdult: Boolean(res?.extra?.isAdult),
      confidence: audit?.confidence ?? 'low',
      conflictCount: audit?.unresolvedConflicts ?? 0,
      blockedFallback: Boolean(audit?.conflicts?.some(c => c.severity === 'blocked')),
      warningCount: audit?.warnings?.length ?? 0,
      mal_id: res?.mappings?.mal_id ?? null,
      anidb_id: res?.mappings?.anidb_id ?? null,
      thetvdb_id: res?.mappings?.thetvdb_id ?? null,
      themoviedb_id: res?.mappings?.themoviedb_id ?? null,
      episodeCount: res?.episodeCount ?? 0,
      specialCount: res?.specialCount ?? 0,
      specialPlacementsCount: res?.extra?.specialPlacements?.length ?? 0,
      primaryEpisodeSource: res?.extra?.primaryEpisodeSource ?? 'none',
      tvdbEnriched: Boolean(res?.extra?.tvdbEnriched),
      sourcesCount: res?.extra?.sourcesUsed?.length ?? 0
    }
  })

  const elapsedMs = Date.now() - startedAt
  const summary = {
    total: results.length,
    passed: results.filter(r => r.passed).length,
    failed: results.filter(r => !r.passed).length,
    corePassed: results.filter(r => r.isCoreCheck && r.passed).length,
    coreTotal: results.filter(r => r.isCoreCheck).length,
    withTvdb: results.filter(r => r.thetvdb_id !== null).length,
    withTmdb: results.filter(r => r.themoviedb_id !== null).length,
    withAnidb: results.filter(r => r.anidb_id !== null).length,
    withEpisodes: results.filter(r => r.episodeCount > 0).length,
    withSpecialPlacements: results.filter(r => r.specialPlacementsCount > 0).length,
    adultDetected: results.filter(r => r.isAdult).length,
    highConfidence: results.filter(r => r.confidence === 'high').length,
    mediumConfidence: results.filter(r => r.confidence === 'medium').length,
    lowConfidence: results.filter(r => r.confidence === 'low').length,
    conflictsDetected: results.filter(r => r.conflictCount > 0).length,
    anibridgeBlocked: results.filter(r => r.blockedFallback).length,
    tvdbEnrichedCount: results.filter(r => r.tvdbEnriched).length,
    elapsedMs
  }

  return {
    checkedAt: new Date().toISOString(),
    summary,
    results
  }
}
