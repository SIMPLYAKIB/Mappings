import fs from 'fs'
import { runMappingsWorker } from './utils/mappings.js'

const result = await runMappingsWorker()

const summary = result.changed
    ? `Updated data/mappings.json (${result.count} entries)`
    : `No mapping changes detected (${result.count} entries)`

fs.writeFileSync('changes.txt', summary)
console.log(summary)
