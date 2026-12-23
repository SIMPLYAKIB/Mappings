/**
 * Read-only Cross-Source Conflict & Integrity Auditor.
 *
 * Inspects every loaded database WITHOUT mutating or injecting conflicting data.
 * Computes multi-source consensus votes, confidence level, conflicts, and
 * actionable warnings for any resolved anime entry.
 */

function toPosInt(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : null
}

function pickFirst(arr) {
  return Array.isArray(arr) && arr.length > 0 ? arr[0] : null
}

function buildVoteSummary(field, votes, winnerValue, winnerSource) {
  const validVotes = votes.filter(v => v.value !== null && v.value !== undefined && v.value !== '')
  if (validVotes.length === 0) {
    return { field, winner: null, winnerSource: null, agreeCount: 0, totalVotes: 0, distinctValues: [], hasConflict: false }
  }

  const byVal = new Map()
  for (const v of validVotes) {
    const key = String(v.value)
    if (!byVal.has(key)) byVal.set(key, { value: v.value, sources: [] })
    byVal.get(key).sources.push(v.source)
  }

  const distinctValues = [...byVal.values()].sort((a, b) => b.sources.length - a.sources.length)
  const winnerKey = winnerValue !== null && winnerValue !== undefined ? String(winnerValue) : null
  const agreeEntry = winnerKey ? byVal.get(winnerKey) : null
  const hasConflict = distinctValues.length > 1

  return {
    field,
    winner: winnerValue ?? null,
    winnerSource: winnerSource ?? null,
    agreeCount: agreeEntry ? agreeEntry.sources.length : 0,
    totalVotes: validVotes.length,
    distinctValues,
    hasConflict
  }
}

/**
 * Checks whether an AniBridge fallback entry looks conflict-prone (e.g. maps
 * regular episode 1 of a TV show into TVDB S00 movie slot, or collides with
 * a different franchise's AniDB ID).
 */
export function evaluateAnibridgeFallbackSafety({
  alMeta,
  xmlEntry,
  animapEntry,
  abEpisodes,
  abTvdbId,
  fribbEntry,
  expectedAnidbId,
  db
}) {
  if (!abEpisodes || Object.keys(abEpisodes).length === 0) {
    return { safe: false, reason: 'AniBridge entry has no usable episode ranges' }
  }

  // Rule 1: Refuse if a TV show's regular ep 1 is mapped to TVDB season 0 (Air / K-ON! movie mixup pattern)
  const format = alMeta?.format ?? fribbEntry?.type ?? null
  const ep1 = abEpisodes['1']
  if (format === 'TV' && ep1 && ep1.seasonNumber === 0 && !xmlEntry && !animapEntry) {
    return {
      safe: false,
      reason: 'Rejected AniBridge fallback: TV series episode 1 mapped to S00 (possible movie/special mixup)'
    }
  }

  // Rule 2: Refuse if AniBridge tvdb_id is explicitly assigned to a different AniDB entry with no overlap
  if (abTvdbId && expectedAnidbId && db?.xmlByTvdb?.has(abTvdbId)) {
    const xmlOwner = db.xmlByTvdb.get(abTvdbId)
    if (xmlOwner && xmlOwner.anidbId !== expectedAnidbId) {
      return {
        safe: false,
        reason: `Rejected AniBridge fallback: TVDB ${abTvdbId} belongs to AniDB ${xmlOwner.anidbId}, not ${expectedAnidbId}`
      }
    }
  }

  return { safe: true, reason: null }
}

/**
 * Runs a full read-only cross-source conflict audit for a resolved anime entry.
 */
