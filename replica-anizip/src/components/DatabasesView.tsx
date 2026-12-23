import { ExternalLink, RefreshCw } from 'lucide-react'
import type { SourcesResponse } from '../types'

interface DatabasesViewProps {
  data: SourcesResponse | null
  loading: boolean
  error: string | null
  onRefresh: () => void
}

function formatStatusLabel(status: string): { label: string; className: string } {
  switch (status) {
    case 'ok':
      return { label: 'Active', className: 'text-emerald-700 dark:text-emerald-400 font-semibold' }
    case 'not_configured':
      return { label: 'Key Not Set', className: 'text-amber-700 dark:text-amber-400 font-semibold' }
    case 'configured':
      return { label: 'Ready', className: 'text-indigo-700 dark:text-indigo-400 font-semibold' }
    default:
      return { label: 'Error', className: 'text-rose-700 dark:text-rose-400 font-semibold' }
  }
}

export function DatabasesView({ data, loading, error, onRefresh }: DatabasesViewProps) {
  const okCount = data?.sources.filter(s => s.status === 'ok').length ?? 0
  const totalCount = data?.sources.length ?? 0

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Integrated Mapping Databases
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Priority-ordered sources loaded purely in memory with zero disk writes.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 text-sm font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Recheck Health
        </button>
      </div>

      {error && (
        <div className="border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 rounded-md px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Summary Metrics Strip */}
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-md divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Active Sources</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {okCount}/{totalCount}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">animap Entries</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {Number(data.meta.animapEntries ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Anime-Lists XML</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {Number(data.meta.animeListsEntries ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Initial Load Time</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {data.loadTimeMs.toLocaleString()} ms
            </div>
          </div>
        </div>
      )}

      {/* Sources Table */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-white dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3 font-medium">Priority</th>
                <th className="py-2.5 px-3 font-medium">Database</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-3 font-medium text-right">Entries</th>
                <th className="py-2.5 px-3 font-medium text-right">Load Time</th>
                <th className="py-2.5 px-3 font-medium">Role in Resolution Pipeline</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {loading && !data ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={6} className="py-4 px-3">
                      <div className="h-4 rounded bg-slate-100 dark:bg-slate-800" />
                    </td>
                  </tr>
                ))
              ) : (
                data?.sources.map(src => {
                  const statusInfo = formatStatusLabel(src.status)
                  const isExternal = src.url.startsWith('http')
                  return (
                    <tr key={src.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        #{src.priority}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          {src.name}
                          {isExternal && (
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                              aria-label={`Open ${src.name}`}
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        {src.generatedAt && (
                          <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 mt-0.5">
                            Updated {src.generatedAt.slice(0, 10)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={statusInfo.className}>{statusInfo.label}</span>
                        {src.httpStatus && (
                          <span className="ml-1.5 font-mono text-slate-400">{src.httpStatus}</span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {src.entries !== null ? src.entries.toLocaleString() : 'Live'}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {src.loadTimeMs !== null ? `${src.loadTimeMs} ms` : '—'}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300 min-w-[260px]">
                        <div>{src.role}</div>
                        {src.error && (
                          <div className="text-amber-700 dark:text-amber-400 mt-1">{src.error}</div>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Priority Pipeline Note */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
        <div className="font-semibold text-slate-900 dark:text-slate-100">
          Conflict Prevention Policy
        </div>
        <p>
          AniBridge is kept strictly at priority #7 (fallback only) so known bugs like One Piece episode 542 mapped to S00E39, Air S00E01 movie mixup, or K-ON! S00E18 movie mixup never override verified entries from <code className="font-mono">cplieger/animap</code> or <code className="font-mono">Anime-Lists/anime-lists</code>.
        </p>
      </div>
    </div>
  )
}
