import Bottleneck from 'bottleneck'
import fs from 'fs'
import path from 'path'

const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

export const DATA_DIR = './data'
export const MAPPINGS_PATH = path.join(DATA_DIR, 'mappings.json')
export const TRACKS_PATH = path.join(DATA_DIR, 'tracks.json')

const RAW_REPO = process.env.GITHUB_REPOSITORY || 'SIMPLYAKIB/Mappings'
const RAW_BRANCH = process.env.GITHUB_REF_NAME || 'main'
export const RAW_MAPPINGS_URL = `https://raw.githubusercontent.com/${RAW_REPO}/${RAW_BRANCH}/data/mappings.json`
export const RAW_TRACKS_URL = `https://raw.githubusercontent.com/${RAW_REPO}/${RAW_BRANCH}/data/tracks.json`

export const SOURCES = {
    anibridge: 'https://github.com/anibridge/anibridge-mappings/releases/latest/download/mappings.json',
    fribb: 'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json',
    animeapi: 'https://raw.githubusercontent.com/nattadasu/animeApi/refs/heads/v3/database/animeapi.json',
    arm: 'https://raw.githubusercontent.com/kawaiioverflow/arm/refs/heads/master/arm.json'
}

const UNIQUE_ID_KEYS = [
    'Anilist_Id',
    'MyAnimeList_Id',
    'AniDb_Id',
    'Kitsu_Id',
    'AniSearch_Id',
    'LiveChart_Id',
    'AnimePlanet_Id',
    'AnimeNewsNetwork_Id',
    'AnimeCountdown_Id',
    'Simkl_Id'
]

function nowUnixSeconds() {
    return Math.floor(Date.now() / 1_000)
}

export function toPositiveInt(value) {
    if (value === null || value === undefined || value === '') return null
    const num = Number(value)
    return Number.isInteger(num) && num > 0 ? num : null
}

export function toNonEmptyString(value) {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
}

export function normalizeType(raw) {
    if (!raw || typeof raw !== 'string') return null
    const val = raw.trim().toUpperCase().replace(/[\s-]+/g, '_')
    switch (val) {
        case 'TV':
        case 'TV_SHOW':
            return 'Tv Show'
        case 'TV_SHORT':
            return 'Tv Short'
        case 'MOVIE':
            return 'Movie'
        case 'SPECIAL':
        case 'TV_SPECIAL':
            return 'Special'
        case 'OVA':
            return 'OVA'
        case 'ONA':
            return 'ONA'
        case 'MUSIC':
            return 'Music'
        default:
            return null
    }
}

/**
 * Parses an Anibridge right-hand side episode range string such as:
 * "3", "1-24", "25-", "1-25|2", "1-15,17-22,24-26"
 */
export function parseAnibridgeEpisodeRange(raw) {
    if (raw === null || raw === undefined) return null
    const str = String(raw).trim()
    if (!str) return null

    const parts = str.split(',').map(p => p.trim()).filter(Boolean)
    let minStart = Infinity
    let maxEnd = -Infinity
    let openEnded = false

    for (const part of parts) {
        // Strip ratio/stride suffix like "|2" or "|-2"
        const rangePart = part.split('|')[0].trim()
        if (!rangePart) continue

        if (rangePart.includes('-')) {
            const [startStr, endStr] = rangePart.split('-')
            const startNum = Number(startStr)
            if (!Number.isInteger(startNum) || startNum < 0) continue
            minStart = Math.min(minStart, startNum)
            if (endStr === '' || endStr === undefined) {
                openEnded = true
            } else {
                const endNum = Number(endStr)
                if (Number.isInteger(endNum) && endNum >= 0) {
                    maxEnd = Math.max(maxEnd, endNum)
                }
            }
        } else {
            const single = Number(rangePart)
            if (!Number.isInteger(single) || single < 0) continue
            minStart = Math.min(minStart, single)
            maxEnd = Math.max(maxEnd, single)
        }
    }

    if (!Number.isFinite(minStart)) return null
    return {
        start: minStart,
        end: openEnded ? null : (Number.isFinite(maxEnd) ? maxEnd : minStart)
    }
}

function mergeSeasonRanges(existing, incoming) {
    if (!incoming) return existing
    if (!existing) return { ...incoming }
    const start = existing.start === null ? incoming.start
        : incoming.start === null ? existing.start
        : Math.min(existing.start, incoming.start)
    const end = (existing.end === null || incoming.end === null)
        ? null
        : Math.max(existing.end, incoming.end)
    return { start, end }
}

function createEmptyRecord() {
    return {
        Anilist_Id: null,
        MyAnimeList_Id: null,
        AniDb_Id: null,
        Kitsu_Id: null,
        Tmdb_Id: null,
        Tvdb_Id: null,
        Imdb_Id: null,
        Simkl_Id: null,
        AnimePlanet_Id: null,
        AniSearch_Id: null,
        LiveChart_Id: null,
        AnimeNewsNetwork_Id: null,
        AnimeCountdown_Id: null,
        Type: null,
        Tvdb_Season: null,
        Tmdb_Season: null,
        _meta: {
            tmdbShowId: null,
            tmdbMovieId: null,
            tvdbShowId: null,
            tvdbMovieId: null
        }
    }
}

export class MappingStore {
    entries = []
    indexes = new Map(UNIQUE_ID_KEYS.map(key => [key, new Map()]))

    hasConflict(existing, candidate) {
        if (candidate.Anilist_Id !== null && existing.Anilist_Id !== null && candidate.Anilist_Id !== existing.Anilist_Id) {
            return true
        }
        if (candidate.MyAnimeList_Id !== null && existing.MyAnimeList_Id !== null && candidate.MyAnimeList_Id !== existing.MyAnimeList_Id) {
            return true
        }
        return false
    }

    findMatch(candidate, allowedKeys = UNIQUE_ID_KEYS) {
        for (const key of allowedKeys) {
            const val = candidate[key]
            if (val === null || val === undefined) continue
            const found = this.indexes.get(key).get(val)
            if (found && !this.hasConflict(found, candidate)) {
                return found
            }
        }
        return null
    }

    indexRecord(record) {
        for (const key of UNIQUE_ID_KEYS) {
            const val = record[key]
            if (val !== null && val !== undefined) {
                const map = this.indexes.get(key)
                if (!map.has(val)) {
                    map.set(val, record)
                }
            }
        }
    }

