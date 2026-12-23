import { useState } from 'react'
import { ChevronDown, ChevronRight, Play } from 'lucide-react'
import type { ParityBenchmarkResponse, ParityReport } from '../types'

interface ParityViewProps {
  data: ParityBenchmarkResponse | null
  loading: boolean
  error: string | null
  onRunParity: () => void
  onInspectId: (anilistId: number) => void
}

function verdictMeta(verdict: ParityReport['verdict']): { label: string; className: string } {
  switch (verdict) {
    case 'exact':
      return { label: 'EXACT', className: 'text-emerald-700 dark:text-emerald-400 font-semibold' }
    case 'enhanced':
      return { label: 'GAP FIXED', className: 'text-indigo-700 dark:text-indigo-400 font-semibold' }
    case 'diff':
      return { label: 'DIFF', className: 'text-amber-700 dark:text-amber-400 font-semibold' }
    default:
      return { label: 'N/A', className: 'text-slate-500 dark:text-slate-400 font-semibold' }
  }
}

export function ParityView({ data, loading, error, onRunParity, onInspectId }: ParityViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'exact' | 'enhanced' | 'diff'>('all')

  const rows = (data?.results ?? []).filter(r => filter === 'all' || r.verdict === filter)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Live api.ani.zip Parity Benchmark
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Compares 24 iconic and tricky anime side-by-side against <code className="font-mono">https://api.ani.zip/mappings</code> in real time.
          </p>
        </div>

        <button
          type="button"
          onClick={onRunParity}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-medium rounded bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="w-4 h-4" />
          {loading ? 'Comparing Live…' : 'Run Parity Check'}
        </button>
      </div>

      {error && (
        <div className="border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 rounded-md px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {!data && !loading && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md p-10 text-center bg-white dark:bg-slate-900 space-y-3">
          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No live parity report yet
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
            Click <strong>Run Parity Check</strong> to compare IDs, episode counts, and every episode coordinate against live <code className="font-mono">api.ani.zip</code> — clearly separating exact matches, gaps we fixed, and real coordinate diffs.
          </p>
          <button
            type="button"
            onClick={onRunParity}
            className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-medium rounded bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
          >
            <Play className="w-4 h-4" />
            Compare 24 Benchmark Anime
          </button>
        </div>
      )}

      {loading && !data && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-md p-6 bg-white dark:bg-slate-900 space-y-4 animate-pulse">
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-14 rounded bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
          <div className="h-64 rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      )}

      {data && (
        <>
          {/* Summary Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 border border-slate-200 dark:border-slate-800 rounded-md divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
            <div className="p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Exact Shows</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                {data.summary.exact}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Gaps Fixed</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-indigo-700 dark:text-indigo-400 mt-1">
                {data.summary.enhanced}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Coord Diffs</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                {data.summary.diff}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Exact Episodes</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                {data.summary.totalExactEpisodes.toLocaleString()}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Ep Gaps Filled</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-indigo-700 dark:text-indigo-400 mt-1">
                {data.summary.totalGapsFilled.toLocaleString()}
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">Elapsed</div>
              <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                {data.summary.elapsedMs} ms
              </div>
            </div>
          </div>

          {/* Results Table */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-white dark:bg-slate-900">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-1.5 text-xs font-medium">
              {(
                [
                  ['all', `All (${data.summary.total})`],
                  ['exact', `Exact (${data.summary.exact})`],
                  ['enhanced', `Gap Fixed (${data.summary.enhanced})`],
                  ['diff', `Diff (${data.summary.diff})`]
                ] as const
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

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3 font-medium w-8"></th>
                    <th className="py-2.5 px-3 font-medium">Verdict</th>
                    <th className="py-2.5 px-3 font-medium">AniList</th>
                    <th className="py-2.5 px-3 font-medium">Title</th>
                    <th className="py-2.5 px-3 font-medium text-right">Exact Eps</th>
                    <th className="py-2.5 px-3 font-medium text-right">Gaps Filled</th>
                    <th className="py-2.5 px-3 font-medium text-right">Coord Diff</th>
                    <th className="py-2.5 px-3 font-medium text-right">Count (Ours / ani.zip)</th>
                    <th className="py-2.5 px-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {rows.map(r => {
                    const vm = verdictMeta(r.verdict)
                    const isOpen = expandedId === r.id
                    const hasDetails = Boolean((r.diffSamples?.length ?? 0) > 0 || (r.idComparisons?.some(c => c.status !== 'match')) || r.note)
                    return (
                      <FragmentRow
                        key={r.id}
                        row={r}
                        vm={vm}
                        isOpen={isOpen}
                        hasDetails={hasDetails}
                        onToggle={() => setExpandedId(isOpen ? null : r.id)}
                        onInspect={() => {
                          if (r.anilist_id) onInspectId(r.anilist_id)
                        }}
                      />
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function FragmentRow({
  row,
  vm,
  isOpen,
  hasDetails,
  onToggle,
  onInspect
}: {
  row: ParityReport
  vm: { label: string; className: string }
  isOpen: boolean
  hasDetails: boolean
  onToggle: () => void
  onInspect: () => void
}) {
  return (
    <>
      <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <td className="py-2 px-3">
          {hasDetails && (
            <button
              type="button"
              onClick={onToggle}
              aria-label="Toggle parity details"
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          )}
        </td>
        <td className="py-2 px-3 whitespace-nowrap">
          <span className={vm.className}>{vm.label}</span>
        </td>
        <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
          {row.anilist_id ?? row.id}
        </td>
        <td className="py-2 px-3 text-slate-900 dark:text-slate-100 max-w-xs truncate">
          {row.title}
        </td>
        <td className="py-2 px-3 font-mono tabular-nums text-right text-emerald-700 dark:text-emerald-400">
          {row.episodeStats?.exactMatch ?? 0}
        </td>
        <td className="py-2 px-3 font-mono tabular-nums text-right text-indigo-700 dark:text-indigo-400">
          {row.episodeStats?.oursResolvedGap || '—'}
        </td>
        <td className="py-2 px-3 font-mono tabular-nums text-right text-amber-700 dark:text-amber-400">
          {row.episodeStats?.coordinateDiff || '—'}
        </td>
        <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
          {row.episodeCount?.ours ?? 0} / {row.episodeCount?.anizip ?? '—'}
        </td>
        <td className="py-2 px-3 text-right whitespace-nowrap">
          <button
            type="button"
            onClick={onInspect}
            className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            Inspect
          </button>
        </td>
      </tr>
      {isOpen && hasDetails && (
        <tr className="bg-slate-50/70 dark:bg-slate-900/60">
          <td colSpan={9} className="px-6 py-3 space-y-2.5 text-xs">
            {row.note && (
              <div className="text-indigo-700 dark:text-indigo-300">{row.note}</div>
            )}
            {row.idComparisons?.some(c => c.status !== 'match') && (
              <div className="space-y-1">
                <div className="font-semibold text-slate-700 dark:text-slate-200">ID Differences:</div>
                <div className="flex flex-wrap gap-3 font-mono">
                  {row.idComparisons
                    .filter(c => c.status !== 'match')
                    .map(c => (
                      <span key={c.field} className="text-slate-700 dark:text-slate-300">
                        {c.field}: <strong className="text-indigo-600 dark:text-indigo-400">{c.ours ?? 'null'}</strong> vs {c.anizip ?? 'null'}
                      </span>
                    ))}
                </div>
              </div>
            )}
            {(row.diffSamples?.length ?? 0) > 0 && (
              <div className="space-y-1">
                <div className="font-semibold text-slate-700 dark:text-slate-200">Sample Episode Differences:</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 font-mono text-[11px]">
                  {row.diffSamples!.map((d, i) => (
                    <div
                      key={`${d.episode}-${i}`}
                      className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex items-center justify-between gap-2"
                    >
                      <span className="truncate">
                        <strong>Ep {d.episode}</strong>: ours {d.ours ?? 'null'} vs ani.zip {d.anizip ?? 'null'}
                      </span>
                      <span
                        className={
                          d.category === 'ours_resolved_gap'
                            ? 'text-indigo-600 dark:text-indigo-400 shrink-0'
                            : d.category === 'coordinate_diff'
                              ? 'text-amber-600 dark:text-amber-400 shrink-0'
                              : 'text-slate-400 shrink-0'
                        }
                      >
                        {d.category.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  )
}