export function auditResolvedEntry({
  entry,
  db,
  animapEntry,
  animapAnime,
  xmlEntry,
  fribbEntry,
  apiEntry,
  alMeta,
  primaryOverride,
  anibridgeRejectedReason = null
}) {
  const conflicts = []
  const warnings = []

  // Collect raw votes across every source for core IDs
  const tvdbVotes = [
    primaryOverride?.ids?.thetvdb_id ? { source: 'Curated Overrides', value: toPosInt(primaryOverride.ids.thetvdb_id) } : null,
    animapAnime?.tvdb_id ? { source: 'cplieger/animap', value: toPosInt(animapAnime.tvdb_id) } : null,
    xmlEntry?.tvdbId ? { source: 'Anime-Lists XML', value: toPosInt(xmlEntry.tvdbId) } : null,
    fribbEntry?.tvdb_id ? { source: 'Fribb/anime-lists', value: toPosInt(fribbEntry.tvdb_id) } : null,
    apiEntry?.thetvdb ? { source: 'nattadasu/animeApi', value: toPosInt(apiEntry.thetvdb) } : null
  ].filter(Boolean)

  const fribbTmdbTv = Array.isArray(fribbEntry?.themoviedb_id?.tv)
    ? fribbEntry.themoviedb_id.tv[0]
    : fribbEntry?.themoviedb_id?.tv
  const fribbTmdbMovie = Array.isArray(fribbEntry?.themoviedb_id?.movie)
    ? fribbEntry.themoviedb_id.movie[0]
    : fribbEntry?.themoviedb_id?.movie
  const fribbTmdb = toPosInt(fribbTmdbTv) ?? toPosInt(fribbTmdbMovie)

  const tmdbVotes = [
    primaryOverride?.ids?.themoviedb_id ? { source: 'Curated Overrides', value: toPosInt(primaryOverride.ids.themoviedb_id) } : null,
    xmlEntry?.tmdbTvId ? { source: 'Anime-Lists XML', value: toPosInt(xmlEntry.tmdbTvId) } : null,
    !xmlEntry?.tmdbTvId && xmlEntry?.tmdbMovieId ? { source: 'Anime-Lists XML', value: toPosInt(xmlEntry.tmdbMovieId) } : null,
    fribbTmdb ? { source: 'Fribb/anime-lists', value: fribbTmdb } : null,
    apiEntry?.themoviedb ? { source: 'nattadasu/animeApi', value: toPosInt(apiEntry.themoviedb) } : null
  ].filter(Boolean)

  const anidbVotes = [
    primaryOverride?.ids?.anidb_id ? { source: 'Curated Overrides', value: toPosInt(primaryOverride.ids.anidb_id) } : null,
    animapEntry?.ids?.anidb?.length ? { source: 'cplieger/animap', value: toPosInt(pickFirst(animapEntry.ids.anidb)) } : null,
    fribbEntry?.anidb_id ? { source: 'Fribb/anime-lists', value: toPosInt(fribbEntry.anidb_id) } : null,
    apiEntry?.anidb ? { source: 'nattadasu/animeApi', value: toPosInt(apiEntry.anidb) } : null
  ].filter(Boolean)

  const malVotes = [
    primaryOverride?.ids?.mal_id ? { source: 'Curated Overrides', value: toPosInt(primaryOverride.ids.mal_id) } : null,
    alMeta?.idMal ? { source: 'AniList GraphQL', value: toPosInt(alMeta.idMal) } : null,
    animapEntry?.ids?.mal?.length ? { source: 'cplieger/animap', value: toPosInt(pickFirst(animapEntry.ids.mal)) } : null,
    fribbEntry?.mal_id ? { source: 'Fribb/anime-lists', value: toPosInt(fribbEntry.mal_id) } : null,
    apiEntry?.myanimelist ? { source: 'nattadasu/animeApi', value: toPosInt(apiEntry.myanimelist) } : null
  ].filter(Boolean)

  const tvdbSummary = buildVoteSummary('thetvdb_id', tvdbVotes, entry.mappings.thetvdb_id, entry.extra?.primaryEpisodeSource)
  const tmdbSummary = buildVoteSummary('themoviedb_id', tmdbVotes, toPosInt(entry.mappings.themoviedb_id), 'Anime-Lists XML / Fribb')
  const anidbSummary = buildVoteSummary('anidb_id', anidbVotes, entry.mappings.anidb_id, primaryOverride ? 'Curated Overrides' : 'cplieger/animap')
  const malSummary = buildVoteSummary('mal_id', malVotes, entry.mappings.mal_id, 'AniList / animap')

  const consensus = {
    thetvdb_id: tvdbSummary,
    themoviedb_id: tmdbSummary,
    anidb_id: anidbSummary,
    mal_id: malSummary
  }

  for (const summary of Object.values(consensus)) {
    if (!summary.hasConflict) continue
    // Ignore minor case where curated override intentionally repairs missing/wrong upstream ID
    const isResolvedByOverride = Boolean(primaryOverride)
    const severity = isResolvedByOverride ? 'resolved' : 'warning'
    conflicts.push({
      field: summary.field,
      severity,
      winner: summary.winner,
      alternatives: summary.distinctValues.map(d => ({ value: d.value, sources: d.sources })),
      note: isResolvedByOverride
        ? `Resolved safely by curated override (${summary.winner})`
        : `Sources disagree on ${summary.field}; kept priority winner ${summary.winner} without mixing`
    })
  }

  if (anibridgeRejectedReason) {
    conflicts.push({
      field: 'anibridge_fallback',
      severity: 'blocked',
      winner: null,
      alternatives: [],
      note: anibridgeRejectedReason
    })
  }

  // Warnings (non-blocking data quality observations)
  if (entry.extra?.isAdult) {
    warnings.push('Adult/hentai title detected (verified via AniList isAdult flag).')
  }

  if (entry.extra?.primaryEpisodeSource === 'anibridge/anibridge-mappings (fallback)') {
    warnings.push('Using AniBridge lowest-priority fallback because animap and Anime-Lists XML lack episodes.')
  }

  if (
    alMeta?.episodes &&
    entry.episodeCount > 0 &&
    alMeta.episodes !== entry.episodeCount &&
    alMeta.format === 'TV'
  ) {
    warnings.push(
      `Episode count differs from AniList metadata (mapped: ${entry.episodeCount}, AniList: ${alMeta.episodes}).`
    )
  }

  if (!entry.mappings.thetvdb_id && !entry.mappings.themoviedb_id) {
    warnings.push('No TVDB or TMDB show ID linked in upstream databases.')
  }

  const unmappedRegularCount = Object.values(entry.episodes || {}).filter(
    ep => !ep.episode.startsWith('S') && ep.seasonNumber === null && ep.tmdbSeasonNumber === null
  ).length
  if (unmappedRegularCount > 0) {
    warnings.push(`${unmappedRegularCount} regular episode(s) lack TVDB/TMDB season coordinates.`)
  }

  // Confidence rating
  const unresolvedConflicts = conflicts.filter(c => c.severity === 'warning' || c.severity === 'blocked').length
  const totalConsensusChecks = [tvdbSummary, anidbSummary, malSummary].filter(s => s.totalVotes > 0)
  const agreedMultiSource = totalConsensusChecks.filter(s => s.agreeCount >= 2).length

  let confidence = 'medium'
  if (unresolvedConflicts === 0 && agreedMultiSource >= 2 && entry.episodeCount > 0) {
    confidence = 'high'
  } else if (unresolvedConflicts >= 2 || (!entry.mappings.thetvdb_id && !entry.mappings.themoviedb_id && entry.episodeCount === 0)) {
    confidence = 'low'
  }

  // Find sibling AniList entries sharing the exact same TVDB show ID (read-only navigation helper)
  const relatedByTvdb = []
  if (entry.mappings.thetvdb_id && db?.animapByAl) {
    for (const [otherAlId, otherEntry] of db.animapByAl.entries()) {
      if (otherAlId === entry.mappings.anilist_id) continue
      const firstAnidb = pickFirst(otherEntry.ids?.anidb)
      const otherAnime = firstAnidb ? db.animapAnimeById.get(firstAnidb) : null
      if (otherAnime?.tvdb_id === entry.mappings.thetvdb_id) {
        relatedByTvdb.push({
          anilist_id: otherAlId,
          type: otherEntry.type ?? 'UNKNOWN',
          anidb_id: firstAnidb ?? null,
          mal_id: pickFirst(otherEntry.ids?.mal) ?? null
        })
        if (relatedByTvdb.length >= 16) break
      }
    }
    relatedByTvdb.sort((a, b) => a.anilist_id - b.anilist_id)
  }

  return {
    confidence,
    unresolvedConflicts,
    conflicts,
    warnings,
    consensus,
    relatedByTvdb
  }
}