    merge(candidate, { matchKeys = UNIQUE_ID_KEYS, createIfMissing = true } = {}) {
        let target = this.findMatch(candidate, matchKeys)
        if (!target) {
            if (!createIfMissing) return null
            target = createEmptyRecord()
            this.entries.push(target)
        }

        const scalarFields = [
            'Anilist_Id',
            'MyAnimeList_Id',
            'AniDb_Id',
            'Kitsu_Id',
            'Tmdb_Id',
            'Tvdb_Id',
            'Imdb_Id',
            'Simkl_Id',
            'AnimePlanet_Id',
            'AniSearch_Id',
            'LiveChart_Id',
            'AnimeNewsNetwork_Id',
            'AnimeCountdown_Id',
            'Type'
        ]

        for (const field of scalarFields) {
            if (target[field] === null && candidate[field] !== null && candidate[field] !== undefined) {
                target[field] = candidate[field]
            }
        }

        if (target.Tvdb_Season === null && candidate.Tvdb_Season !== null && candidate.Tvdb_Season !== undefined) {
            target.Tvdb_Season = candidate.Tvdb_Season
        }
        if (target.Tmdb_Season === null && candidate.Tmdb_Season !== null && candidate.Tmdb_Season !== undefined) {
            target.Tmdb_Season = candidate.Tmdb_Season
        }

        if (candidate._meta) {
            for (const mk of ['tmdbShowId', 'tmdbMovieId', 'tvdbShowId', 'tvdbMovieId']) {
                if (target._meta[mk] === null && candidate._meta[mk] !== null && candidate._meta[mk] !== undefined) {
                    target._meta[mk] = candidate._meta[mk]
                }
            }
        }

        this.indexRecord(target)
        return target
    }
}

const ALL_ID_FIELDS = [
    'Anilist_Id',
    'MyAnimeList_Id',
    'AniDb_Id',
    'Kitsu_Id',
    'Tmdb_Id',
    'Tvdb_Id',
    'Imdb_Id',
    'Simkl_Id',
    'AnimePlanet_Id',
    'AniSearch_Id',
    'LiveChart_Id',
    'AnimeNewsNetwork_Id',
    'AnimeCountdown_Id'
]

function buildMultiEntryIndex(entries) {
    const index = new Map(ALL_ID_FIELDS.map(field => [field, new Map()]))
    for (const entry of entries) {
        for (const field of ALL_ID_FIELDS) {
            const val = entry[field]
            if (val === null || val === undefined) continue
            const map = index.get(field)
            if (!map.has(val)) map.set(val, [])
            map.get(val).push(entry)
        }
    }
    return index
}

function parseAnibridgeTopKey(keyStr) {
    if (!keyStr || typeof keyStr !== 'string') return null
    const parts = keyStr.split(':')
    const prefix = parts[0]

    if (prefix === 'anilist') {
        const value = toPositiveInt(parts[1])
        return value !== null ? { field: 'Anilist_Id', value } : null
    }
    if (prefix === 'mal') {
        const value = toPositiveInt(parts[1])
        return value !== null ? { field: 'MyAnimeList_Id', value } : null
    }
    if (prefix === 'anidb') {
        const value = toPositiveInt(parts[1])
        return value !== null ? { field: 'AniDb_Id', value } : null
    }
    if (prefix === 'imdb_movie') {
        const value = toNonEmptyString(parts[1])
        return value !== null ? { field: 'Imdb_Id', value } : null
    }
    if (prefix === 'tmdb_movie') {
        const value = toPositiveInt(parts[1])
        return value !== null ? { field: 'Tmdb_Id', value } : null
    }
    if (prefix === 'tvdb_movie') {
        const value = toPositiveInt(parts[1])
        return value !== null ? { field: 'Tvdb_Id', value } : null
    }
    return null
}

function extractAnibridgeSeasonsByShow(subMap) {
    const tvdbByShow = new Map()
    const tmdbByShow = new Map()

    if (!subMap || typeof subMap !== 'object') {
        return { tvdbByShow, tmdbByShow }
    }

    const subEntries = Object.entries(subMap).sort(([a], [b]) => a.localeCompare(b))
    for (const [subKey, rangeObj] of subEntries) {
        if (!rangeObj || typeof rangeObj !== 'object') continue
        const parts = subKey.split(':')
        const prefix = parts[0]
        if (prefix !== 'tvdb_show' && prefix !== 'tmdb_show') continue

        const showId = toPositiveInt(parts[1])
        const seasonMatch = parts[2]?.match(/^s(\d+)$/i)
        if (showId === null || !seasonMatch) continue

        const seasonKey = String(Number(seasonMatch[1]))
        let merged = null
        for (const rhs of Object.values(rangeObj)) {
            merged = mergeSeasonRanges(merged, parseAnibridgeEpisodeRange(rhs))
        }
        if (!merged) continue

        const targetMap = prefix === 'tvdb_show' ? tvdbByShow : tmdbByShow
        if (!targetMap.has(showId)) targetMap.set(showId, {})
        const seasons = targetMap.get(showId)
        seasons[seasonKey] = mergeSeasonRanges(seasons[seasonKey], merged)
    }

    return { tvdbByShow, tmdbByShow }
}

/**
 * Walks AniBridge entries strictly top to bottom in file order.
 * Searches Step 1 entries using ONLY each entry's top key ID (no hardcoded ID priority config).
 * Only fills Tvdb_Season / Tmdb_Season when still null so the top match wins.
 */
export function applyAnibridgeSeasons(entries, anibridgeData) {
    const index = buildMultiEntryIndex(entries)
    let tvdbFilled = 0
    let tmdbFilled = 0

    for (const [topKey, subMap] of Object.entries(anibridgeData)) {
        if (topKey === '$meta' || !subMap || typeof subMap !== 'object') continue

        const top = parseAnibridgeTopKey(topKey)
        if (!top) continue

        const targets = index.get(top.field)?.get(top.value)
        if (!targets || targets.length === 0) continue

        const { tvdbByShow, tmdbByShow } = extractAnibridgeSeasonsByShow(subMap)
        if (tvdbByShow.size === 0 && tmdbByShow.size === 0) continue

        for (const target of targets) {
            if (target.Tvdb_Season === null && tvdbByShow.size > 0) {
                const chosen = (target.Tvdb_Id !== null && tvdbByShow.has(target.Tvdb_Id))
                    ? tvdbByShow.get(target.Tvdb_Id)
                    : tvdbByShow.values().next().value
                target.Tvdb_Season = sortSeasonMap(chosen)
                tvdbFilled++
            }

            if (target.Tmdb_Season === null && tmdbByShow.size > 0) {
                const chosen = (target.Tmdb_Id !== null && tmdbByShow.has(target.Tmdb_Id))
                    ? tmdbByShow.get(target.Tmdb_Id)
                    : tmdbByShow.values().next().value
                target.Tmdb_Season = sortSeasonMap(chosen)
                tmdbFilled++
            }
        }
    }

    return { tvdbFilled, tmdbFilled }
}

