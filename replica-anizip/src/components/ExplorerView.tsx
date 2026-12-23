import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, ExternalLink, Scale, Search, ShieldAlert, ShieldCheck } from 'lucide-react'
import {
  ID_TYPE_OPTIONS,
  type EpisodeRecord,
  type IdType,
  type MappingEntry,
  type ParityReport,
  type SearchResultItem
} from '../types'
import { JsonViewer } from './JsonViewer'

interface ExplorerViewProps {
  idType: IdType
  idValue: string
  onQueryChange: (type: IdType, value: string) => void
  onSubmitQuery: (type?: IdType, value?: string) => void
  loading: boolean
  error: string | null
  rawResponse: MappingEntry | Record<string, MappingEntry | null> | null
  exactResponse: MappingEntry | Record<string, MappingEntry | null> | null
  isMulti: boolean
  tvdbConfigured: boolean
}

const PRESETS: { label: string; type: IdType; value: string }[] = [
  { label: 'Chobits (59)', type: 'anilist_id', value: '59' },
  { label: 'One Piece (21)', type: 'anilist_id', value: '21' },
  { label: 'Multi: 59,21', type: 'anilist_id', value: '59,21' },
  { label: 'Overflow (113417)', type: 'anilist_id', value: '113417' },
  { label: 'AoT Special 2 (162314)', type: 'anilist_id', value: '162314' },
  { label: 'Conflict Case (94)', type: 'anilist_id', value: '94' },
  { label: 'MAL 40746', type: 'mal_id', value: '40746' },
  { label: 'AniDB 15274', type: 'anidb_id', value: '15274' },
  { label: 'IMDb tt0326672', type: 'imdb_id', value: 'tt0326672' }
]

type EpisodeFilter = 'all' | 'regular' | 'special' | 'placed_s0'

function formatCoord(season: number | null | undefined, ep: number | null | undefined): string {
  if (season === null || season === undefined || ep === null || ep === undefined) return '—'
  return `S${String(season).padStart(2, '0')}E${String(ep).padStart(2, '0')}`
}

function isSingleMapping(data: unknown): data is MappingEntry {
  return Boolean(data && typeof data === 'object' && 'mappings' in data && 'episodes' in data)
}

