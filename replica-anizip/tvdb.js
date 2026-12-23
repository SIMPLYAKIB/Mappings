/**
 * Server-side TheTVDB v4 API client (purely in-memory caching, zero disk writes).
 *
 * Reads `process.env.TVDB_API_KEY` only. Never exposes or logs the API key.
 * Gracefully degrades to `null` when no key is configured.
 */

const TVDB_BASE = 'https://api4.thetvdb.com/v4'
const TOKEN_TTL_MS = 20 * 60 * 60 * 1000 // 20 hours (TVDB tokens last 30 days)
const SERIES_CACHE_TTL_MS = 15 * 60 * 1000 // 15 minutes
const MAX_EPISODE_PAGES = 6 // up to ~3,000 episodes per show (covers One Piece / Detective Conan)

const ARTWORK_TYPE_MAP = new Map([
  [1, 'Banner'],
  [2, 'Poster'],
  [3, 'Fanart'],
  [23, 'Clearlogo']
])

export function createTvdbClient({ apiKey = process.env.TVDB_API_KEY } = {}) {
  const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : ''
  let cachedToken = null
  let tokenExpiresAt = 0
  let tokenPromise = null
  let lastError = null
  let lastAuthAt = null
  let lastStatus = cleanKey ? 'configured' : 'not_configured'

  const seriesCache = new Map() // tvdbId -> { expiresAt, data }
  const inFlightSeries = new Map() // tvdbId -> Promise

  const isConfigured = () => cleanKey.length > 0

  async function login(force = false) {
    if (!isConfigured()) {
      lastStatus = 'not_configured'
      return null
    }
    if (!force && cachedToken && Date.now() < tokenExpiresAt) {
      return cachedToken
    }
    if (tokenPromise && !force) return tokenPromise

    tokenPromise = (async () => {
      try {
        const res = await fetch(`${TVDB_BASE}/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ apikey: cleanKey }),
          signal: AbortSignal.timeout(10000)
        })
        if (!res.ok) {
          lastStatus = 'error'
          lastError = `TVDB auth failed with HTTP ${res.status}`
          cachedToken = null
          tokenExpiresAt = 0
          return null
        }
        const json = await res.json()
        const token = json?.data?.token
        if (!token) {
          lastStatus = 'error'
          lastError = 'TVDB login response missing token'
          return null
        }
        cachedToken = token
        tokenExpiresAt = Date.now() + TOKEN_TTL_MS
        lastAuthAt = new Date().toISOString()
        lastStatus = 'ok'
        lastError = null
        return token
      } catch (err) {
        lastStatus = 'error'
        lastError = err instanceof Error ? err.message : 'TVDB auth error'
        return null
      } finally {
        tokenPromise = null
      }
    })()

    return tokenPromise
  }

  async function authedGet(pathname, retryOn401 = true) {
    const token = await login(false)
    if (!token) return null
    const res = await fetch(`${TVDB_BASE}${pathname}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(12000)
    })
    if (res.status === 401 && retryOn401) {
      const fresh = await login(true)
      if (!fresh) return null
      return authedGet(pathname, false)
    }
    if (res.status === 404) return null
    if (!res.ok) {
      throw new Error(`TVDB GET ${pathname} returned HTTP ${res.status}`)
    }
    return res.json()
  }

  async function fetchAllEpisodes(tvdbId, lang = null) {
    const all = []
    const epPath = lang ? `/series/${tvdbId}/episodes/official/${lang}` : `/series/${tvdbId}/episodes/official`
    for (let page = 0; page < MAX_EPISODE_PAGES; page++) {
      const json = await authedGet(`${epPath}?page=${page}`)
      const items = json?.data?.episodes || json?.data || []
      if (Array.isArray(items) && items.length > 0) {
        for (const ep of items) all.push(ep)
      }
      const next = json?.links?.next
      if (!next || !Array.isArray(items) || items.length === 0) break
    }
    return all
  }

  function extractImages(artworks = []) {
    const bestByType = new Map()
    for (const art of artworks) {
      const coverType = ARTWORK_TYPE_MAP.get(art?.type)
      if (!coverType || !art?.image) continue
      const score = Number(art.score) || 0
      const langBonus = art.language === 'eng' ? 10 : art.language === null || art.language === '' ? 5 : 0
      const rank = score + langBonus
      const prev = bestByType.get(coverType)
      if (!prev || rank > prev.rank) {
        bestByType.set(coverType, { coverType, url: art.image, rank })
      }
    }
    const order = ['Banner', 'Poster', 'Fanart', 'Clearlogo']
    const out = []
    for (const type of order) {
      const hit = bestByType.get(type)
      if (hit) out.push({ coverType: hit.coverType, url: hit.url })
    }
    return out
  }

  function normalizeSeriesData(tvdbId, extendedJson, baseEpisodes, engEpisodes, jpnEpisodes) {
    const data = extendedJson?.data || {}
    const engById = new Map()
    for (const ep of engEpisodes || []) {
      if (ep?.id) engById.set(ep.id, ep)
    }
    const jpnById = new Map()
    for (const ep of jpnEpisodes || []) {
      if (ep?.id) jpnById.set(ep.id, ep)
    }

    const episodesById = new Map()
    const episodesByCoord = new Map()

    for (const ep of baseEpisodes || []) {
      if (!ep?.id) continue
      const eng = engById.get(ep.id)
      const jpn = jpnById.get(ep.id)
      const title = {}
      if (jpn?.name) title.ja = jpn.name
      if (eng?.name) title.en = eng.name
      else if (ep.name) title.en = ep.name

      const normalized = {
        tvdbShowId: Number(tvdbId),
        tvdbId: ep.id,
        seasonNumber: typeof ep.seasonNumber === 'number' ? ep.seasonNumber : null,
        episodeNumber: typeof ep.number === 'number' ? ep.number : null,
        absoluteEpisodeNumber: typeof ep.absoluteNumber === 'number' && ep.absoluteNumber > 0 ? ep.absoluteNumber : null,
        airedBeforeSeasonNumber: typeof ep.airsBeforeSeason === 'number' ? ep.airsBeforeSeason : null,
        airedBeforeEpisodeNumber: typeof ep.airsBeforeEpisode === 'number' ? ep.airsBeforeEpisode : null,
        title,
        airDate: ep.aired || null,
        runtime: typeof ep.runtime === 'number' && ep.runtime > 0 ? ep.runtime : null,
        finaleType: ep.finaleType || null,
        overview: eng?.overview || ep.overview || null,
        image: ep.image || null
      }

      episodesById.set(ep.id, normalized)
      if (normalized.seasonNumber !== null && normalized.episodeNumber !== null) {
        episodesByCoord.set(`${normalized.seasonNumber}:${normalized.episodeNumber}`, normalized)
      }
    }

    const nameTranslations = data?.translations?.nameTranslations || []
    const titles = {}
    for (const t of nameTranslations) {
      if (!t?.name) continue
      if (t.language === 'eng' && !titles.en) titles.en = t.name
      if (t.language === 'jpn' && !titles.ja) titles.ja = t.name
    }
    if (!titles.en && data?.name) titles.en = data.name

    return {
      tvdbShowId: Number(tvdbId),
      name: data?.name || null,
      titles,
      images: extractImages(data?.artworks || []),
      episodesById,
      episodesByCoord,
      episodeTotal: episodesById.size
    }
  }

  async function getSeries(tvdbId) {
    const numId = Number(tvdbId)
    if (!isConfigured() || !Number.isInteger(numId) || numId <= 0) return null

    const cached = seriesCache.get(numId)
    if (cached && Date.now() < cached.expiresAt) return cached.data

    if (inFlightSeries.has(numId)) return inFlightSeries.get(numId)

    const promise = (async () => {
      try {
        const [extended, baseEpisodes, engEpisodes, jpnEpisodes] = await Promise.all([
          authedGet(`/series/${numId}/extended?meta=translations`),
          fetchAllEpisodes(numId, null),
          fetchAllEpisodes(numId, 'eng').catch(() => []),
          fetchAllEpisodes(numId, 'jpn').catch(() => [])
        ])
        if (!extended?.data) return null
        const normalized = normalizeSeriesData(numId, extended, baseEpisodes, engEpisodes, jpnEpisodes)
        seriesCache.set(numId, { expiresAt: Date.now() + SERIES_CACHE_TTL_MS, data: normalized })
        return normalized
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'TVDB series fetch error'
        return null
      } finally {
        inFlightSeries.delete(numId)
      }
    })()

    inFlightSeries.set(numId, promise)
    return promise
  }

  async function checkHealth() {
    if (!isConfigured()) {
      return {
        configured: false,
        status: 'not_configured',
        cachedSeries: seriesCache.size,
        lastAuthAt: null,
        error: 'Set TVDB_API_KEY in server environment to enable live TVDB v4 episode titles, overviews, air dates, and artwork.'
      }
    }
    const token = await login(false)
    return {
      configured: true,
      status: token ? 'ok' : lastStatus,
      cachedSeries: seriesCache.size,
      lastAuthAt,
      error: token ? null : lastError
    }
  }

  return {
    isConfigured,
    getSeries,
    checkHealth,
    getCachedSeriesCount: () => seriesCache.size
  }
}