function buildFribbOffsetMap(fribbList, idExtractor, seasonExtractor, offsetExtractor) {
    const groups = new Map()

    for (let i = 0; i < fribbList.length; i++) {
        const item = fribbList[i]
        const mediaId = idExtractor(item)
        const seasonNum = seasonExtractor(item)
        if (mediaId === null || seasonNum === null) continue
        const groupKey = `${mediaId}:${seasonNum}`
        if (!groups.has(groupKey)) groups.set(groupKey, [])
        groups.get(groupKey).push({
            index: i,
            season: seasonNum,
            rawOffset: offsetExtractor(item)
        })
    }

    const resultByIndex = new Map()
    for (const items of groups.values()) {
        const hasAnyOffset = items.some(x => x.rawOffset !== null)
        if (!hasAnyOffset) {
            for (const x of items) {
                resultByIndex.set(x.index, {
                    [String(x.season)]: { start: null, end: null }
                })
            }
            continue
        }

        const withEffective = items
            .map(x => ({ ...x, effectiveOffset: x.rawOffset ?? 0 }))
            .sort((a, b) => a.effectiveOffset - b.effectiveOffset)

        for (let idx = 0; idx < withEffective.length; idx++) {
            const current = withEffective[idx]
            const start = current.effectiveOffset + 1
            let end = null
            for (let nextIdx = idx + 1; nextIdx < withEffective.length; nextIdx++) {
                if (withEffective[nextIdx].effectiveOffset > current.effectiveOffset) {
                    end = withEffective[nextIdx].effectiveOffset
                    break
                }
            }
            resultByIndex.set(current.index, {
                [String(current.season)]: { start, end }
            })
        }
    }

    return resultByIndex
}

function extractFribbTmdbId(item) {
    const tmdbObj = item?.themoviedb_id
    if (!tmdbObj || typeof tmdbObj !== 'object') return null
    if (tmdbObj.tv !== undefined && tmdbObj.tv !== null) {
        return toPositiveInt(Array.isArray(tmdbObj.tv) ? tmdbObj.tv[0] : tmdbObj.tv)
    }
    if (tmdbObj.movie !== undefined && tmdbObj.movie !== null) {
        return toPositiveInt(Array.isArray(tmdbObj.movie) ? tmdbObj.movie[0] : tmdbObj.movie)
    }
    return null
}

function extractFribbImdbId(item) {
    if (Array.isArray(item?.imdb_id)) return toNonEmptyString(item.imdb_id[0])
    return toNonEmptyString(item?.imdb_id)
}

function extractNonNegativeInt(value) {
    if (value === null || value === undefined || value === '') return null
    const num = Number(value)
    return Number.isInteger(num) && num >= 0 ? num : null
}

const FRIBB_ID_PARSERS = {
    anidb_id: ['AniDb_Id', v => toPositiveInt(v)],
    anilist_id: ['Anilist_Id', v => toPositiveInt(v)],
    mal_id: ['MyAnimeList_Id', v => toPositiveInt(v)],
    kitsu_id: ['Kitsu_Id', v => toPositiveInt(v)],
    themoviedb_id: ['Tmdb_Id', (_v, item) => extractFribbTmdbId(item)],
    tvdb_id: ['Tvdb_Id', v => toPositiveInt(v)],
    imdb_id: ['Imdb_Id', (_v, item) => extractFribbImdbId(item)],
    simkl_id: ['Simkl_Id', v => toPositiveInt(v)],
    'anime-planet_id': ['AnimePlanet_Id', v => toNonEmptyString(v)],
    anisearch_id: ['AniSearch_Id', v => toPositiveInt(v)],
    livechart_id: ['LiveChart_Id', v => toPositiveInt(v)],
    animenewsnetwork_id: ['AnimeNewsNetwork_Id', v => toPositiveInt(v)],
    animecountdown_id: ['AnimeCountdown_Id', v => toPositiveInt(v)]
}

function getFribbTopSearchKey(item) {
    for (const key of Object.keys(item)) {
        const parser = FRIBB_ID_PARSERS[key]
        if (!parser) continue
        const [field, parseFn] = parser
        const value = parseFn(item[key], item)
        if (value !== null) {
            return { field, value }
        }
    }
    return null
}

/**
 * Step 1 helper: Maps IDs and Type from Fribb WITHOUT Tvdb_Season / Tmdb_Season.
 */
export function processFribbMappings(store, fribbList) {
    for (let i = 0; i < fribbList.length; i++) {
        const item = fribbList[i]
        const candidate = createEmptyRecord()
        candidate.Anilist_Id = toPositiveInt(item.anilist_id)
        candidate.MyAnimeList_Id = toPositiveInt(item.mal_id)
        candidate.AniDb_Id = toPositiveInt(item.anidb_id)
        candidate.Kitsu_Id = toPositiveInt(item.kitsu_id)
        candidate.Tmdb_Id = extractFribbTmdbId(item)
        candidate.Tvdb_Id = toPositiveInt(item.tvdb_id)
        candidate.Imdb_Id = extractFribbImdbId(item)
        candidate.Simkl_Id = toPositiveInt(item.simkl_id)
        candidate.AnimePlanet_Id = toNonEmptyString(item['anime-planet_id'])
        candidate.AniSearch_Id = toPositiveInt(item.anisearch_id)
        candidate.LiveChart_Id = toPositiveInt(item.livechart_id)
        candidate.AnimeNewsNetwork_Id = toPositiveInt(item.animenewsnetwork_id)
        candidate.AnimeCountdown_Id = toPositiveInt(item.animecountdown_id)
        candidate.Type = normalizeType(item.type)
        candidate.Tvdb_Season = null
        candidate.Tmdb_Season = null

        if (item.themoviedb_id?.movie !== undefined) {
            candidate._meta.tmdbMovieId = candidate.Tmdb_Id
        } else if (item.themoviedb_id?.tv !== undefined) {
            candidate._meta.tmdbShowId = candidate.Tmdb_Id
        }

        const hasAnyId = UNIQUE_ID_KEYS.some(k => candidate[k] !== null) ||
            candidate.Tmdb_Id !== null || candidate.Tvdb_Id !== null || candidate.Imdb_Id !== null
        if (!hasAnyId) continue

        store.merge(candidate)
    }
}

/**
 * Walks Fribb entries strictly top to bottom in array order.
 * Searches Step 1 entries using ONLY the first/top ID key present in each Fribb item object.
 * Only fills Tvdb_Season / Tmdb_Season when still null so earlier/top matches win.
 */
