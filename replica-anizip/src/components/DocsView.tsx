import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { ID_TYPE_OPTIONS } from '../types'

const EXAMPLES = [
  { label: 'Single AniList ID (Chobits)', path: '/api/mappings?anilist_id=59' },
  { label: 'Multiple comma-separated IDs (Chobits + One Piece)', path: '/api/mappings?anilist_id=59,21' },
  { label: 'Lookup by MyAnimeList ID (Overflow)', path: '/api/mappings?mal_id=40746' },
  { label: 'Lookup by AniDB ID (Overflow)', path: '/api/mappings?anidb_id=15274' },
  { label: 'Lookup by TheTVDB ID (Chobits)', path: '/api/mappings?thetvdb_id=72070' },
  { label: 'Lookup by TMDB ID (Chobits)', path: '/api/mappings?themoviedb_id=37527' },
  { label: 'Lookup by IMDb ID', path: '/api/mappings?imdb_id=tt0326672' },
  { label: 'Include non-conflicting extra metadata', path: '/api/mappings?anilist_id=162314&extra=1' },
  { label: 'Live database health report', path: '/api/sources' },
  { label: 'Search anime by title', path: '/api/search?q=frieren' },
  { label: 'Cross-source conflict audit (shows disagreement on #94)', path: '/api/audit?anilist_id=94' },
  { label: 'Live api.ani.zip parity check (Chobits)', path: '/api/parity?anilist_id=59' },
  { label: 'Live 24-anime parity benchmark vs api.ani.zip', path: '/api/parity/batch' },
  { label: 'Run 10 core verification checks', path: '/api/verify' },
  { label: 'Run 300 parallel batch tests', path: '/api/tests/batch?limit=300' }
]

const SAMPLE_RESPONSE = `{
  "titles": {
    "en": "Chobits",
    "x-jat": "Chobits",
    "ja": "ちょびっツ"
  },
  "episodes": {
    "9": {
      "tvdbShowId": 72070,
      "tvdbId": 440261,
      "seasonNumber": 0,
      "episodeNumber": 1,
      "absoluteEpisodeNumber": 9,
      "airedBeforeSeasonNumber": 1,
      "airedBeforeEpisodeNumber": 9,
      "title": { "en": "Shinbo and Sumomo Chat", "ja": "新保・すもも 語る" },
      "airDate": "2002-05-28",
      "runtime": 30,
      "finaleType": "midseason",
      "overview": "...",
      "image": "https://artworks.thetvdb.com/banners/episodes/72070/440261.jpg",
      "episode": "9",
      "anidbEid": 693
    }
  },
  "episodeCount": 26,
  "specialCount": 2,
  "images": [
    { "coverType": "Banner", "url": "..." },
    { "coverType": "Poster", "url": "..." },
    { "coverType": "Fanart", "url": "..." },
    { "coverType": "Clearlogo", "url": "..." }
  ],
  "mappings": {
    "animeplanet_id": "chobits",
    "kitsu_id": 40,
    "mal_id": 59,
    "type": "TV",
    "anilist_id": 59,
    "anisearch_id": 1526,
    "anidb_id": 12,
    "notifymoe_id": null,
    "livechart_id": 3672,
    "thetvdb_id": 72070,
    "imdb_id": "tt0326672",
    "themoviedb_id": "37527"
  }
}`

function CopyPathRow({ label, path }: { label: string; path: string }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(path)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5">
      <div className="min-w-0">
        <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
        <code className="text-xs font-mono text-slate-900 dark:text-slate-100 break-all">
          GET {path}
        </code>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <a
          href={path}
          target="_blank"
          rel="noreferrer"
          className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 text-indigo-600 dark:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          Open
        </a>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}

