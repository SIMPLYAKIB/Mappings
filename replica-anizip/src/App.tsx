import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Database, FlaskConical, Moon, Scale, Search, Sun } from 'lucide-react'
import type {
  BatchTestResponse,
  IdType,
  MappingEntry,
  ParityBenchmarkResponse,
  SourcesResponse,
  VerifyResponse
} from './types'
import { ExplorerView } from './components/ExplorerView'
import { DatabasesView } from './components/DatabasesView'
import { BatchTestsView } from './components/BatchTestsView'
import { ParityView } from './components/ParityView'
import { DocsView } from './components/DocsView'

type TabKey = 'explorer' | 'databases' | 'tests' | 'parity' | 'docs'

const NAV_ITEMS: { key: TabKey; label: string; icon: typeof Search }[] = [
  { key: 'explorer', label: 'Explorer', icon: Search },
  { key: 'databases', label: 'Databases', icon: Database },
  { key: 'tests', label: 'Batch Tests', icon: FlaskConical },
  { key: 'parity', label: 'Parity Check', icon: Scale },
  { key: 'docs', label: 'API Docs', icon: BookOpen }
]

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('explorer')
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('replica-anizip-theme') === 'dark'
    } catch {
      return false
    }
  })

  // Explorer state
  const [idType, setIdType] = useState<IdType>('anilist_id')
  const [idValue, setIdValue] = useState<string>('59')
  const [lookupLoading, setLookupLoading] = useState(false)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [extraData, setExtraData] = useState<MappingEntry | Record<string, MappingEntry | null> | null>(null)
  const [exactData, setExactData] = useState<MappingEntry | Record<string, MappingEntry | null> | null>(null)
  const [isMulti, setIsMulti] = useState(false)

  // Sources health state
  const [sourcesData, setSourcesData] = useState<SourcesResponse | null>(null)
  const [sourcesLoading, setSourcesLoading] = useState(false)
  const [sourcesError, setSourcesError] = useState<string | null>(null)

  // Batch tests state
  const [batchLimit, setBatchLimit] = useState(200)
  const [batchData, setBatchData] = useState<BatchTestResponse | null>(null)
  const [verifyData, setVerifyData] = useState<VerifyResponse | null>(null)
  const [testsRunning, setTestsRunning] = useState(false)
  const [testsError, setTestsError] = useState<string | null>(null)

  // Live parity benchmark state
  const [parityData, setParityData] = useState<ParityBenchmarkResponse | null>(null)
  const [parityLoading, setParityLoading] = useState(false)
  const [parityError, setParityError] = useState<string | null>(null)

  useEffect(() => {
    const root = document.documentElement
    if (darkMode) root.classList.add('dark')
    else root.classList.remove('dark')
    try {
      localStorage.setItem('replica-anizip-theme', darkMode ? 'dark' : 'light')
    } catch {
      // Ignore storage errors
    }
  }, [darkMode])

  const loadSources = useCallback(async () => {
    setSourcesLoading(true)
    setSourcesError(null)
    try {
      const res = await fetch('/api/sources')
      const json = await res.json()
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)
      setSourcesData(json)
    } catch (err) {
      setSourcesError(err instanceof Error ? err.message : 'Failed to load database health')
    } finally {
      setSourcesLoading(false)
    }
  }, [])

  const runLookup = useCallback(
    async (overrideType?: IdType, overrideValue?: string) => {
      const t = overrideType ?? idType
      const v = (overrideValue ?? idValue).trim()
      if (!v) return

      setLookupLoading(true)
      setLookupError(null)
      setIsMulti(v.includes(','))

      try {
        const [extraRes, exactRes] = await Promise.all([
          fetch(`/api/mappings?${t}=${encodeURIComponent(v)}&extra=1`),
          fetch(`/api/mappings?${t}=${encodeURIComponent(v)}`)
        ])
        const extraJson = await extraRes.json()
        if (!extraRes.ok) {
          throw new Error(extraJson?.error || `No mapping found (HTTP ${extraRes.status})`)
        }
        const exactJson = exactRes.ok ? await exactRes.json() : null
        setExtraData(extraJson)
        setExactData(exactJson)
      } catch (err) {
        setLookupError(err instanceof Error ? err.message : 'Lookup failed')
        setExtraData(null)
        setExactData(null)
      } finally {
        setLookupLoading(false)
      }
    },
    [idType, idValue]
  )

  const runAllTests = useCallback(async () => {
    setTestsRunning(true)
    setTestsError(null)
    try {
      const [verifyRes, batchRes] = await Promise.all([
        fetch('/api/verify'),
        fetch(`/api/tests/batch?limit=${batchLimit}`)
      ])
      const [verifyJson, batchJson] = await Promise.all([verifyRes.json(), batchRes.json()])
      if (!verifyRes.ok) throw new Error(verifyJson?.error || `Verify failed (HTTP ${verifyRes.status})`)
      if (!batchRes.ok) throw new Error(batchJson?.error || `Batch test failed (HTTP ${batchRes.status})`)
      setVerifyData(verifyJson)
      setBatchData(batchJson)
    } catch (err) {
      setTestsError(err instanceof Error ? err.message : 'Failed to run batch tests')
    } finally {
      setTestsRunning(false)
    }
  }, [batchLimit])

  const runParity = useCallback(async () => {
    setParityLoading(true)
    setParityError(null)
    try {
      const res = await fetch('/api/parity/batch')
      const json = await res.json()
      if (!res.ok) throw new Error(json?.error || `Parity benchmark failed (HTTP ${res.status})`)
      setParityData(json)
    } catch (err) {
      setParityError(err instanceof Error ? err.message : 'Failed to run parity benchmark')
    } finally {
      setParityLoading(false)
    }
  }, [])

  useEffect(() => {
    loadSources()
    runLookup('anilist_id', '59')
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handleInspectId = (anilistId: number) => {
    setIdType('anilist_id')
    setIdValue(String(anilistId))
    setActiveTab('explorer')
    runLookup('anilist_id', String(anilistId))
  }

  const activeNav = NAV_ITEMS.find(n => n.key === activeTab) ?? NAV_ITEMS[0]
  const tvdbConfigured = Boolean(sourcesData?.tvdbConfigured)

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col w-60 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-14 px-5 flex items-center border-b border-slate-200 dark:border-slate-800">
          <div className="font-semibold tracking-tight text-sm text-slate-900 dark:text-slate-100">
            replica-anizip
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map(item => {
            const Icon = item.icon
            const active = activeTab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-indigo-50 text-indigo-700 font-medium dark:bg-indigo-950/60 dark:text-indigo-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            )
          })}
        </nav>
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
          <div className="font-mono text-[11px]">/api/mappings</div>
          <div>
            TVDB v4:{' '}
            <span className={tvdbConfigured ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-amber-600 dark:text-amber-400 font-medium'}>
              {tvdbConfigured ? 'Configured' : 'Key not set'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-sm">
            <span className="font-semibold md:hidden text-slate-900 dark:text-slate-100">replica-anizip</span>
            <span className="text-slate-300 dark:text-slate-700 md:hidden">/</span>
            <span className="text-slate-500 dark:text-slate-400 hidden md:inline">replica-anizip</span>
            <span className="text-slate-300 dark:text-slate-700 hidden md:inline">/</span>
            <h1 className="font-medium text-slate-900 dark:text-slate-100 truncate">
              {activeNav.label}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('tests')
                runAllTests()
              }}
              className="hidden sm:inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              Run Batch Tests
            </button>
            <button
              type="button"
              onClick={() => setDarkMode(d => !d)}
              aria-label="Toggle color theme"
              className="h-8 w-8 inline-flex items-center justify-center rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Mobile Tab Strip */}
        <div className="flex md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          {NAV_ITEMS.map(item => {
            const Icon = item.icon
            const active = activeTab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 cursor-pointer ${
                  active
                    ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            )
          })}
        </div>

        {/* Content Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {activeTab === 'explorer' && (
            <ExplorerView
              idType={idType}
              idValue={idValue}
              onQueryChange={(t, v) => {
                setIdType(t)
                setIdValue(v)
              }}
              onSubmitQuery={runLookup}
              loading={lookupLoading}
              error={lookupError}
              rawResponse={extraData}
              exactResponse={exactData}
              isMulti={isMulti}
              tvdbConfigured={tvdbConfigured}
            />
          )}

          {activeTab === 'databases' && (
            <DatabasesView
              data={sourcesData}
              loading={sourcesLoading}
              error={sourcesError}
              onRefresh={loadSources}
            />
          )}

          {activeTab === 'tests' && (
            <BatchTestsView
              batchData={batchData}
              verifyData={verifyData}
              running={testsRunning}
              error={testsError}
              limit={batchLimit}
              onLimitChange={setBatchLimit}
              onRunAllTests={runAllTests}
              onInspectId={handleInspectId}
            />
          )}

          {activeTab === 'parity' && (
            <ParityView
              data={parityData}
              loading={parityLoading}
              error={parityError}
              onRunParity={runParity}
              onInspectId={handleInspectId}
            />
          )}

          {activeTab === 'docs' && <DocsView />}
        </main>
      </div>
    </div>
  )
}