export function applyFribbSeasons(entries, fribbList) {
    const index = buildMultiEntryIndex(entries)

    const tvdbSeasonByIndex = buildFribbOffsetMap(
        fribbList,
        item => toPositiveInt(item.tvdb_id),
        item => extractNonNegativeInt(item.season?.tvdb),
        item => extractNonNegativeInt(item.episode_offset?.tvdb)
    )

    const tmdbSeasonByIndex = buildFribbOffsetMap(
        fribbList,
        item => extractFribbTmdbId(item),
        item => extractNonNegativeInt(item.season?.tmdb),
        item => extractNonNegativeInt(item.episode_offset?.tmdb)
    )

    let tvdbFilled = 0
    let tmdbFilled = 0

    for (let i = 0; i < fribbList.length; i++) {
        const tvdbSeason = tvdbSeasonByIndex.get(i) ?? null
        const tmdbSeason = tmdbSeasonByIndex.get(i) ?? null
        if (!tvdbSeason && !tmdbSeason) continue

        const top = getFribbTopSearchKey(fribbList[i])
        if (!top) continue

        const targets = index.get(top.field)?.get(top.value)
        if (!targets || targets.length === 0) continue

        for (const target of targets) {
            if (target.Tvdb_Season === null && tvdbSeason) {
                target.Tvdb_Season = sortSeasonMap(tvdbSeason)
                tvdbFilled++
            }
            if (target.Tmdb_Season === null && tmdbSeason) {
                target.Tmdb_Season = sortSeasonMap(tmdbSeason)
                tmdbFilled++
            }
        }
    }

    return { tvdbFilled, tmdbFilled }
}

export function processAnimeApiMappings(store, apiList) {
    for (const item of apiList) {
        const candidate = createEmptyRecord()
        candidate.Anilist_Id = toPositiveInt(item.anilist)
        candidate.MyAnimeList_Id = toPositiveInt(item.myanimelist)
        candidate.AniDb_Id = toPositiveInt(item.anidb)
        candidate.Kitsu_Id = toPositiveInt(item.kitsu)
        candidate.Tmdb_Id = toPositiveInt(item.themoviedb)
        candidate.Tvdb_Id = toPositiveInt(item.thetvdb)
        candidate.Imdb_Id = toNonEmptyString(item.imdb)
        candidate.Simkl_Id = toPositiveInt(item.simkl)
        candidate.AnimePlanet_Id = toNonEmptyString(item.animeplanet)
        candidate.AniSearch_Id = toPositiveInt(item.anisearch)
        candidate.LiveChart_Id = toPositiveInt(item.livechart)
        candidate.AnimeNewsNetwork_Id = toPositiveInt(item.animenewsnetwork)

        if (item.themoviedb_type === 'movie') {
            candidate._meta.tmdbMovieId = candidate.Tmdb_Id
        } else if (item.themoviedb_type === 'tv') {
            candidate._meta.tmdbShowId = candidate.Tmdb_Id
        }

        const hasAnyId = UNIQUE_ID_KEYS.some(k => candidate[k] !== null) ||
            candidate.Tmdb_Id !== null || candidate.Tvdb_Id !== null || candidate.Imdb_Id !== null
        if (!hasAnyId) continue

        store.merge(candidate)
    }
}

export function processArmMappings(store, armList) {
    if (!Array.isArray(armList)) return

    for (const item of armList) {
        const candidate = createEmptyRecord()
        candidate.Anilist_Id = toPositiveInt(item.anilist_id)
        candidate.MyAnimeList_Id = toPositiveInt(item.mal_id)

        if (candidate.Anilist_Id === null && candidate.MyAnimeList_Id === null) continue

        store.merge(candidate, { matchKeys: ['Anilist_Id', 'MyAnimeList_Id'] })
    }
}

async function loadExistingMappings(filePath = MAPPINGS_PATH) {
    let raw = null

    if (fs.existsSync(filePath)) {
        try {
            raw = JSON.parse(fs.readFileSync(filePath, 'utf8'))
        } catch (error) {
            console.warn(`Failed reading local cache at ${filePath}: ${error.message}`)
        }
    }

    if (!Array.isArray(raw) && process.env.GITHUB_ACTIONS !== 'true') {
        try {
            console.log(`Checking existing mappings from raw URL ${RAW_MAPPINGS_URL}...`)
            const res = await fetch(RAW_MAPPINGS_URL)
            if (res.ok) {
                raw = await res.json()
            } else {
                console.log(`Raw URL returned HTTP ${res.status}; starting fresh.`)
            }
        } catch (error) {
            console.warn(`Failed fetching raw URL ${RAW_MAPPINGS_URL}: ${error.message}`)
        }
    }

    if (!Array.isArray(raw)) return { previousEntries: [], cachedTypeIndexes: new Map() }

    const previousEntries = raw.filter(item => item && typeof item === 'object' && !('lastUpdated' in item))
    const cachedTypeIndexes = new Map(UNIQUE_ID_KEYS.map(key => [key, new Map()]))

    for (const entry of previousEntries) {
        const normalizedType = normalizeType(entry.Type)
        if (!normalizedType) continue
        const cachedItem = {
            type: normalizedType,
            al: entry.Anilist_Id ?? null,
            mal: entry.MyAnimeList_Id ?? null
        }
        for (const key of UNIQUE_ID_KEYS) {
            const val = entry[key]
            if (val === null || val === undefined) continue
            const map = cachedTypeIndexes.get(key)
            if (!map.has(val)) map.set(val, [])
            map.get(val).push(cachedItem)
        }
    }

    return { previousEntries, cachedTypeIndexes }
}

async function loadExistingTracks(filePath = TRACKS_PATH) {
    if (fs.existsSync(filePath)) {
        try {
            return JSON.parse(fs.readFileSync(filePath, 'utf8'))
        } catch {
            // Fall through if unreadable
        }
    }
    if (process.env.GITHUB_ACTIONS !== 'true') {
        try {
            const res = await fetch(RAW_TRACKS_URL)
            if (res.ok) return await res.json()
        } catch {
            // Ignore if not available yet
        }
    }
    return null
}

function applyCachedTypes(entries, cachedTypeIndexes) {
    let cacheHits = 0
    for (const entry of entries) {
        if (entry.Type !== null) continue
        for (const key of UNIQUE_ID_KEYS) {
            const val = entry[key]
            if (val === null || val === undefined) continue
            const candidates = cachedTypeIndexes.get(key)?.get(val)
            if (!candidates) continue
            const match = candidates.find(c => {
                if (entry.Anilist_Id !== null && c.al !== null && entry.Anilist_Id !== c.al) return false
                if (entry.MyAnimeList_Id !== null && c.mal !== null && entry.MyAnimeList_Id !== c.mal) return false
                return true
            })
            if (match) {
                entry.Type = match.type
                cacheHits++
                break
            }
        }
    }
    return cacheHits
}

function parseRetryWaitMs(headers, attempt, fallbackSec = 60) {
    const retryAfter = headers?.get('retry-after')
    if (retryAfter) {
        const seconds = Number(retryAfter)
        if (Number.isFinite(seconds) && seconds > 0) return (seconds + 1) * 1_000
        const dateMs = Date.parse(retryAfter)
        if (Number.isFinite(dateMs) && dateMs > Date.now()) return (dateMs - Date.now()) + 1_000
    }
    const reset = Number(headers?.get('x-ratelimit-reset'))
    if (Number.isFinite(reset) && reset > 0) {
        const resetMs = reset > 1e12 ? reset : reset * 1_000
        if (resetMs > Date.now()) return Math.min((resetMs - Date.now()) + 1_000, 120_000)
    }
    return Math.min(fallbackSec * (2 ** attempt), 120) * 1_000
}

