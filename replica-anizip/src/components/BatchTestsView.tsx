import { useMemo, useState } from 'react'
import { Play } from 'lucide-react'
import type { BatchTestResponse, VerifyResponse } from '../types'

interface BatchTestsViewProps {
  batchData: BatchTestResponse | null
  verifyData: VerifyResponse | null
  running: boolean
  error: string | null
  limit: number
  onLimitChange: (limit: number) => void
  onRunAllTests: () => void
  onInspectId: (anilistId: number) => void
}

type ResultFilter = 'all' | 'core' | 'failed' | 'conflicts' | 'low_conf' | 's0_placed' | 'adult'

export function BatchTestsView({
  batchData,
  verifyData,
  running,
  error,
  limit,
  onLimitChange,
  onRunAllTests,
  onInspectId
}: BatchTestsViewProps) {
  const [filter, setFilter] = useState<ResultFilter>('all')
  const [search, setSearch] = useState('')

  const filteredRows = useMemo(() => {
    const rows = batchData?.results ?? []
    const needle = search.trim().toLowerCase()
    return rows.filter(r => {
      if (filter === 'core' && !r.isCoreCheck) return false
      if (filter === 'failed' && r.passed) return false
      if (filter === 'conflicts' && (r.conflictCount ?? 0) === 0 && !r.blockedFallback) return false
      if (filter === 'low_conf' && r.confidence !== 'low') return false
      if (filter === 's0_placed' && r.specialPlacementsCount === 0) return false
      if (filter === 'adult' && !r.isAdult) return false
      if (!needle) return true
      return `${r.anilist_id} ${r.title} ${r.type} ${r.mal_id ?? ''} ${r.anidb_id ?? ''}`
        .toLowerCase()
        .includes(needle)
    })
  }, [batchData, filter, search])

  return (
    <div className="space-y-6">
      {/* Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Parallel Batch Test Suite
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Runs core edge-case assertions and 100+ sampled anime IDs simultaneously in memory.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Test batch size"
            value={limit}
            onChange={e => onLimitChange(Number(e.target.value))}
            disabled={running}
            className="h-9 px-2.5 text-sm font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          >
            <option value={100}>100 IDs</option>
            <option value={200}>200 IDs</option>
            <option value={300}>300 IDs</option>
            <option value={500}>500 IDs</option>
          </select>
          <button
            type="button"
            onClick={onRunAllTests}
            disabled={running}
            className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-medium rounded bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Play className="w-4 h-4" />
            {running ? 'Running All Tests…' : 'Run All Tests'}
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 rounded-md px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Empty State */}
      {!batchData && !verifyData && !running && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md p-10 text-center bg-white dark:bg-slate-900 space-y-3">
          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No batch test results yet
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Click <strong>Run All Tests</strong> to execute the 10 strict edge-case checks (Chobits, One Piece 542/590, Overflow, AoT Final Season Special 2, Air, K-ON!, Super Milk-Chan, Fate UBW, Mushoku Tensei S2, stars*collection!) alongside {limit} sampled IDs in parallel.
          </p>
          <button
            type="button"
            onClick={onRunAllTests}
            className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-medium rounded bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
          >
            <Play className="w-4 h-4" />
            Run {limit} Parallel Tests
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {running && !batchData && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md p-6 bg-white dark:bg-slate-900 space-y-4 animate-pulse">
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-14 rounded bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
          <div className="h-64 rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      )}

      {/* Summary Stats */}
      {batchData && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border border-slate-200 dark:border-slate-800 rounded-md divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
          <div className="p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Passed</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
              {batchData.summary.passed}/{batchData.summary.total}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Core Cases</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {verifyData ? `${verifyData.passedCount}/${verifyData.totalChecks}` : `${batchData.summary.corePassed}/${batchData.summary.coreTotal}`}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">TVDB Mapped</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {batchData.summary.withTvdb}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">TMDB Mapped</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {batchData.summary.withTmdb}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">High Conf</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
              {batchData.summary.highConfidence ?? '—'}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Conflicts</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
              {batchData.summary.conflictsDetected ?? 0}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Elapsed</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {batchData.summary.elapsedMs} ms
            </div>
          </div>
        </div>
      )}

      {/* Core 10 Verification Table */}
      {verifyData && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-white dark:bg-slate-900">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Core Edge-Case Verification ({verifyData.passedCount}/{verifyData.totalChecks})
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {verifyData.elapsedMs} ms
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-3 font-medium">AniList</th>
                  <th className="py-2 px-3 font-medium">Test Case</th>
                  <th className="py-2 px-3 font-medium text-right">AniDB</th>
                  <th className="py-2 px-3 font-medium text-right">TVDB</th>
                  <th className="py-2 px-3 font-medium text-right">TMDB</th>
                  <th className="py-2 px-3 font-medium text-right">Eps</th>
                  <th className="py-2 px-3 font-medium">Primary Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {verifyData.checks.map(c => (
                  <tr
                    key={c.anilist_id}
                    onClick={() => onInspectId(c.anilist_id)}
                    className="hover:bg-indigo-50/50 dark:hover:bg-slate-800/50 cursor-pointer"
                  >
                    <td className="py-2 px-3 font-semibold whitespace-nowrap">
                      <span className={c.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                        {c.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                      {c.anilist_id}
                    </td>
                    <td className="py-2 px-3 text-slate-800 dark:text-slate-200">
                      {c.label}
                      {c.isAdult && <span className="ml-2 text-rose-600 dark:text-rose-400 font-semibold">[18+]</span>}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300">
                      {c.anidb_id ?? '—'}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300">
                      {c.tvdb_id ?? '—'}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300">
                      {c.tmdb_id ?? '—'}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300">
                      {c.episodeCount}
                    </td>
                    <td className="py-2 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {c.primaryEpisodeSource ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Full Batch Results Table */}
      {batchData && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-white dark:bg-slate-900">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium">
              {(
                [
                  ['all', `All (${batchData.results.length})`],
                  ['core', `Core (${batchData.summary.coreTotal})`],
                  ['conflicts', `Conflicts (${batchData.summary.conflictsDetected ?? 0})`],
                  ['low_conf', `Low Conf (${batchData.summary.lowConfidence ?? 0})`],
                  ['failed', `Failed (${batchData.summary.failed})`],
                  ['s0_placed', `S00 Placed (${batchData.summary.withSpecialPlacements})`],
                  ['adult', `Adult (${batchData.summary.adultDetected})`]
                ] as [ResultFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-2.5 py-1 rounded border cursor-pointer transition-colors ${
                    filter === key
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
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search title, AniList, MAL, AniDB…"
              className="sm:w-64 h-8 px-2.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-3 font-medium">AniList</th>
                  <th className="py-2 px-3 font-medium">Title</th>
                  <th className="py-2 px-3 font-medium">Type</th>
                  <th className="py-2 px-3 font-medium">Conf</th>
                  <th className="py-2 px-3 font-medium text-right">MAL</th>
                  <th className="py-2 px-3 font-medium text-right">AniDB</th>
                  <th className="py-2 px-3 font-medium text-right">TVDB</th>
                  <th className="py-2 px-3 font-medium text-right">TMDB</th>
                  <th className="py-2 px-3 font-medium text-right">Eps</th>
                  <th className="py-2 px-3 font-medium text-right">S00</th>
                  <th className="py-2 px-3 font-medium">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-8 text-center text-slate-500 dark:text-slate-400">
                      No test rows match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map(r => (
                    <tr
                      key={r.anilist_id}
                      onClick={() => onInspectId(r.anilist_id)}
                      className="hover:bg-indigo-50/50 dark:hover:bg-slate-800/50 cursor-pointer"
                    >
                      <td className="py-2 px-3 font-semibold whitespace-nowrap">
                        <span className={r.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                          {r.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                        {r.anilist_id}
                      </td>
                      <td className="py-2 px-3 text-slate-900 dark:text-slate-100 max-w-xs truncate">
                        {r.title}
                        {r.isAdult && <span className="ml-1.5 text-rose-600 dark:text-rose-400 font-semibold">[18+]</span>}
                        {(r.conflictCount ?? 0) > 0 && (
                          <span className="ml-1.5 text-amber-700 dark:text-amber-400 font-mono text-[11px]">
                            [{r.conflictCount} conflict]
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {r.type}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] uppercase whitespace-nowrap">
                        <span
                          className={
                            r.confidence === 'high'
                              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                              : r.confidence === 'low'
                                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          {r.confidence ?? '—'}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300">
                        {r.mal_id ?? '—'}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300">
                        {r.anidb_id ?? '—'}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300">
                        {r.thetvdb_id ?? '—'}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300">
                        {r.themoviedb_id ?? '—'}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300">
                        {r.episodeCount}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-right text-amber-700 dark:text-amber-400">
                        {r.specialPlacementsCount > 0 ? r.specialPlacementsCount : '—'}
                      </td>
                      <td className="py-2 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {r.primaryEpisodeSource}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
            Click any row to open its full mapping and episode table in the Explorer.
          </div>
        </div>
      )}
    </div>
  )
}
