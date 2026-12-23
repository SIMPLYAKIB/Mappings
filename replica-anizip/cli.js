/**
 * CLI runner for replica-anizip (no UI, no disk writes).
 *
 * Examples:
 *   node replica-anizip/cli.js --verify
 *   node replica-anizip/cli.js --anilist_id=59,21
 *   node replica-anizip/cli.js --anilist_id=113417
 *   node replica-anizip/cli.js --anilist_id=162314
 *   node replica-anizip/cli.js --mal_id=40746
 */

import { loadReplicaDatabases, queryMappings, runVerificationReport } from './resolver.js'

const args = process.argv.slice(2)
const shouldVerify = args.includes('--verify')
const noAnilist = args.includes('--no-anilist')
const compact = args.includes('--compact')

let queryType = null
let queryValue = null
for (const arg of args) {
  const m = arg.match(/^--(anilist_id|mal_id|anidb_id|tvdb_id|thetvdb_id|tmdb_id|themoviedb_id|kitsu_id)=(.+)$/)
  if (m) {
    queryType = m[1]
    queryValue = m[2]
    break
  }
}

async function main() {
  const db = await loadReplicaDatabases({ includeAnibridgeFallback: true })

  if (shouldVerify || !queryType) {
    const report = await runVerificationReport(db)
    console.log(JSON.stringify(report, null, compact ? 0 : 2))
    return
  }

  const output = await queryMappings(db, queryType, queryValue, { enrichAnilist: !noAnilist })
  if (!output) {
    console.error(JSON.stringify({ error: 'Not found', queryType, queryValue }))
    process.exitCode = 1
    return
  }
  console.log(JSON.stringify(output, null, compact ? 0 : 2))
}

main().catch(err => {
  console.error(JSON.stringify({ error: err.message }))
  process.exitCode = 1
})