async function fetchAnilistFormats(anilistIds) {
    const formatById = new Map()
    if (!anilistIds.length) return formatById

    // 30 requests/minute, 50 IDs per batch
    const limiter = new Bottleneck({
        reservoir: 30,
        reservoirRefreshAmount: 30,
        reservoirRefreshInterval: 60 * 1_000,
        maxConcurrent: 2,
        minTime: 2_000
    })

    let pausePromise = null
    const pause = ms => {
        if (!pausePromise) {
            pausePromise = delay(ms).then(() => {
                pausePromise = null
            })
        }
        return pausePromise
    }

    const batchSize = 50
    const batches = []
    for (let i = 0; i < anilistIds.length; i += batchSize) {
        batches.push(anilistIds.slice(i, i + batchSize))
    }

    console.log(`Looking up ${anilistIds.length} missing types on AniList in ${batches.length} batches (50/batch, max 30 req/min)...`)

    const query = `query($ids: [Int]) { Page(page: 1, perPage: 50) { media(id_in: $ids) { id format } } }`

    const fetchBatch = async (ids, batchIndex, maxRetries = 5) => {
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                const res = await limiter.schedule(async () => {
                    if (pausePromise) await pausePromise
                    const anilistToken = process.env.ANILIST_TOKEN?.trim()
                    const headers = {
                        'Content-Type': 'application/json',
                        Accept: 'application/json'
                    }
                    if (anilistToken && anilistToken.length > 20) {
                        headers.Authorization = `Bearer ${anilistToken}`
                    }
                    return fetch('https://graphql.anilist.co', {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({ query, variables: { ids } })
                    })
                })

                if (res.status === 429 || res.status >= 500) {
                    if (attempt < maxRetries) {
                        const waitMs = parseRetryWaitMs(res.headers, attempt, 60)
                        console.warn(`(AniList) Rate/server limit ${res.status} on batch ${batchIndex + 1}/${batches.length}. Waiting ${Math.ceil(waitMs / 1_000)}s...`)
                        await pause(waitMs)
                        continue
                    }
                    console.warn(`(AniList) Batch ${batchIndex + 1} failed after ${maxRetries} retries with status ${res.status}.`)
                    return
                }

                if (!res.ok) {
                    console.warn(`(AniList) Batch ${batchIndex + 1} returned HTTP ${res.status}.`)
                    return
                }

                const remaining = res.headers.get('x-ratelimit-remaining')
                if (remaining === '0') {
                    const waitMs = parseRetryWaitMs(res.headers, 0, 60)
                    console.warn(`(AniList) Rate limit bucket empty. Pausing ${Math.ceil(waitMs / 1_000)}s...`)
                    pause(waitMs)
                }

                const json = await res.json()
                const mediaList = json?.data?.Page?.media || []
                for (const m of mediaList) {
                    const norm = normalizeType(m.format)
                    if (m.id && norm) formatById.set(m.id, norm)
                }
                return
            } catch (error) {
                if (attempt < maxRetries) {
                    const waitMs = Math.min(5 * (2 ** attempt), 60) * 1_000
                    console.warn(`(AniList) Network error on batch ${batchIndex + 1}: ${error.message}. Retrying in ${waitMs / 1_000}s...`)
                    await delay(waitMs)
                    continue
                }
                console.warn(`(AniList) Batch ${batchIndex + 1} failed: ${error.message}`)
                return
            }
        }
    }

    await Promise.all(batches.map((ids, idx) => fetchBatch(ids, idx)))
    console.log(`(AniList) Resolved ${formatById.size} formats.`)
    return formatById
}

async function fetchMalSingle(malId, malToken, maxRetries = 4) {
    const authHeaders = (malToken.includes('.') || malToken.length > 64)
        ? { Authorization: `Bearer ${malToken}` }
        : { 'X-MAL-CLIENT-ID': malToken }

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            const res = await fetch(`https://api.myanimelist.net/v2/anime/${malId}?fields=media_type`, {
                method: 'GET',
                headers: {
                    ...authHeaders,
                    Accept: 'application/json'
                }
            })

            if (res.status === 404) return { status: 404, type: null }

            if (res.status === 429 || res.status >= 500) {
                if (attempt < maxRetries) {
                    const waitMs = parseRetryWaitMs(res.headers, attempt, 60)
                    console.warn(`(MAL) Rate/server limit ${res.status} for MAL ID ${malId}. Waiting ${Math.ceil(waitMs / 1_000)}s...`)
                    await delay(waitMs)
                    continue
                }
                return { status: res.status, type: null }
            }

            if (!res.ok) {
                return { status: res.status, type: null }
            }

            const json = await res.json()
            return { status: 200, type: normalizeType(json?.media_type) }
        } catch (error) {
            if (attempt < maxRetries) {
                await delay(Math.min(5 * (2 ** attempt), 60) * 1_000)
                continue
            }
            console.warn(`(MAL) Network error for MAL ID ${malId}: ${error.message}`)
            return { status: 0, type: null }
        }
    }
    return { status: 0, type: null }
}

async function fetchMalFormats(malIds, malToken) {
    const formatById = new Map()
    if (!malIds.length) return formatById

    if (!malToken) {
        console.error('Error: MYANIMELIST_TOKEN environment variable is required for MyAnimeList format lookups.')
        process.exit(1)
    }

    // 5 parallel requests per 2 seconds, capping smoothly within each 1-minute window
    const chunkSize = 5
    const intervalMs = 2_000
    const maxPerMinute = 150
    let windowStart = Date.now()
    let windowCount = 0

    console.log(`Looking up ${malIds.length} missing types on MyAnimeList (5 parallel / 2s)...`)

    for (let i = 0; i < malIds.length; i += chunkSize) {
        const elapsed = Date.now() - windowStart
        if (windowCount >= maxPerMinute && elapsed < 60_000) {
            const waitMs = (60_000 - elapsed) + 500
            console.log(`(MAL) 1-minute window limit reached. Pausing ${Math.ceil(waitMs / 1_000)}s...`)
            await delay(waitMs)
            windowStart = Date.now()
            windowCount = 0
        } else if (elapsed >= 60_000) {
            windowStart = Date.now()
            windowCount = 0
        }

        const chunk = malIds.slice(i, i + chunkSize)
        const startedAt = Date.now()
        const results = await Promise.all(chunk.map(id => fetchMalSingle(id, malToken)))
        windowCount += chunk.length

        for (let j = 0; j < chunk.length; j++) {
            const res = results[j]
            if (res.status === 401 || res.status === 403) {
                console.error(`(MAL) Authentication error (${res.status}). Verify your MYANIMELIST_TOKEN secret.`)
                process.exit(1)
            }
            if (res.type) {
                formatById.set(chunk[j], res.type)
            }
        }

        if (i + chunkSize < malIds.length) {
            const spent = Date.now() - startedAt
            if (spent < intervalMs) {
                await delay(intervalMs - spent)
            }
        }
    }

    console.log(`(MAL) Resolved ${formatById.size} formats.`)
    return formatById
}

