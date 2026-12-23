export type IdType =
  | 'anilist_id'
  | 'mal_id'
  | 'anidb_id'
  | 'thetvdb_id'
  | 'themoviedb_id'
  | 'kitsu_id'
  | 'imdb_id'
  | 'simkl_id'
  | 'animeplanet_id'
  | 'anisearch_id'
  | 'livechart_id'
  | 'animenewsnetwork_id'
  | 'animecountdown_id'

export const ID_TYPE_OPTIONS: { value: IdType; label: string; placeholder: string; example: string }[] = [
  { value: 'anilist_id', label: 'AniList ID', placeholder: 'e.g. 59 or 59,21', example: '59,21' },
  { value: 'mal_id', label: 'MAL ID', placeholder: 'e.g. 40746 or 59', example: '40746' },
  { value: 'anidb_id', label: 'AniDB ID', placeholder: 'e.g. 15274 or 12', example: '15274' },
  { value: 'thetvdb_id', label: 'TheTVDB ID', placeholder: 'e.g. 72070 or 81797', example: '72070' },
  { value: 'themoviedb_id', label: 'TMDB ID', placeholder: 'e.g. 37527 or 95897', example: '37527' },
  { value: 'kitsu_id', label: 'Kitsu ID', placeholder: 'e.g. 40 or 42766', example: '40' },
  { value: 'imdb_id', label: 'IMDb ID', placeholder: 'e.g. tt0326672', example: 'tt0326672' },
  { value: 'simkl_id', label: 'Simkl ID', placeholder: 'e.g. 39931', example: '39931' },
  { value: 'animeplanet_id', label: 'Anime-Planet ID', placeholder: 'e.g. chobits', example: 'chobits' },
  { value: 'anisearch_id', label: 'AniSearch ID', placeholder: 'e.g. 14792', example: '14792' },
  { value: 'livechart_id', label: 'LiveChart ID', placeholder: 'e.g. 9681', example: '9681' },
  { value: 'animenewsnetwork_id', label: 'ANN ID', placeholder: 'e.g. 357', example: '357' },
  { value: 'animecountdown_id', label: 'AnimeCountdown ID', placeholder: 'e.g. 1234', example: '1234' }
]

export interface EpisodeRecord {
  tvdbShowId: number | null
  tvdbId: number | null
  seasonNumber: number | null
  episodeNumber: number | null
  absoluteEpisodeNumber: number | null
  airedBeforeSeasonNumber?: number | null
  airedBeforeEpisodeNumber?: number | null
  title: Record<string, string>
  airDate: string | null
  runtime: number | null
  finaleType?: string | null
  overview: string | null
  image: string | null
  episode: string
  anidbEid: number | null
  sourceEpisode?: string
  anidbId?: number | null
  tmdbShowId?: number | null
  tmdbSeasonNumber?: number | null
  tmdbEpisodeNumber?: number | null
  isSpecialPlacement?: boolean
  placementReason?: string | null
  mappedBy?: string | null
}

export interface MappingImage {
  coverType: string
  url: string
}

export interface SpecialPlacement {
  episode: string
  sourceEpisode: string
  tvdbSeason: number | null
  tvdbEpisode: number | null
  tvdbId: number | null
  reason: string | null
}

export interface AuditVoteSummary {
  field: string
  winner: number | string | null
  winnerSource: string | null
  agreeCount: number
  totalVotes: number
  distinctValues: { value: number | string; sources: string[] }[]
  hasConflict: boolean
}

export interface AuditConflict {
  field: string
  severity: 'resolved' | 'warning' | 'blocked'
  winner: number | string | null
  alternatives: { value: number | string; sources: string[] }[]
  note: string
}

export interface RelatedTvdbEntry {
  anilist_id: number
  type: string
  anidb_id: number | null
  mal_id: number | null
}

export interface EntryAudit {
  confidence: 'high' | 'medium' | 'low'
  unresolvedConflicts: number
  conflicts: AuditConflict[]
  warnings: string[]
  consensus: Record<string, AuditVoteSummary>
  relatedByTvdb: RelatedTvdbEntry[]
}

export interface MappingExtra {
  isAdult: boolean
  tmdbMediaType?: 'tv' | 'movie' | null
  extraMalIds: number[]
  primaryEpisodeSource: string | null
  sourcesUsed: string[]
  hasCuratedOverride: boolean
  overrideReason: string | null
  tvdbEnriched: boolean
  tvdbEpisodesMatched?: number
  tmdbDefaults: {
    tmdbTvId: number | null
    season: number | string | null
    offset?: number
    episodeOffset?: number
  } | null
  xmlMappingRuleCount: number
  specialPlacements: SpecialPlacement[]
  simkl_id?: number | null
  animenewsnetwork_id?: number | null
  audit?: EntryAudit
}