export function DocsView() {
  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          API Documentation
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Drop-in compatible with <code className="font-mono">api.ani.zip</code> using <code className="font-mono">/api/mappings</code> (also aliased at <code className="font-mono">/mappings</code>), plus multi-ID batch lookup and extra query options.
        </p>
      </div>

      {/* Supported ID Parameters */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-white dark:bg-slate-900">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Supported Query Parameters
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 px-3 font-medium">Parameter</th>
                <th className="py-2 px-3 font-medium">Description</th>
                <th className="py-2 px-3 font-medium">Example</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {ID_TYPE_OPTIONS.map(opt => (
                <tr key={opt.value}>
                  <td className="py-2 px-3 font-mono text-indigo-600 dark:text-indigo-400">
                    {opt.value}
                  </td>
                  <td className="py-2 px-3 text-slate-700 dark:text-slate-200">
                    {opt.label} (single or comma-separated)
                  </td>
                  <td className="py-2 px-3 font-mono text-slate-500 dark:text-slate-400">
                    ?{opt.value}={opt.example}
                  </td>
                </tr>
              ))}
              <tr>
                <td className="py-2 px-3 font-mono text-indigo-600 dark:text-indigo-400">tvdb_id / tmdb_id</td>
                <td className="py-2 px-3 text-slate-700 dark:text-slate-200">
                  Short aliases for <code className="font-mono">thetvdb_id</code> and <code className="font-mono">themoviedb_id</code>
                </td>
                <td className="py-2 px-3 font-mono text-slate-500 dark:text-slate-400">?tvdb_id=72070</td>
              </tr>
              <tr>
                <td className="py-2 px-3 font-mono text-indigo-600 dark:text-indigo-400">extra=1</td>
                <td className="py-2 px-3 text-slate-700 dark:text-slate-200">
                  Appends non-conflicting extra fields (<code className="font-mono">isAdult</code>, <code className="font-mono">sourcesUsed</code>, <code className="font-mono">tmdbSeasonNumber</code>, <code className="font-mono">specialPlacements</code>)
                </td>
                <td className="py-2 px-3 font-mono text-slate-500 dark:text-slate-400">&amp;extra=1</td>
              </tr>
              <tr>
                <td className="py-2 px-3 font-mono text-indigo-600 dark:text-indigo-400">enrich=0</td>
                <td className="py-2 px-3 text-slate-700 dark:text-slate-200">Skips live AniList GraphQL enrichment for instant offline-DB lookups</td>
                <td className="py-2 px-3 font-mono text-slate-500 dark:text-slate-400">&amp;enrich=0</td>
              </tr>
              <tr>
                <td className="py-2 px-3 font-mono text-indigo-600 dark:text-indigo-400">tvdb=0</td>
                <td className="py-2 px-3 text-slate-700 dark:text-slate-200">Skips live TheTVDB v4 enrichment for a specific request</td>
                <td className="py-2 px-3 font-mono text-slate-500 dark:text-slate-400">&amp;tvdb=0</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Endpoint Examples */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-white dark:bg-slate-900">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Endpoint Examples
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {EXAMPLES.map(ex => (
            <CopyPathRow key={ex.path} label={ex.label} path={ex.path} />
          ))}
        </div>
      </div>

      {/* How Mid-Season Specials Work */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-md p-5 bg-white dark:bg-slate-900 space-y-3 text-sm text-slate-700 dark:text-slate-300">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          How Mid-Season Specials & Known Edge Cases Are Resolved
        </h3>
        <div className="space-y-2 text-xs leading-relaxed">
          <p>
            <strong>Chobits (AniList 59 / AniDB 12 / TVDB 72070):</strong> Recap episodes 9 and 18 are regular broadcast episodes on AniDB/AniList, so <code className="font-mono">Anime-Lists</code> XML uses explicit pair rules (<code className="font-mono">;9-1;18-2;</code>) to place them into TVDB <code className="font-mono">S00E01</code> and <code className="font-mono">S00E02</code>, and shifts episodes 10–17 (<code className="font-mono">offset=-1</code>) and 19–26 (<code className="font-mono">offset=-2</code>). With <code className="font-mono">TVDB_API_KEY</code> active, TVDB v4 supplies <code className="font-mono">airedBeforeSeasonNumber: 1</code> and <code className="font-mono">airedBeforeEpisodeNumber: 9</code> automatically.
          </p>
          <p>
            <strong>One Piece (AniList 21 / AniDB 69 / TVDB 81797):</strong> AniBridge mistakenly maps episode 542 to <code className="font-mono">S00E39</code>. Using <code className="font-mono">cplieger/animap</code> as primary source correctly keeps episode 542 at <code className="font-mono">S15E26</code> (<em>Team Formation! Save Chopper!</em>) and puts episode 590 (the Toriko/DBZ crossover) at <code className="font-mono">S00E39</code>.
          </p>
          <p>
            <strong>Overflow (AniList 113417 / MAL 40746):</strong> <code className="font-mono">api.ani.zip</code> drops cross-links for this adult ONA when queried by AniList or MAL ID. Curated overrides link it directly to AniDB <code className="font-mono">15274</code>, TVDB <code className="font-mono">373728</code>, TMDB <code className="font-mono">95897</code>, and all 8 episodes with <code className="font-mono">isAdult: true</code>.
          </p>
          <p>
            <strong>AoT Final Season Special 2 (AniList 162314):</strong> Uses a <code className="font-mono">part_filter</code> override on AniDB <code className="font-mono">17303</code> episode 2 only, mapping episode 1 directly to TVDB/TMDB <code className="font-mono">S04E30</code> (absolute ep 89) without touching Special 1 (<code className="font-mono">146984</code>).
          </p>
        </div>
      </div>

      {/* Response Shape */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden bg-slate-50 dark:bg-slate-900/70">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Default Response Shape (api.ani.zip Compatible)
        </div>
        <pre className="p-4 text-xs font-mono leading-relaxed overflow-auto text-slate-800 dark:text-slate-200">
          {SAMPLE_RESPONSE}
        </pre>
      </div>

      {/* Environment Variable Note */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-md p-4 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300 space-y-1">
        <div className="font-semibold text-slate-900 dark:text-slate-100">
          Enabling Live TVDB v4 Metadata
        </div>
        <p>
          Set <code className="font-mono">TVDB_API_KEY</code> in your server environment (never in client code or committed files). See <code className="font-mono">.env.example</code>. Without the key, all ID cross-links and episode coordinate mappings still work from the 7 mapping databases and AniList GraphQL.
        </p>
      </div>
    </div>
  )
}