export function finalizeEntries(rawEntries) {
    const cleaned = rawEntries.map(entry => {
        const type = entry.Type ?? null
        const isMovie = type === 'Movie'

        const tmdbId = isMovie
            ? (entry._meta.tmdbMovieId ?? entry.Tmdb_Id ?? entry._meta.tmdbShowId ?? null)
            : (entry._meta.tmdbShowId ?? entry.Tmdb_Id ?? entry._meta.tmdbMovieId ?? null)

        const tvdbId = isMovie
            ? (entry._meta.tvdbMovieId ?? entry.Tvdb_Id ?? entry._meta.tvdbShowId ?? null)
            : (entry._meta.tvdbShowId ?? entry.Tvdb_Id ?? entry._meta.tvdbMovieId ?? null)

        const out = {
            Id: 0,
            Anilist_Id: entry.Anilist_Id,
            MyAnimeList_Id: entry.MyAnimeList_Id,
            AniDb_Id: entry.AniDb_Id,
            Kitsu_Id: entry.Kitsu_Id,
            Tmdb_Id: tmdbId,
            Tvdb_Id: tvdbId,
            Imdb_Id: entry.Imdb_Id,
            Simkl_Id: entry.Simkl_Id,
            AnimePlanet_Id: entry.AnimePlanet_Id,
            AniSearch_Id: entry.AniSearch_Id,
            LiveChart_Id: entry.LiveChart_Id,
            AnimeNewsNetwork_Id: entry.AnimeNewsNetwork_Id,
            AnimeCountdown_Id: entry.AnimeCountdown_Id,
            Type: type
        }

        if (!isMovie) {
            out.Tvdb_Season = entry.Tvdb_Season && Object.keys(entry.Tvdb_Season).length > 0 ? entry.Tvdb_Season : null
            out.Tmdb_Season = entry.Tmdb_Season && Object.keys(entry.Tmdb_Season).length > 0 ? entry.Tmdb_Season : null
        }

        return out
    })

    const numCmp = (a, b) => {
        const av = a ?? Infinity
        const bv = b ?? Infinity
        return av - bv
    }

    cleaned.sort((a, b) =>
        numCmp(a.Anilist_Id, b.Anilist_Id) ||
        numCmp(a.MyAnimeList_Id, b.MyAnimeList_Id) ||
        numCmp(a.AniDb_Id, b.AniDb_Id) ||
        numCmp(a.Kitsu_Id, b.Kitsu_Id) ||
        numCmp(a.Tmdb_Id, b.Tmdb_Id) ||
        numCmp(a.Tvdb_Id, b.Tvdb_Id) ||
        numCmp(a.Simkl_Id, b.Simkl_Id) ||
        numCmp(a.AniSearch_Id, b.AniSearch_Id) ||
        numCmp(a.LiveChart_Id, b.LiveChart_Id) ||
        numCmp(a.AnimeNewsNetwork_Id, b.AnimeNewsNetwork_Id) ||
        numCmp(a.AnimeCountdown_Id, b.AnimeCountdown_Id) ||
        (a.AnimePlanet_Id ?? '').localeCompare(b.AnimePlanet_Id ?? '') ||
        (a.Imdb_Id ?? '').localeCompare(b.Imdb_Id ?? '')
    )

    for (let i = 0; i < cleaned.length; i++) {
        cleaned[i].Id = i + 1
    }

    return cleaned
}

const TRACK_ID_FIELDS = [
    'Anilist_Id',
    'MyAnimeList_Id',
    'AniDb_Id',
    'Kitsu_Id',
    'Tmdb_Id',
    'Tvdb_Id',
    'Imdb_Id',
    'Simkl_Id',
    'AnimePlanet_Id',
    'AniSearch_Id',
    'LiveChart_Id',
    'AnimeNewsNetwork_Id',
    'AnimeCountdown_Id'
]

export function compressIdRanges(ids) {
    if (!ids || ids.length === 0) return null
    const sorted = [...new Set(ids)].sort((a, b) => a - b)
    const parts = []
    let start = sorted[0]
    let end = sorted[0]

    for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] === end + 1) {
            end = sorted[i]
        } else {
            parts.push(start === end ? String(start) : `${start}-${end}`)
            start = sorted[i]
            end = sorted[i]
        }
    }
    parts.push(start === end ? String(start) : `${start}-${end}`)
    return parts.join(', ')
}

export function buildTracksStats(entries) {
    const entryCounts = {
        Total: entries.length
    }
    const missingCounts = {}
    const missingIdLists = {}

    for (const field of TRACK_ID_FIELDS) {
        entryCounts[field] = 0
        missingCounts[field] = 0
        missingIdLists[field] = []
    }

    entryCounts.Tvdb_Season = 0
    entryCounts.Tmdb_Season = 0
    entryCounts.Type = {
        'Tv Show': 0,
        'Special': 0,
        'Tv Short': 0,
        'OVA': 0,
        'ONA': 0,
        'Music': 0,
        'Movie': 0,
        'Unknown': 0
    }

    missingCounts.Type = 0
    missingCounts.Tvdb_Season = 0
    missingCounts.Tmdb_Season = 0

    missingIdLists.Type = []
    missingIdLists.Tvdb_Season = []
    missingIdLists.Tmdb_Season = []

    for (const entry of entries) {
        for (const field of TRACK_ID_FIELDS) {
            if (entry[field] !== null && entry[field] !== undefined) {
                entryCounts[field]++
            } else {
                missingCounts[field]++
                missingIdLists[field].push(entry.Id)
            }
        }

        const typeKey = entry.Type && Object.prototype.hasOwnProperty.call(entryCounts.Type, entry.Type)
            ? entry.Type
            : 'Unknown'
        entryCounts.Type[typeKey]++

        if (typeKey === 'Unknown') {
            missingCounts.Type++
            missingIdLists.Type.push(entry.Id)
        }

        if (entry.Type !== 'Movie') {
            if (entry.Tvdb_Season !== null && entry.Tvdb_Season !== undefined) {
                entryCounts.Tvdb_Season++
            } else {
                missingCounts.Tvdb_Season++
                missingIdLists.Tvdb_Season.push(entry.Id)
            }

            if (entry.Tmdb_Season !== null && entry.Tmdb_Season !== undefined) {
                entryCounts.Tmdb_Season++
            } else {
                missingCounts.Tmdb_Season++
                missingIdLists.Tmdb_Season.push(entry.Id)
            }
        }
    }

    const missingsId = {}
    for (const [key, ids] of Object.entries(missingIdLists)) {
        missingsId[key] = compressIdRanges(ids)
    }

    return {
        Entry: entryCounts,
        Missing_Entry: missingCounts,
        Missings_Id: missingsId
    }
}