export interface MappingEntry {
  titles: Record<string, string>
  episodes: Record<string, EpisodeRecord>
  episodeCount: number
  specialCount: number
  images: MappingImage[]
  mappings: {
    animeplanet_id: string | null
    kitsu_id: number | null
    mal_id: number | null
    type: string | null
    anilist_id: number | null
    anisearch_id: number | null
    anidb_id: number | null
    notifymoe_id: string | null
    livechart_id: number | null
    thetvdb_id: number | null
    imdb_id: string | null
    themoviedb_id: string | null
    simkl_id: number | null
    animenewsnetwork_id: number | null
    animecountdown_id: number | null
  }
  extra?: MappingExtra
}

export interface SourceHealth {
  id: string
  name: string
  role: string
  priority: number
  url: string
  status: 'ok' | 'error' | 'not_configured' | 'configured'
  httpStatus: number | null
  entries: number | null
  loadTimeMs: number | null
  generatedAt: string | null
  error: string | null
}

export interface SourcesResponse {
  loadedAt: string
  loadTimeMs: number
  tvdbConfigured: boolean
  meta: Record<string, string | number | boolean | null>
  sources: SourceHealth[]
}

export interface VerifyCheck {
  anilist_id: number
  label: string
  passed: boolean
  isAdult: boolean
  anidb_id: number | null
  mal_id: number | null
  tvdb_id: number | null
  tmdb_id: string | null
  episodeCount: number
  specialCount: number
  tvdbEnriched: boolean
  primaryEpisodeSource: string | null
  specialPlacements: SpecialPlacement[]
}

export interface VerifyResponse {
  checkedAt: string
  elapsedMs: number
  passedCount: number
  totalChecks: number
  checks: VerifyCheck[]
}

export interface BatchTestRow {
  anilist_id: number
  title: string
  type: string
  isCoreCheck: boolean
  coreLabel: string | null
  passed: boolean
  isAdult: boolean
  confidence?: 'high' | 'medium' | 'low'
  conflictCount?: number
  blockedFallback?: boolean
  warningCount?: number
  mal_id: number | null
  anidb_id: number | null
  thetvdb_id: number | null
  themoviedb_id: string | null
  episodeCount: number
  specialCount: number
  specialPlacementsCount: number
  primaryEpisodeSource: string
  tvdbEnriched: boolean
  sourcesCount: number
}

export interface BatchTestResponse {
  checkedAt: string
  summary: {
    total: number
    passed: number
    failed: number
    corePassed: number
    coreTotal: number
    withTvdb: number
    withTmdb: number
    withAnidb: number
    withEpisodes: number
    withSpecialPlacements: number
    adultDetected: number
    highConfidence?: number
    mediumConfidence?: number
    lowConfidence?: number
    conflictsDetected?: number
    anibridgeBlocked?: number
    tvdbEnrichedCount: number
    elapsedMs: number
  }
  results: BatchTestRow[]
}

export interface SearchResultItem {
  anilist_id: number
  mal_id: number | null
  title: string
  romaji: string | null
  format: string | null
  episodes: number | null
  year: number | null
  isAdult: boolean
  cover: string | null
}

export interface ParityIdComparison {
  field: string
  status: 'match' | 'ours_filled_gap' | 'anizip_only' | 'diff'
  ours: number | string | null
  anizip: number | string | null
}

export interface ParityDiffSample {
  episode: string
  category: 'missing_in_ours' | 'extra_in_ours' | 'ours_resolved_gap' | 'coordinate_diff'
  ours: string | null
  anizip: string | null
  title: string | null
}

export interface ParityReport {
  queryType: string
  id: string
  anilist_id: number | null
  title: string
  verdict: 'exact' | 'enhanced' | 'diff' | 'unavailable'
  note?: string
  error?: string
  idComparisons?: ParityIdComparison[]
  episodeCount?: { ours: number; anizip: number | null }
  specialCount?: { ours: number; anizip: number | null }
  episodeStats?: {
    exactMatch: number
    oursResolvedGap: number
    bothUnmapped: number
    coordinateDiff: number
    missingInOurs: number
    extraInOurs: number
  }
  diffSamples?: ParityDiffSample[]
}

export interface ParityBenchmarkResponse {
  checkedAt: string
  summary: {
    total: number
    exact: number
    enhanced: number
    diff: number
    unavailable: number
    totalExactEpisodes: number
    totalGapsFilled: number
    totalCoordDiffs: number
    elapsedMs: number
  }
  results: ParityReport[]
}