export function ExplorerView({
  idType,
  idValue,
  onQueryChange,
  onSubmitQuery,
  loading,
  error,
  rawResponse,
  exactResponse,
  isMulti,
  tvdbConfigured
}: ExplorerViewProps) {
  const [outputMode, setOutputMode] = useState<'overview' | 'json'>('overview')
  const [jsonFormat, setJsonFormat] = useState<'exact' | 'extra'>('exact')
  const [selectedMultiKey, setSelectedMultiKey] = useState<string>('')
  const [epFilter, setEpFilter] = useState<EpisodeFilter>('all')
  const [epSearch, setEpSearch] = useState('')
  const [showAuditVotes, setShowAuditVotes] = useState(false)

  // Live title search suggestions (triggers only when typing non-numeric text)
  const [titleResults, setTitleResults] = useState<SearchResultItem[]>([])
  const [searchingTitle, setSearchingTitle] = useState(false)

  // Live single-show parity check vs api.ani.zip
  const [parityReport, setParityReport] = useState<ParityReport | null>(null)
  const [parityLoading, setParityLoading] = useState(false)

  const trimmedInput = idValue.trim()
  const looksLikeTitle =
    trimmedInput.length >= 2 &&
    idType === 'anilist_id' &&
    !/^[\d,\s]+$/.test(trimmedInput)

  useEffect(() => {
    if (!looksLikeTitle) {
      setTitleResults([])
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setSearchingTitle(true)
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmedInput)}&limit=6`, {
          signal: controller.signal
        })
        if (res.ok) {
          const json = await res.json()
          setTitleResults(Array.isArray(json.results) ? json.results : [])
        }
      } catch {
        // Ignore aborted requests
      } finally {
        setSearchingTitle(false)
      }
    }, 280)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [trimmedInput, looksLikeTitle])

  const multiKeys = useMemo(() => {
    if (!rawResponse || isSingleMapping(rawResponse)) return []
    return Object.keys(rawResponse)
  }, [rawResponse, isMulti])

  useEffect(() => {
    if (multiKeys.length > 0 && (!selectedMultiKey || !multiKeys.includes(selectedMultiKey))) {
      setSelectedMultiKey(multiKeys[0])
    }
  }, [multiKeys, selectedMultiKey])

  const activeEntry: MappingEntry | null = useMemo(() => {
    if (!rawResponse) return null
    if (isSingleMapping(rawResponse)) return rawResponse
    const dict = rawResponse as Record<string, MappingEntry | null>
    return dict[selectedMultiKey] ?? null
  }, [rawResponse, selectedMultiKey])

  useEffect(() => {
    setParityReport(null)
    setShowAuditVotes(false)
  }, [activeEntry?.mappings?.anilist_id, selectedMultiKey])

  const handleCheckLiveParity = async () => {
    if (!activeEntry?.mappings?.anilist_id) return
    setParityLoading(true)
    try {
      const res = await fetch(`/api/parity?anilist_id=${activeEntry.mappings.anilist_id}`)
      if (res.ok) {
        setParityReport(await res.json())
      }
    } finally {
      setParityLoading(false)
    }
  }

  const activeJsonPayload = useMemo(() => {
    if (jsonFormat === 'exact') return exactResponse ?? rawResponse
    return rawResponse
  }, [jsonFormat, exactResponse, rawResponse])

  const episodeRows = useMemo<EpisodeRecord[]>(() => {
    if (!activeEntry?.episodes) return []
    const all = Object.values(activeEntry.episodes)
    all.sort((a, b) => {
      const aSpec = a.episode.startsWith('S')
      const bSpec = b.episode.startsWith('S')
      if (aSpec !== bSpec) return aSpec ? 1 : -1
      const aNum = Number(a.episode.replace(/^S/, '')) || 0
      const bNum = Number(b.episode.replace(/^S/, '')) || 0
      return aNum - bNum
    })

    const needle = epSearch.trim().toLowerCase()
    return all.filter(ep => {
      if (epFilter === 'regular' && ep.episode.startsWith('S')) return false
      if (epFilter === 'special' && !ep.episode.startsWith('S')) return false
      if (epFilter === 'placed_s0' && (!ep.isSpecialPlacement || ep.episode.startsWith('S'))) return false
      if (!needle) return true
      const titleText = `${ep.title?.en ?? ''} ${ep.title?.ja ?? ''} ${ep.episode} ${formatCoord(ep.seasonNumber, ep.episodeNumber)}`.toLowerCase()
      return titleText.includes(needle)
    })
  }, [activeEntry, epFilter, epSearch])

  const selectedOption = ID_TYPE_OPTIONS.find(o => o.value === idType) ?? ID_TYPE_OPTIONS[0]
  const currentEndpoint = `/api/mappings?${idType}=${encodeURIComponent(idValue.trim())}${jsonFormat === 'extra' ? '&extra=1' : ''}`
  const displayTitle =
    activeEntry?.titles?.en || activeEntry?.titles?.['x-jat'] || activeEntry?.titles?.ja || 'Untitled Entry'

  const posterUrl = activeEntry?.images?.find(i => i.coverType === 'Poster')?.url ?? null
  const bannerUrl = activeEntry?.images?.find(i => i.coverType === 'Banner')?.url ?? null
  const audit = activeEntry?.extra?.audit ?? null

  const idEntries: { label: string; value: string | number | null; href?: string }[] = activeEntry
    ? [
        { label: 'AniList', value: activeEntry.mappings.anilist_id, href: activeEntry.mappings.anilist_id ? `https://anilist.co/anime/${activeEntry.mappings.anilist_id}` : undefined },
        { label: 'MAL', value: activeEntry.mappings.mal_id, href: activeEntry.mappings.mal_id ? `https://myanimelist.net/anime/${activeEntry.mappings.mal_id}` : undefined },
        { label: 'AniDB', value: activeEntry.mappings.anidb_id, href: activeEntry.mappings.anidb_id ? `https://anidb.net/anime/${activeEntry.mappings.anidb_id}` : undefined },
        { label: 'TheTVDB', value: activeEntry.mappings.thetvdb_id, href: activeEntry.mappings.thetvdb_id ? `https://thetvdb.com/?tab=series&id=${activeEntry.mappings.thetvdb_id}` : undefined },
        {
          label: `TMDB${activeEntry.extra?.tmdbMediaType ? ` (${activeEntry.extra.tmdbMediaType})` : ''}`,
          value: activeEntry.mappings.themoviedb_id,
          href: activeEntry.mappings.themoviedb_id
            ? `https://www.themoviedb.org/${activeEntry.extra?.tmdbMediaType === 'movie' ? 'movie' : 'tv'}/${activeEntry.mappings.themoviedb_id}`
            : undefined
        },
        { label: 'Kitsu', value: activeEntry.mappings.kitsu_id },
        { label: 'IMDb', value: activeEntry.mappings.imdb_id, href: activeEntry.mappings.imdb_id ? `https://www.imdb.com/title/${activeEntry.mappings.imdb_id}` : undefined },
        { label: 'AniSearch', value: activeEntry.mappings.anisearch_id },
        { label: 'LiveChart', value: activeEntry.mappings.livechart_id },
        { label: 'Anime-Planet', value: activeEntry.mappings.animeplanet_id },
        { label: 'Simkl', value: activeEntry.mappings.simkl_id ?? activeEntry.extra?.simkl_id ?? null },
        { label: 'ANN', value: activeEntry.mappings.animenewsnetwork_id ?? activeEntry.extra?.animenewsnetwork_id ?? null },
        { label: 'Countdown', value: activeEntry.mappings.animecountdown_id ?? null },
        { label: 'Type', value: activeEntry.mappings.type }
      ]
    : []

  return (
    <div className="space-y-6">
      {/* Search Bar with Inline Title Search */}
      <form
        onSubmit={e => {
          e.preventDefault()
          if (looksLikeTitle && titleResults.length > 0) {
            const first = titleResults[0]
            setTitleResults([])
            onQueryChange('anilist_id', String(first.anilist_id))
            onSubmitQuery('anilist_id', String(first.anilist_id))
            return
          }
          onSubmitQuery()
        }}
        className="border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-white dark:bg-slate-900 space-y-3"
      >
        <div className="flex flex-col sm:flex-row gap-2.5">
          <select
            aria-label="ID type"
            value={idType}
            onChange={e => onQueryChange(e.target.value as IdType, idValue)}
            className="sm:w-44 h-9 px-3 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {ID_TYPE_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={idValue}
              onChange={e => onQueryChange(idType, e.target.value)}
              placeholder={idType === 'anilist_id' ? 'ID (59, 59,21) or anime title (e.g. frieren)…' : selectedOption.placeholder}
              className="w-full h-9 pl-9 pr-3 text-sm font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />

            {/* Live Title Search Dropdown */}
            {looksLikeTitle && (searchingTitle || titleResults.length > 0) && (
              <div className="absolute left-0 right-0 top-10 z-20 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 shadow-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                {searchingTitle && titleResults.length === 0 ? (
                  <div className="px-3 py-2.5 text-xs text-slate-500">Searching AniList titles…</div>
                ) : (
                  titleResults.map(item => (
                    <button
                      key={item.anilist_id}
                      type="button"
                      onClick={() => {
                        setTitleResults([])
                        onQueryChange('anilist_id', String(item.anilist_id))
                        onSubmitQuery('anilist_id', String(item.anilist_id))
                      }}
                      className="w-full text-left px-3 py-2 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {item.cover ? (
                        <img src={item.cover} alt="" className="w-7 h-10 object-cover rounded shrink-0 bg-slate-100 dark:bg-slate-800" />
                      ) : (
                        <div className="w-7 h-10 rounded shrink-0 bg-slate-100 dark:bg-slate-800" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.title}
                          {item.isAdult && <span className="ml-1.5 text-rose-600 dark:text-rose-400 font-semibold">[18+]</span>}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          AniList {item.anilist_id} · {item.format ?? '—'}{item.year ? ` · ${item.year}` : ''}{item.episodes ? ` · ${item.episodes} ep` : ''}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || !idValue.trim()}
            className="h-9 px-4 text-sm font-medium rounded bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {loading ? 'Looking up…' : 'Lookup Mapping'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-500 dark:text-slate-400 mr-1">Examples:</span>
          {PRESETS.map(p => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setTitleResults([])
                onQueryChange(p.type, p.value)
                onSubmitQuery(p.type, p.value)
              }}
              className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-400 font-mono transition-colors cursor-pointer"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs">
          <code className="text-slate-600 dark:text-slate-300 truncate max-w-full">
            GET {currentEndpoint}
          </code>
          <a
            href={currentEndpoint}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
          >
            Open raw endpoint
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </form>

      {/* Error State */}
      {error && (
        <div className="border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 rounded-md px-4 py-3 text-sm text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !rawResponse && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md p-6 bg-white dark:bg-slate-900 space-y-4 animate-pulse">
          <div className="h-6 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-12 rounded bg-slate-100 dark:bg-slate-800/70" />
            ))}
          </div>
          <div className="h-48 rounded bg-slate-100 dark:bg-slate-800/70" />
        </div>
      )}

      {/* Controls Bar */}
      {rawResponse && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden text-xs font-medium">
              <button
                type="button"
                onClick={() => setOutputMode('overview')}
                className={`px-3 py-1.5 cursor-pointer transition-colors ${
                  outputMode === 'overview'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Overview & Episodes
              </button>
              <button
                type="button"
                onClick={() => setOutputMode('json')}
                className={`px-3 py-1.5 border-l border-slate-200 dark:border-slate-700 cursor-pointer transition-colors ${
                  outputMode === 'json'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Raw JSON
              </button>
            </div>

            {outputMode === 'json' && (
              <div className="inline-flex rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setJsonFormat('exact')}
                  className={`px-3 py-1.5 cursor-pointer transition-colors ${
                    jsonFormat === 'exact'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Exact api.ani.zip
                </button>
                <button
                  type="button"
                  onClick={() => setJsonFormat('extra')}
                  className={`px-3 py-1.5 border-l border-slate-200 dark:border-slate-700 cursor-pointer transition-colors ${
                    jsonFormat === 'extra'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  With extra metadata
                </button>
              </div>
            )}

            {outputMode === 'overview' && activeEntry?.mappings?.anilist_id && (
              <button
                type="button"
                onClick={handleCheckLiveParity}
                disabled={parityLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <Scale className="w-3.5 h-3.5" />
                {parityLoading ? 'Comparing…' : 'Compare vs api.ani.zip'}
              </button>
            )}
          </div>

          {multiKeys.length > 1 && outputMode === 'overview' && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-slate-500 dark:text-slate-400">Result:</span>
              {multiKeys.map(k => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSelectedMultiKey(k)}
                  className={`px-2.5 py-1 rounded border font-mono cursor-pointer transition-colors ${
                    selectedMultiKey === k
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Raw JSON View */}
      {rawResponse && outputMode === 'json' && (
        <JsonViewer
          data={activeJsonPayload}
          title={
            jsonFormat === 'exact'
              ? 'Exact api.ani.zip-compatible JSON'
              : 'Extended JSON (?extra=1)'
          }
          maxHeight="max-h-[640px]"
        />
      )}

      {/* Overview & Episodes View */}
      {rawResponse && outputMode === 'overview' && !activeEntry && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md p-6 bg-white dark:bg-slate-900 text-sm text-slate-500">
          No entry found for <code className="font-mono">{selectedMultiKey}</code>.
        </div>
      )}

      {rawResponse && outputMode === 'overview' && activeEntry && (
        <div className="space-y-5">
          {/* Header & Metadata Card */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-white dark:bg-slate-900">
            {bannerUrl && (
              <div className="h-28 w-full overflow-hidden bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800">
                <img
                  src={bannerUrl}
                  alt={`${displayTitle} banner`}
                  className="w-full h-full object-cover opacity-90"
                  loading="lazy"
                />
              </div>
            )}
            <div className="p-5 flex flex-col md:flex-row gap-5">
              {posterUrl && (
                <img
                  src={posterUrl}
                  alt={displayTitle}
                  className="w-24 h-36 object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800"
                  loading="lazy"
                />
              )}
              <div className="flex-1 min-w-0 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {displayTitle}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 space-x-2">
                      {activeEntry.titles?.['x-jat'] && activeEntry.titles['x-jat'] !== displayTitle && (
                        <span>{activeEntry.titles['x-jat']}</span>
                      )}
                      {activeEntry.titles?.ja && <span>{activeEntry.titles.ja}</span>}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-medium tabular-nums">
                    <span className="text-slate-600 dark:text-slate-300">
                      {activeEntry.episodeCount} episodes
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">|</span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {activeEntry.specialCount} specials
                    </span>
                    {activeEntry.extra?.isAdult && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700">|</span>
                        <span className="text-rose-600 dark:text-rose-400 font-semibold">Adult (18+)</span>
                      </>
                    )}
                    {activeEntry.extra?.tvdbEnriched && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700">|</span>
                        <span className="text-emerald-600 dark:text-emerald-400">TVDB v4 Enriched</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Cross-platform ID Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {idEntries.map(item => (
                    <div key={item.label} className="min-w-0">
                      <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {item.label}
                      </div>
                      {item.value !== null && item.value !== undefined && item.href ? (
                        <a
                          href={item.href}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sm font-mono tabular-nums text-indigo-600 dark:text-indigo-400 hover:underline truncate block"
                        >
                          {item.value}
                        </a>
                      ) : (
                        <div className="text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
                          {item.value ?? '—'}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {activeEntry.extra?.sourcesUsed && activeEntry.extra.sourcesUsed.length > 0 && (
                  <div className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                    Sources used:{' '}
                    <span className="text-slate-700 dark:text-slate-300 font-medium">
                      {activeEntry.extra.sourcesUsed.join(' · ')}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Conflict & Consensus Audit Strip */}
          {audit && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-slate-900 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAuditVotes(v => !v)}
                className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  {audit.unresolvedConflicts > 0 ? (
                    <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  )}
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Conflict Audit:{' '}
                    <span
                      className={
                        audit.confidence === 'high'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : audit.confidence === 'low'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }
                    >
                      {audit.confidence.toUpperCase()} confidence
                    </span>
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    ({audit.unresolvedConflicts} unresolved conflict{audit.unresolvedConflicts === 1 ? '' : 's'}, {audit.warnings.length} warning{audit.warnings.length === 1 ? '' : 's'})
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                  {showAuditVotes ? 'Hide votes' : 'View source consensus'}
                  {showAuditVotes ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </span>
              </button>

              {(showAuditVotes || audit.unresolvedConflicts > 0) && (
                <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
                  {audit.conflicts.length > 0 && (
                    <div className="space-y-1.5">
                      {audit.conflicts.map((c, idx) => (
                        <div
                          key={`${c.field}-${idx}`}
                          className={`px-3 py-2 rounded border ${
                            c.severity === 'resolved'
                              ? 'border-indigo-200 dark:border-indigo-900 bg-indigo-50/50 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-200'
                              : 'border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                          }`}
                        >
                          <div className="font-medium">{c.note}</div>
                          {c.alternatives.length > 0 && (
                            <div className="font-mono text-[11px] mt-1">
                              {c.alternatives.map(a => `${a.value} (${a.sources.join(', ')})`).join('   vs   ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {showAuditVotes && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {Object.values(audit.consensus).map(v => (
                        <div key={v.field} className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{v.field}</div>
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                            {v.winner ?? '—'}{' '}
                            <span className="font-normal text-[11px] text-slate-500">
                              ({v.agreeCount}/{v.totalVotes} agree)
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {showAuditVotes && audit.warnings.length > 0 && (
                    <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 space-y-0.5">
                      {audit.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  )}

                  {audit.relatedByTvdb.length > 0 && showAuditVotes && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-500 dark:text-slate-400">Same TVDB show:</span>
                      {audit.relatedByTvdb.map(rel => (
                        <button
                          key={rel.anilist_id}
                          type="button"
                          onClick={() => {
                            onQueryChange('anilist_id', String(rel.anilist_id))
                            onSubmitQuery('anilist_id', String(rel.anilist_id))
                          }}
                          className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                        >
                          {rel.anilist_id} ({rel.type})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Inline Live api.ani.zip Parity Report */}
          {parityReport && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-white dark:bg-slate-900 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Live api.ani.zip Comparison:{' '}
                  <span
                    className={
                      parityReport.verdict === 'exact'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : parityReport.verdict === 'enhanced'
                          ? 'text-indigo-700 dark:text-indigo-400'
                          : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {parityReport.verdict.toUpperCase()}
                  </span>
                </span>
                {parityReport.episodeStats && (
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {parityReport.episodeStats.exactMatch} exact · {parityReport.episodeStats.oursResolvedGap} gaps filled · {parityReport.episodeStats.coordinateDiff} diffs
                  </span>
                )}
              </div>
              {parityReport.note && (
                <div className="text-indigo-700 dark:text-indigo-300">{parityReport.note}</div>
              )}
              {(parityReport.diffSamples?.length ?? 0) > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 font-mono text-[11px] pt-1">
                  {parityReport.diffSamples!.slice(0, 6).map((d, i) => (
                    <div key={i} className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex justify-between gap-2">
                      <span className="truncate">
                        Ep {d.episode}: ours {d.ours ?? 'null'} vs ani.zip {d.anizip ?? 'null'}
                      </span>
                      <span className="text-slate-400 shrink-0">{d.category.replace(/_/g, ' ')}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TVDB Key Hint */}
          {!tvdbConfigured && (
            <div className="border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/30 rounded-md px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200">
              TVDB v4 enrichment is currently inactive because <code className="font-mono">TVDB_API_KEY</code> is not set in the server environment. Core IDs and episode coordinate mappings are active; set <code className="font-mono">TVDB_API_KEY</code> on the server to populate TVDB episode titles, air dates, overviews, and artwork.
            </div>
          )}

          {/* Override or Mid-season Special Placement Notice */}
          {activeEntry.extra?.overrideReason && (
            <div className="border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/70 dark:bg-indigo-950/30 rounded-md px-4 py-3 text-xs text-indigo-800 dark:text-indigo-200">
              <strong className="font-semibold">Curated override active:</strong> {activeEntry.extra.overrideReason}
            </div>
          )}

          {activeEntry.extra?.specialPlacements && activeEntry.extra.specialPlacements.length > 0 && (
            <div className="border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 rounded-md px-4 py-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-semibold">
                Mid-season special placements detected ({activeEntry.extra.specialPlacements.length})
              </div>
              <div className="font-mono tabular-nums">
                {activeEntry.extra.specialPlacements
                  .slice(0, 8)
                  .map(sp => `Ep ${sp.episode} → ${formatCoord(sp.tvdbSeason, sp.tvdbEpisode)}`)
                  .join('   |   ')}
                {activeEntry.extra.specialPlacements.length > 8 &&
                  `   (+${activeEntry.extra.specialPlacements.length - 8} more)`}
              </div>
            </div>
          )}

          {/* Episode Mapping Table */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-white dark:bg-slate-900">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
                {(
                  [
                    ['all', `All (${Object.keys(activeEntry.episodes).length})`],
                    ['regular', `Regular (${activeEntry.episodeCount})`],
                    ['special', `Specials (${activeEntry.specialCount})`],
                    ['placed_s0', `Regular → S00 (${activeEntry.extra?.specialPlacements?.length ?? 0})`]
                  ] as [EpisodeFilter, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setEpFilter(key)}
                    className={`px-2.5 py-1 rounded border cursor-pointer transition-colors ${
                      epFilter === key
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={epSearch}
                onChange={e => setEpSearch(e.target.value)}
                placeholder="Filter by ep #, S00E01, or title…"
                className="sm:w-64 h-8 px-2.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Ep</th>
                    <th className="py-2.5 px-3 font-medium">TVDB</th>
                    <th className="py-2.5 px-3 font-medium">TMDB</th>
                    <th className="py-2.5 px-3 font-medium">Title</th>
                    <th className="py-2.5 px-3 font-medium">Air Date</th>
                    <th className="py-2.5 px-3 font-medium text-right">TVDB Ep ID</th>
                    <th className="py-2.5 px-3 font-medium text-right">AniDB EID</th>
                    <th className="py-2.5 px-3 font-medium">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {episodeRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        No episodes match this filter.
                      </td>
                    </tr>
                  ) : (
                    episodeRows.map(ep => {
                      const highlight = ep.isSpecialPlacement && !ep.episode.startsWith('S')
                      return (
                        <tr
                          key={ep.episode}
                          className={
                            highlight
                              ? 'bg-amber-50/70 dark:bg-amber-950/25 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }
                        >
                          <td className="py-2 px-3 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {ep.episode}
                          </td>
                          <td
                            className={`py-2 px-3 font-mono tabular-nums whitespace-nowrap ${
                              highlight
                                ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {formatCoord(ep.seasonNumber, ep.episodeNumber)}
                            {ep.absoluteEpisodeNumber ? (
                              <span className="text-slate-400 dark:text-slate-500 ml-1">
                                (#{ep.absoluteEpisodeNumber})
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {formatCoord(ep.tmdbSeasonNumber, ep.tmdbEpisodeNumber)}
                          </td>
                          <td className="py-2 px-3 text-slate-800 dark:text-slate-200 max-w-xs truncate">
                            {ep.title?.en || ep.title?.ja || '—'}
                            {ep.airedBeforeSeasonNumber !== undefined && ep.airedBeforeSeasonNumber !== null && (
                              <span className="ml-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                                (before {formatCoord(ep.airedBeforeSeasonNumber, ep.airedBeforeEpisodeNumber)})
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {ep.airDate ?? '—'}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {ep.tvdbId ?? '—'}
                          </td>
                          <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {ep.anidbEid ?? '—'}
                          </td>
                          <td className="py-2 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {ep.mappedBy ?? '—'}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