function sortSeasonMap(seasonObj) {
    if (seasonObj === null || seasonObj === undefined || typeof seasonObj !== 'object') return seasonObj ?? null
    const sorted = {}
    for (const key of Object.keys(seasonObj).sort((a, b) => Number(a) - Number(b))) {
        const range = seasonObj[key]
        sorted[key] = range && typeof range === 'object'
            ? { start: range.start ?? null, end: range.end ?? null }
            : range
    }
    return sorted
}

function canonicalizeEntryForCompare(entry) {
    const base = {
        Anilist_Id: entry.Anilist_Id ?? null,
        MyAnimeList_Id: entry.MyAnimeList_Id ?? null,
        AniDb_Id: entry.AniDb_Id ?? null,
        Kitsu_Id: entry.Kitsu_Id ?? null,
        Tmdb_Id: entry.Tmdb_Id ?? null,
        Tvdb_Id: entry.Tvdb_Id ?? null,
        Imdb_Id: entry.Imdb_Id ?? null,
        Simkl_Id: entry.Simkl_Id ?? null,
        AnimePlanet_Id: entry.AnimePlanet_Id ?? null,
        AniSearch_Id: entry.AniSearch_Id ?? null,
        LiveChart_Id: entry.LiveChart_Id ?? null,
        AnimeNewsNetwork_Id: entry.AnimeNewsNetwork_Id ?? null,
        AnimeCountdown_Id: entry.AnimeCountdown_Id ?? null,
        Type: entry.Type ?? null
    }

    if ('Tvdb_Season' in entry) {
        base.Tvdb_Season = sortSeasonMap(entry.Tvdb_Season)
    }
    if ('Tmdb_Season' in entry) {
        base.Tmdb_Season = sortSeasonMap(entry.Tmdb_Season)
    }

    return base
}

const MATCH_WEIGHTS = [
    ['Anilist_Id', 1000],
    ['MyAnimeList_Id', 1000],
    ['AniDb_Id', 100],
    ['Kitsu_Id', 100],
    ['Simkl_Id', 100],
    ['AniSearch_Id', 100],
    ['LiveChart_Id', 100],
    ['AnimePlanet_Id', 100],
    ['AnimeNewsNetwork_Id', 100],
    ['AnimeCountdown_Id', 100],
    ['Tmdb_Id', 20],
    ['Tvdb_Id', 20],
    ['Imdb_Id', 20]
]

export function reconcileWithExisting(freshEntries, previousEntries) {
    if (!previousEntries || previousEntries.length === 0) {
        return {
            entries: freshEntries,
            changed: freshEntries.length > 0,
            added: freshEntries.length,
            updated: 0,
            removed: 0
        }
    }

    let maxId = 0
    const oldExactBuckets = new Map()
    const oldSignatures = new Array(previousEntries.length)

    for (let i = 0; i < previousEntries.length; i++) {
        const oldEntry = previousEntries[i]
        const numericId = Number(oldEntry.Id)
        if (Number.isInteger(numericId) && numericId > maxId) maxId = numericId

        const sig = JSON.stringify(canonicalizeEntryForCompare(oldEntry))
        oldSignatures[i] = sig
        if (!oldExactBuckets.has(sig)) oldExactBuckets.set(sig, [])
        oldExactBuckets.get(sig).push(i)
    }

    const matchedOldIndices = new Set()
    const matchedFreshToOld = new Map()

    // Stage 1: Exact whole-entry match first (ignoring Id).
    // Guarantees zero false diffs for unchanged entries, even when multiple entries share an ID.
    for (let fIdx = 0; fIdx < freshEntries.length; fIdx++) {
        const freshSig = JSON.stringify(canonicalizeEntryForCompare(freshEntries[fIdx]))
        const bucket = oldExactBuckets.get(freshSig)
        if (!bucket) continue

        while (bucket.length > 0) {
            const candidateOldIdx = bucket.shift()
            if (!matchedOldIndices.has(candidateOldIdx)) {
                matchedOldIndices.add(candidateOldIdx)
                matchedFreshToOld.set(fIdx, { oldIdx: candidateOldIdx, isSame: true })
                break
            }
        }
    }

    // Stage 2: Match remaining changed entries by multi-value ID indexes (preserving permanent Id).
    const unmatchedFreshIndices = []
    for (let fIdx = 0; fIdx < freshEntries.length; fIdx++) {
        if (!matchedFreshToOld.has(fIdx)) unmatchedFreshIndices.push(fIdx)
    }

    if (unmatchedFreshIndices.length > 0 && matchedOldIndices.size < previousEntries.length) {
        const oldMultiIndexes = new Map(MATCH_WEIGHTS.map(([key]) => [key, new Map()]))

        for (let i = 0; i < previousEntries.length; i++) {
            if (matchedOldIndices.has(i)) continue
            const oldEntry = previousEntries[i]
            for (const [key] of MATCH_WEIGHTS) {
                const val = oldEntry[key]
                if (val === null || val === undefined) continue
                const map = oldMultiIndexes.get(key)
                if (!map.has(val)) map.set(val, [])
                map.get(val).push(i)
            }
        }

        const hasIdConflict = (oldEntry, newEntry) => {
            if (newEntry.Anilist_Id !== null && oldEntry.Anilist_Id != null && newEntry.Anilist_Id !== oldEntry.Anilist_Id) {
                return true
            }
            if (newEntry.MyAnimeList_Id !== null && oldEntry.MyAnimeList_Id != null && newEntry.MyAnimeList_Id !== oldEntry.MyAnimeList_Id) {
                return true
            }
            return false
        }

        const candidatePairs = []
        for (const fIdx of unmatchedFreshIndices) {
            const fresh = freshEntries[fIdx]
            const seenOldForFresh = new Set()

            for (const [key] of MATCH_WEIGHTS) {
                const val = fresh[key]
                if (val === null || val === undefined) continue
                const oldList = oldMultiIndexes.get(key).get(val)
                if (!oldList) continue

                for (const oldIdx of oldList) {
                    if (seenOldForFresh.has(oldIdx)) continue
                    seenOldForFresh.add(oldIdx)

                    const oldEntry = previousEntries[oldIdx]
                    if (hasIdConflict(oldEntry, fresh)) continue

                    let score = 0
                    for (const [wKey, weight] of MATCH_WEIGHTS) {
                        if (fresh[wKey] !== null && fresh[wKey] !== undefined && fresh[wKey] === oldEntry[wKey]) {
                            score += weight
                        }
                    }
                    if (fresh.Type !== null && fresh.Type === oldEntry.Type) {
                        score += 5
                    }

                    if (score > 0) {
                        candidatePairs.push({ fIdx, oldIdx, score, oldId: Number(oldEntry.Id) || 0 })
                    }
                }
            }
        }

        candidatePairs.sort((a, b) =>
            b.score - a.score ||
            a.oldId - b.oldId ||
            a.fIdx - b.fIdx
        )

        for (const pair of candidatePairs) {
            if (matchedFreshToOld.has(pair.fIdx) || matchedOldIndices.has(pair.oldIdx)) continue
            matchedFreshToOld.set(pair.fIdx, { oldIdx: pair.oldIdx, isSame: false })
            matchedOldIndices.add(pair.oldIdx)
        }
    }

    const reconciled = []
    let added = 0
    let updated = 0

    for (let fIdx = 0; fIdx < freshEntries.length; fIdx++) {
        const fresh = freshEntries[fIdx]
        const match = matchedFreshToOld.get(fIdx)

        if (match) {
            const oldEntry = previousEntries[match.oldIdx]
            if (match.isSame) {
                reconciled.push(oldEntry)
            } else {
                // Replace the entire entry with fresh data while keeping only its permanent Id
                reconciled.push({ ...fresh, Id: oldEntry.Id })
                updated++
            }
        } else {
            reconciled.push({ ...fresh, Id: ++maxId })
            added++
        }
    }

    const removed = previousEntries.length - matchedOldIndices.size
    reconciled.sort((a, b) => a.Id - b.Id)

    return {
        entries: reconciled,
        changed: added > 0 || updated > 0 || removed > 0,
        added,
        updated,
        removed
    }
}

