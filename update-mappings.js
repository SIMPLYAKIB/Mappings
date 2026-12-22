import fs from 'fs'
import { runMappingsWorker } from './utils/mappings.js'

const result = await runMappingsWorker()

const summary = result.changed || result.tracksChanged
    ? `Updated data/mappings.json & data/tracks.json (Total: ${result.count} | AniList: ${result.tracks.Entry.Anilist_Id} | +${result.added} added, ${result.updated} replaced, ${result.removed} removed)`
    : `No mapping changes detected (${result.count} entries)`

fs.writeFileSync('changes.txt', summary)
console.log(summary)
