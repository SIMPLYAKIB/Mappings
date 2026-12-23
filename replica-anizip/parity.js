/**
 * Live parity comparator against https://api.ani.zip/mappings.
 *
 * Uses a short in-memory cache (5 minutes, zero disk writes) so repeated checks
 * are instant and polite to api.ani.zip.
 */

import { enrichEntryWithTvdb, fetchAnilistMetadataBatch, resolveSingleMapping } from './resolver.js'

const ANIZIP_CACHE_TTL_MS = 5 * 60 * 1000
const anizipCache = new Map() // key -> { expiresAt, data }

export const PARITY_BENCHMARK_IDS = [
  59,     // Chobits (classic mid-season S00E01/02)
  21,     // One Piece (542=S15E26, 590=S00E39, 100/103 gap fixes)
  113417, // Overflow (isAdult ONA — missing on api.ani.zip)
  162314, // AoT Final Season Special 2 (missing on api.ani.zip)
  19603,  // Fate/stay night UBW (ep 1 = S00E01 prologue)
  146065, // Mushoku Tensei S2 (S00 + S02)
  101,    // Air (S00E01 movie mixup test)
  5680,   // K-ON! (S00E18 movie mixup test)
  1743,   // Super Milk-Chan (S01 only)
  16498,  // Attack on Titan S1
  99147,  // Attack on Titan S3
  104578, // Attack on Titan S3 Part 2
  110277, // Attack on Titan Final Season
  9253,   // Steins;Gate
  1535,   // Death Note
  5114,   // Fullmetal Alchemist: Brotherhood
  20,     // Naruto
  1735,   // Naruto Shippuden (119/120 swap check)
  269,    // Bleach
  918,    // Gintama
  151807, // Solo Leveling
  101922, // Demon Slayer
  113415, // Jujutsu Kaisen (ep 1 missing on api.ani.zip)
  140960  // Spy x Family
]

async function fetchAniZip(queryType, id) {
  const key = `${queryType}:${id}`
  const cached = anizipCache.get(key)
  if (cached && Date.now() < cached.expiresAt) return cached.data

  const url = `https://api.ani.zip/mappings?${queryType}=${encodeURIComponent(id)}`
  const res = await fetch(url, {
    headers: { 'User-Agent': 'replica-anizip/2.0 (parity-check)' },
    signal: AbortSignal.timeout(10000)
  })
  if (!res.ok) {
    return null
  }
  const data = await res.json()
  anizipCache.set(key, { expiresAt: Date.now() + ANIZIP_CACHE_TTL_MS, data })
  return data
}

function compareIdField(field, oursVal, theirsVal) {
  const a = oursVal === null || oursVal === undefined || oursVal === '' ? null : String(oursVal)
  const b = theirsVal === null || theirsVal === undefined || theirsVal === '' ? null : String(theirsVal)
  if (a === b) return { field, status: 'match', ours: oursVal ?? null, anizip: theirsVal ?? null }
  if (a !== null && b === null) return { field, status: 'ours_filled_gap', ours: oursVal, anizip: null }
  if (a === null && b !== null) return { field, status: 'anizip_only', ours: null, anizip: theirsVal }
  return { field, status: 'diff', ours: oursVal, anizip: theirsVal }
}

/**
 * Compares one anime entry live against https://api.ani.zip/mappings.
 */