async function fetchSourceJson(name, url) {
    console.log(`Downloading ${name} from ${url}...`)
    const res = await fetch(url)
    if (!res.ok) {
        throw new Error(`Failed downloading ${name}: HTTP ${res.status}`)
    }
    return await res.json()
}

export async function runMappingsWorker() {
    fs.mkdirSync(DATA_DIR, { recursive: true })

    const [{ previousEntries, cachedTypeIndexes }, previousTracks] = await Promise.all([
        loadExistingMappings(MAPPINGS_PATH),
        loadExistingTracks(TRACKS_PATH)
    ])
    console.log(`Loaded ${previousEntries.length} existing entries for cache & comparison.`)

    const [anibridgeData, fribbData, animeApiData, armData] = await Promise.all([
        fetchSourceJson('AniBridge', SOURCES.anibridge),
        fetchSourceJson('Fribb anime-lists', SOURCES.fribb),
        fetchSourceJson('AnimeAPI', SOURCES.animeapi),
        fetchSourceJson('ARM', SOURCES.arm)
    ])

    const store = new MappingStore()

    console.log('Step 1a: Mapping IDs from Fribb anime-lists (no seasons yet)...')
    processFribbMappings(store, fribbData)
    console.log(`Entries after Fribb IDs: ${store.entries.length}`)

    console.log('Step 1b: Merging IDs from AnimeAPI...')
    processAnimeApiMappings(store, animeApiData)
    console.log(`Entries after AnimeAPI IDs: ${store.entries.length}`)

    console.log('Step 1c: Merging IDs from ARM (AniList & MAL IDs only)...')
    processArmMappings(store, armData)
    console.log(`Entries after ARM IDs: ${store.entries.length}`)

    console.log('Step 2a: Mapping Tvdb_Season / Tmdb_Season from AniBridge (top-to-bottom by top key)...')
    const abSeasonStats = applyAnibridgeSeasons(store.entries, anibridgeData)
    console.log(`Seasons filled from AniBridge: TVDB=${abSeasonStats.tvdbFilled}, TMDB=${abSeasonStats.tmdbFilled}`)

    console.log('Step 2b: Mapping remaining Tvdb_Season / Tmdb_Season offsets from Fribb (top-to-bottom by top key)...')
    const frSeasonStats = applyFribbSeasons(store.entries, fribbData)
    console.log(`Seasons filled from Fribb: TVDB=${frSeasonStats.tvdbFilled}, TMDB=${frSeasonStats.tmdbFilled}`)

    const cacheHits = applyCachedTypes(store.entries, cachedTypeIndexes)
    console.log(`Applied cached formats from mappings.json: ${cacheHits} entries skipped API lookup.`)

    const anilistNeeded = [...new Set(
        store.entries
            .filter(e => e.Type === null && e.Anilist_Id !== null)
            .map(e => e.Anilist_Id)
    )]

    if (anilistNeeded.length > 0) {
        const anilistFormats = await fetchAnilistFormats(anilistNeeded)
        for (const entry of store.entries) {
            if (entry.Type === null && entry.Anilist_Id !== null) {
                const found = anilistFormats.get(entry.Anilist_Id)
                if (found) entry.Type = found
            }
        }
    } else {
        console.log('No AniList format lookups needed.')
    }

    const malNeeded = [...new Set(
        store.entries
            .filter(e => e.Type === null && e.MyAnimeList_Id !== null)
            .map(e => e.MyAnimeList_Id)
    )]

    if (malNeeded.length > 0) {
        const malToken = process.env.MYANIMELIST_TOKEN?.trim()
        const malFormats = await fetchMalFormats(malNeeded, malToken)
        for (const entry of store.entries) {
            if (entry.Type === null && entry.MyAnimeList_Id !== null) {
                const found = malFormats.get(entry.MyAnimeList_Id)
                if (found) entry.Type = found
            }
        }
    } else {
        console.log('No MyAnimeList format lookups needed.')
    }

    const freshEntries = finalizeEntries(store.entries)
    const { entries: finalEntries, changed, added, updated, removed } = reconcileWithExisting(freshEntries, previousEntries)

    const tracks = buildTracksStats(finalEntries)
    const tracksChanged = !fs.existsSync(TRACKS_PATH) ||
        JSON.stringify(tracks) !== JSON.stringify(previousTracks)

    if (changed) {
        const output = [...finalEntries, { lastUpdated: nowUnixSeconds() }]
        fs.writeFileSync(MAPPINGS_PATH, JSON.stringify(output, null, 2))
        console.log(`Saved ${finalEntries.length} mappings to ${MAPPINGS_PATH} (+${added} added, ${updated} replaced, ${removed} removed).`)
    } else {
        console.log('No changes detected in mappings. Skipping write to data/mappings.json.')
    }

    if (tracksChanged) {
        fs.writeFileSync(TRACKS_PATH, JSON.stringify(tracks, null, 2))
        console.log(`Saved tracking report to ${TRACKS_PATH} (Total: ${tracks.Entry.Total}, AniList: ${tracks.Entry.Anilist_Id}).`)
    } else {
        console.log('No changes detected in tracks. Skipping write to data/tracks.json.')
    }

    return {
        changed,
        tracksChanged,
        count: finalEntries.length,
        added,
        updated,
        removed,
        tracks
    }
}
