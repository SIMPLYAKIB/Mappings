import fs from 'fs'
import { runMappingsWorker } from './utils/mappings.js'

const result = await runMappingsWorker()

const summary = result.changed || result.totalEntryChanged
    ? `Updated data/mappings.json & data/totalentry.json (Total: ${result.count} | AniList: ${result.stats.Anilist_entry} | +${result.added} added, ${result.updated} replaced, ${result.removed} removed)`
    : `No mapping changes detected (${result.count} entries)`

fs.writeFileSync('changes.txt', summary)
console.log(summary)