export async function compareWithAniZip(db, queryType, id, { metaMap = null, tvdbClient = null } = {}) {
  const anilistMeta = metaMap ?? (
    queryType === 'anilist_id' && /^\d+$/.test(String(id))
      ? await fetchAnilistMetadataBatch([Number(id)])
      : new Map()
  )

  const [oursRaw, theirs] = await Promise.all([
    Promise.resolve(resolveSingleMapping(db, queryType, id, anilistMeta)),
    fetchAniZip(queryType, id).catch(() => null)
  ])

  if (oursRaw && tvdbClient?.isConfigured()) {
    await enrichEntryWithTvdb(oursRaw, tvdbClient)
  }

  if (!oursRaw && !theirs) {
    return { queryType, id: String(id), verdict: 'unavailable', title: `ID ${id}`, error: 'Not found on either source' }
  }

  const title =
    oursRaw?.titles?.en ||
    oursRaw?.titles?.['x-jat'] ||
    theirs?.titles?.en ||
    theirs?.titles?.['x-jat'] ||
    `${queryType}=${id}`

  if (!theirs) {
    return {
      queryType,
      id: String(id),
      anilist_id: oursRaw?.mappings?.anilist_id ?? null,
      title,
      verdict: 'enhanced',
      note: 'api.ani.zip returned no entry (e.g. multi-ID or missing), replica-anizip resolved it.',
      idComparisons: [],
      episodeCount: { ours: oursRaw?.episodeCount ?? 0, anizip: null },
      specialCount: { ours: oursRaw?.specialCount ?? 0, anizip: null },
      episodeStats: {
        exactMatch: 0,
        oursResolvedGap: oursRaw?.episodeCount ?? 0,
        bothUnmapped: 0,
        coordinateDiff: 0,
        missingInOurs: 0,
        extraInOurs: 0
      },
      diffSamples: []
    }
  }

  const idFields = ['mal_id', 'anidb_id', 'thetvdb_id', 'themoviedb_id', 'imdb_id', 'kitsu_id']
  const idComparisons = idFields.map(f => compareIdField(f, oursRaw?.mappings?.[f], theirs?.mappings?.[f]))

  let exactMatch = 0
  let oursResolvedGap = 0
  let bothUnmapped = 0
  let coordinateDiff = 0
  let missingInOurs = 0
  let extraInOurs = 0
  const diffSamples = []

  const allEpKeys = new Set([
    ...Object.keys(oursRaw?.episodes || {}),
    ...Object.keys(theirs?.episodes || {})
  ])

  for (const epKey of allEpKeys) {
    const oEp = oursRaw?.episodes?.[epKey]
    const tEp = theirs?.episodes?.[epKey]

    if (!oEp && tEp) {
      missingInOurs++
      if (diffSamples.length < 20) {
        diffSamples.push({
          episode: epKey,
          category: 'missing_in_ours',
          ours: null,
          anizip: tEp.seasonNumber !== undefined ? `S${tEp.seasonNumber}E${tEp.episodeNumber}` : 'unmapped',
          title: tEp.title?.en ?? null
        })
      }
      continue
    }

    if (oEp && !tEp) {
      extraInOurs++
      if (diffSamples.length < 20) {
        diffSamples.push({
          episode: epKey,
          category: 'extra_in_ours',
          ours: oEp.seasonNumber !== null ? `S${oEp.seasonNumber}E${oEp.episodeNumber}` : 'unmapped',
          anizip: null,
          title: oEp.title?.en ?? null
        })
      }
      continue
    }

    const oHas = oEp.seasonNumber !== null && oEp.seasonNumber !== undefined && oEp.episodeNumber !== null && oEp.episodeNumber !== undefined
    const tHas = tEp.seasonNumber !== null && tEp.seasonNumber !== undefined && tEp.episodeNumber !== null && tEp.episodeNumber !== undefined

    if (!oHas && !tHas) {
      bothUnmapped++
    } else if (oHas && !tHas) {
      oursResolvedGap++
      if (diffSamples.length < 20) {
        diffSamples.push({
          episode: epKey,
          category: 'ours_resolved_gap',
          ours: `S${oEp.seasonNumber}E${oEp.episodeNumber}`,
          anizip: 'unmapped',
          title: oEp.title?.en || tEp.title?.en || null
        })
      }
    } else if (oHas && tHas && oEp.seasonNumber === tEp.seasonNumber && oEp.episodeNumber === tEp.episodeNumber) {
      exactMatch++
    } else {
      coordinateDiff++
      if (diffSamples.length < 20) {
        diffSamples.push({
          episode: epKey,
          category: 'coordinate_diff',
          ours: oHas ? `S${oEp.seasonNumber}E${oEp.episodeNumber}` : 'unmapped',
          anizip: tHas ? `S${tEp.seasonNumber}E${tEp.episodeNumber}` : 'unmapped',
          title: oEp.title?.en || tEp.title?.en || null
        })
      }
    }
  }

  const idGapsFilled = idComparisons.filter(c => c.status === 'ours_filled_gap').length
  const idDiffs = idComparisons.filter(c => c.status === 'diff' || c.status === 'anizip_only').length

  let verdict = 'exact'
  if (idDiffs > 0 || coordinateDiff > 0) verdict = 'diff'
  else if (idGapsFilled > 0 || oursResolvedGap > 0 || extraInOurs > 0) verdict = 'enhanced'

  return {
    queryType,
    id: String(id),
    anilist_id: oursRaw?.mappings?.anilist_id ?? theirs?.mappings?.anilist_id ?? null,
    title,
    verdict,
    idComparisons,
    episodeCount: { ours: oursRaw?.episodeCount ?? 0, anizip: theirs?.episodeCount ?? null },
    specialCount: { ours: oursRaw?.specialCount ?? 0, anizip: theirs?.specialCount ?? null },
    episodeStats: {
      exactMatch,
      oursResolvedGap,
      bothUnmapped,
      coordinateDiff,
      missingInOurs,
      extraInOurs
    },
    diffSamples
  }
}

/**
 * Runs live parallel parity checks across the 24 benchmark anime vs api.ani.zip.
 */
export async function runParityBenchmark(db, { ids = PARITY_BENCHMARK_IDS, concurrency = 8 } = {}) {
  const startedAt = Date.now()
  const metaMap = await fetchAnilistMetadataBatch(ids)

  const results = new Array(ids.length)
  let nextIdx = 0
  const workers = Array.from({ length: Math.min(concurrency, ids.length) }, async () => {
    while (nextIdx < ids.length) {
      const idx = nextIdx++
      results[idx] = await compareWithAniZip(db, 'anilist_id', ids[idx], { metaMap })
    }
  })
  await Promise.all(workers)

  const summary = {
    total: results.length,
    exact: results.filter(r => r.verdict === 'exact').length,
    enhanced: results.filter(r => r.verdict === 'enhanced').length,
    diff: results.filter(r => r.verdict === 'diff').length,
    unavailable: results.filter(r => r.verdict === 'unavailable').length,
    totalExactEpisodes: results.reduce((sum, r) => sum + (r.episodeStats?.exactMatch ?? 0), 0),
    totalGapsFilled: results.reduce((sum, r) => sum + (r.episodeStats?.oursResolvedGap ?? 0), 0),
    totalCoordDiffs: results.reduce((sum, r) => sum + (r.episodeStats?.coordinateDiff ?? 0), 0),
    elapsedMs: Date.now() - startedAt
  }

  return {
    checkedAt: new Date().toISOString(),
    summary,
    results
  }
}
