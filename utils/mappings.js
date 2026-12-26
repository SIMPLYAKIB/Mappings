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
    arm: 'https://raw.githubusercontent.com/kawaiioverflow/arm/refs/heads/master/arm.json',
    kometa: 'https://raw.githubusercontent.com/Kometa-Team/Anime-IDs/master/anime_ids.json',
    bangumiData: 'https://cdn.jsdelivr.net/npm/bangumi-data@0.3/dist/data.json',
    animap: 'https://github.com/cplieger/animap/releases/latest/download/animap.json',
    animeListsXml: 'https://raw.githubusercontent.com/Anime-Lists/anime-lists/master/anime-list-master.xml',
    ongoingSub: 'https://raw.githubusercontent.com/SIMPLYAKIB/AnimeSchedules/refs/heads/main/data/sub.json'
}

const UNIQUE_ID_KEYS = [
    'AniListId',
    'MyAnimeListId',
    'AniDbId',
    'KitsuId',
    'AniSearchId',
    'LiveChartId',
    'AnimePlanetId',
    'AnimeNewsNetworkId',
    'AnimeCountdownId',
    'SimklId',
    'AnnictId',
    'NotifyId',
    'HikkaId',
    'KaizeId',
    'NautiljonId',
    'SilverYashaId',
    'OtakotakuId',
    'LetterboxdId',
    'BangumiId'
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

function parseAnibridgeRangeParts(raw) {
    if (raw === null || raw === undefined) return []
    const str = String(raw).trim()
    if (!str) return []

    const parts = []
    for (const token of str.split(',')) {
        const rangePart = token.split('|')[0].trim()
        if (!rangePart) continue

        if (rangePart.includes('-')) {
            const [startStr, endStr] = rangePart.split('-')
            const start = Number(startStr)
            if (!Number.isInteger(start) || start < 0) continue
            if (endStr === '' || endStr === undefined) {
                parts.push({ start, end: null })
            } else {
                const end = Number(endStr)
                if (Number.isInteger(end) && end >= start) {
                    parts.push({ start, end })
                }
            }
        } else {
            const single = Number(rangePart)
            if (Number.isInteger(single) && single >= 0) {
                parts.push({ start: single, end: single })
            }
        }
    }
    return parts
}

/**
 * Compresses episode mappings ordered by source episode number into sequential
 * `{ Season, Start, End }` segments without collapsing non-contiguous seasons.
 */
export function compressOrderedEpisodePairs(pairs) {
    if (!Array.isArray(pairs) || pairs.length === 0) return null
    const sorted = pairs
        .filter(p =>
            p &&
            Number.isInteger(p.srcEp) &&
            Number.isInteger(p.season) && p.season >= 0 &&
            Number.isInteger(p.episode) && p.episode >= 0
        )
        .sort((a, b) => a.srcEp - b.srcEp)

    if (sorted.length === 0) return null

    const segments = []
    for (const p of sorted) {
        const prev = segments[segments.length - 1]
        if (
            prev &&
            prev.Season === p.season &&
            prev._lastSrc !== null &&
            p.srcEp === prev._lastSrc + 1 &&
            prev.End !== null &&
            p.episode === prev.End + 1
        ) {
            prev.End = p.episode
            prev._lastSrc = p.srcEp
        } else if (prev && prev._lastSrc === p.srcEp) {
            continue
        } else {
            segments.push({ Season: p.season, Start: p.episode, End: p.episode, _lastSrc: p.srcEp })
        }
    }

    return segments.map(({ Season, Start, End }) => ({ Season, Start, End }))
}

function buildOrderedAnibridgeSegments(rawEntries) {
    if (!rawEntries || rawEntries.length === 0) return null
    const expanded = []
    for (const item of rawEntries) {
        const srcParts = parseAnibridgeRangeParts(item.lhs)
        const dstParts = parseAnibridgeRangeParts(item.rhs)
        if (srcParts.length === 0 || dstParts.length === 0) continue

        if (srcParts.length === dstParts.length) {
            for (let i = 0; i < srcParts.length; i++) {
                expanded.push({
                    srcStart: srcParts[i].start,
                    srcEnd: srcParts[i].end,
                    season: item.season,
                    start: dstParts[i].start,
                    end: dstParts[i].end
                })
            }
        } else {
            const srcMin = Math.min(...srcParts.map(p => p.start))
            const srcMax = srcParts.some(p => p.end === null) ? null : Math.max(...srcParts.map(p => p.end))
            const dstMin = Math.min(...dstParts.map(p => p.start))
            const dstMax = dstParts.some(p => p.end === null) ? null : Math.max(...dstParts.map(p => p.end))
            expanded.push({
                srcStart: srcMin,
                srcEnd: srcMax,
                season: item.season,
                start: dstMin,
                end: dstMax
            })
        }
    }

    if (expanded.length === 0) return null
    expanded.sort((a, b) => a.srcStart - b.srcStart || (a.srcEnd ?? Infinity) - (b.srcEnd ?? Infinity))

    const segments = []
    for (const cur of expanded) {
        const prev = segments[segments.length - 1]
        if (
            prev &&
            prev.Season === cur.season &&
            prev._srcEnd !== null &&
            cur.srcStart === prev._srcEnd + 1 &&
            prev.End !== null &&
            cur.start === prev.End + 1
        ) {
            prev.End = cur.end
            prev._srcEnd = cur.srcEnd
        } else {
            segments.push({
                Season: cur.season,
                Start: cur.start,
                End: cur.end,
                _srcEnd: cur.srcEnd
            })
        }
    }

    return segments.map(({ Season, Start, End }) => ({ Season, Start, End }))
}

function parseXmlAttrs(attrString) {
    const attrs = {}
    const re = /([a-zA-Z0-9_:-]+)="([^"]*)"/g
    let m
    while ((m = re.exec(attrString)) !== null) {
        attrs[m[1]] = m[2]
    }
    return attrs
}

function parseXmlInt(value) {
    if (value === undefined || value === null || value === '') return null
    const num = Number(value)
    return Number.isInteger(num) ? num : null
}

function parseXmlSeason(value) {
    if (value === undefined || value === null || value === '') return null
    if (value.toLowerCase() === 'a') return 'a'
    return parseXmlInt(value)
}

function parseXmlPairList(body) {
    const pairs = []
    if (!body) return pairs
    for (const token of body.split(';')) {
        const trimmed = token.trim()
        if (!trimmed) continue
        const [srcStr, dstStr] = trimmed.split('-')
        const src = parseXmlInt(srcStr)
        const dst = parseXmlInt(dstStr)
        if (src !== null && dst !== null) pairs.push({ src, dst })
    }
    return pairs
}

function parseAnimeListsXml(xmlText) {
    const byAnidb = new Map()
    if (!xmlText) return byAnidb
    const animeRe = /<anime\b([^>]*)>([\s\S]*?)<\/anime>/g
    let match

    while ((match = animeRe.exec(xmlText)) !== null) {
        const attrs = parseXmlAttrs(match[1] || '')
        const body = match[2] || ''
        const anidbId = toPositiveInt(attrs.anidbid)
        if (anidbId === null) continue

        const mappingListMatch = body.match(/<mapping-list>([\s\S]*?)<\/mapping-list>/)
        const rules = []
        if (mappingListMatch) {
            const ruleRe = /<mapping\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mapping>)/g
            let rm
            while ((rm = ruleRe.exec(mappingListMatch[1])) !== null) {
                const rAttrs = parseXmlAttrs(rm[1] || '')
                rules.push({
                    anidbSeason: parseXmlInt(rAttrs.anidbseason),
                    tvdbSeason: parseXmlSeason(rAttrs.tvdbseason),
                    tmdbSeason: parseXmlSeason(rAttrs.tmdbseason),
                    start: parseXmlInt(rAttrs.start),
                    end: parseXmlInt(rAttrs.end),
                    offset: parseXmlInt(rAttrs.offset) ?? 0,
                    pairs: parseXmlPairList((rm[2] || '').trim())
                })
            }
        }

        byAnidb.set(anidbId, {
            anidbId,
            tvdbId: toPositiveInt(attrs.tvdbid),
            defaultTvdbSeason: parseXmlSeason(attrs.defaulttvdbseason),
            episodeOffset: parseXmlInt(attrs.episodeoffset) ?? 0,
            tmdbTvId: toPositiveInt(attrs.tmdbtv),
            tmdbSeason: parseXmlSeason(attrs.tmdbseason),
            tmdbOffset: parseXmlInt(attrs.tmdboffset) ?? 0,
            rules
        })
    }

    return byAnidb
}

function resolveXmlRegularEpisode(xmlEntry, target, epNum) {
    if (!xmlEntry) return null
    const seasonField = target === 'tmdb' ? 'tmdbSeason' : 'tvdbSeason'

    for (const rule of xmlEntry.rules) {
        if (rule.anidbSeason !== 1) continue
        const dstSeason = rule[seasonField]
        if (typeof dstSeason !== 'number' || dstSeason < 0) continue
        for (const pair of rule.pairs) {
            if (pair.src === epNum) {
                return pair.dst > 0 ? { season: dstSeason, episode: pair.dst } : null
            }
        }
    }

    for (const rule of xmlEntry.rules) {
        if (rule.anidbSeason !== 1) continue
        const dstSeason = rule[seasonField]
        if (typeof dstSeason !== 'number' || dstSeason < 0 || rule.start === null) continue
        if (epNum >= rule.start && (rule.end === null || epNum <= rule.end)) {
            const ep = epNum + rule.offset
            return ep >= 0 ? { season: dstSeason, episode: ep } : null
        }
    }

    const defaultSeason = target === 'tmdb' ? xmlEntry.tmdbSeason : xmlEntry.defaultTvdbSeason
    const globalOffset = target === 'tmdb' ? xmlEntry.tmdbOffset : xmlEntry.episodeOffset
    if (typeof defaultSeason === 'number' && defaultSeason >= 0) {
        const ep = epNum + globalOffset
        return ep >= 0 ? { season: defaultSeason, episode: ep } : null
    }
    return null
}

function buildOrderedSegmentsFromAnimap(animapEntry, animapAnimeById) {
    if (!animapEntry?.parts?.length) return { tvdbSegments: null, maxRegularEp: 0, tvdbId: null }
    const pairs = []
    let maxRegularEp = 0
    let tvdbId = null

    for (const part of animapEntry.parts) {
        if (part.kind !== 'regular') continue
        const anime = animapAnimeById.get(part.anidb_id)
        if (!anime) continue
        if (tvdbId === null && Number.isInteger(anime.tvdb_id) && anime.tvdb_id > 0) {
            tvdbId = anime.tvdb_id
        }
        const pStart = part.start ?? -Infinity
        const pEnd = part.end ?? Infinity

        for (const block of anime.episodes || []) {
            if (block.kind !== 'regular') continue
            const oStart = Math.max(block.start, pStart)
            const oEnd = Math.min(block.end, pEnd)
            if (oStart > oEnd) continue
            if (oEnd > maxRegularEp) maxRegularEp = oEnd

            const tvdbEntry = Array.isArray(block.tvdb) && block.tvdb.length > 0 ? block.tvdb[0] : null
            if (!tvdbEntry || !Number.isInteger(tvdbEntry.season) || tvdbEntry.season < 0) continue

            for (let srcEp = oStart; srcEp <= oEnd; srcEp++) {
                const blockOffset = srcEp - block.start
                const tvdbEp = tvdbEntry.episode + blockOffset
                if (Number.isInteger(tvdbEp) && tvdbEp >= 0) {
                    pairs.push({ srcEp, season: tvdbEntry.season, episode: tvdbEp })
                }
            }
        }
    }

    return {
        tvdbSegments: compressOrderedEpisodePairs(pairs),
        maxRegularEp,
        tvdbId
    }
}

function buildOrderedSegmentsFromXml(xmlEntry, target, maxEpHint = 0) {
    if (!xmlEntry) return null
    const seasonField = target === 'tmdb' ? 'tmdbSeason' : 'tvdbSeason'
    let maxEp = maxEpHint || 0
    let hasRule = false

    for (const rule of xmlEntry.rules) {
        if (rule.anidbSeason !== 1) continue
        const dstSeason = rule[seasonField]
        if (typeof dstSeason !== 'number' || dstSeason < 0) continue
        hasRule = true
        if (rule.end !== null && rule.end > maxEp) maxEp = rule.end
        if (rule.start !== null && rule.start > maxEp) maxEp = rule.start
        for (const p of rule.pairs) {
            if (p.src > maxEp) maxEp = p.src
        }
    }

    if (maxEp > 0) {
        const pairs = []
        for (let ep = 1; ep <= maxEp; ep++) {
            const resolved = resolveXmlRegularEpisode(xmlEntry, target, ep)
            if (resolved) pairs.push({ srcEp: ep, season: resolved.season, episode: resolved.episode })
        }
        const compressed = compressOrderedEpisodePairs(pairs)
        if (compressed) return compressed
    }

    if (!hasRule) {
        const defaultSeason = target === 'tmdb' ? xmlEntry.tmdbSeason : xmlEntry.defaultTvdbSeason
        const globalOffset = target === 'tmdb' ? xmlEntry.tmdbOffset : xmlEntry.episodeOffset
        if (typeof defaultSeason === 'number' && defaultSeason >= 0) {
            return [{ Season: defaultSeason, Start: Math.max(1, 1 + globalOffset), End: null }]
        }
    }

    return null
}

export function applyOrderedSeasonSegments(entries, animapData, xmlText) {
    const animapByAl = new Map()
    const animapByMal = new Map()
    const animapByAnidb = new Map()
    const animapAnimeById = new Map()

    if (animapData) {
        for (const a of animapData.anime || []) {
            animapAnimeById.set(a.anidb_id, a)
        }
        for (const e of animapData.entries || []) {
            if (e.anilist_id) animapByAl.set(e.anilist_id, e)
            for (const malId of e.ids?.mal || []) {
                if (!animapByMal.has(malId)) animapByMal.set(malId, e)
            }
            for (const adbId of e.ids?.anidb || []) {
                if (!animapByAnidb.has(adbId)) animapByAnidb.set(adbId, e)
            }
        }
    }

    const xmlByAnidb = parseAnimeListsXml(xmlText)
    let tvdbFromAnimap = 0
    let tvdbFromXml = 0
    let tmdbFromXml = 0

    for (const entry of entries) {
        if (entry.Type === 'Movie') continue

        const animapEntry =
            (entry.AniListId && animapByAl.get(entry.AniListId)) ||
            (entry.MyAnimeListId && animapByMal.get(entry.MyAnimeListId)) ||
            (entry.AniDbId && animapByAnidb.get(entry.AniDbId)) ||
            null

        const xmlEntry = entry.AniDbId ? xmlByAnidb.get(entry.AniDbId) : null
        let maxRegularEp = 0
        let tvdbSetByAnimap = false

        if (animapEntry) {
            const { tvdbSegments, maxRegularEp: animapMax, tvdbId } = buildOrderedSegmentsFromAnimap(animapEntry, animapAnimeById)
            maxRegularEp = animapMax
            const tvdbCompatible = !entry.TvdbId || !tvdbId || entry.TvdbId === tvdbId
            if (tvdbSegments && tvdbCompatible) {
                entry.TvdbSeason = tvdbSegments
                tvdbFromAnimap++
                tvdbSetByAnimap = true
            }
        }

        if (xmlEntry) {
            const currentTvdb = entry._meta?.tvdbShowId ?? entry.TvdbId
            const xmlTvdbCompatible = !currentTvdb || !xmlEntry.tvdbId || currentTvdb === xmlEntry.tvdbId
            if (xmlTvdbCompatible && !tvdbSetByAnimap) {
                const xmlTvdbSegments = buildOrderedSegmentsFromXml(xmlEntry, 'tvdb', maxRegularEp)
                if (xmlTvdbSegments) {
                    entry.TvdbSeason = xmlTvdbSegments
                    tvdbFromXml++
                }
            }

            const currentTmdb = entry._meta?.tmdbShowId ?? entry.TmdbId
            const xmlTmdbCompatible = !currentTmdb || !xmlEntry.tmdbTvId || currentTmdb === xmlEntry.tmdbTvId
            if (xmlTmdbCompatible && xmlEntry.tmdbTvId) {
                const xmlTmdbSegments = buildOrderedSegmentsFromXml(xmlEntry, 'tmdb', maxRegularEp)
                if (xmlTmdbSegments) {
                    entry.TmdbSeason = xmlTmdbSegments
                    tmdbFromXml++
                }
            }
        }
    }

    console.log(`Ordered season segments updated: TVDB=${tvdbFromAnimap} (animap) + ${tvdbFromXml} (XML), TMDB=${tmdbFromXml} (XML).`)
}

export function collectOngoingAnilistIds(subList) {
    const ongoingIds = new Set()
    if (!Array.isArray(subList)) return ongoingIds
    for (const item of subList) {
        const alId = toPositiveInt(item?.id)
        if (alId !== null) ongoingIds.add(alId)
    }
    return ongoingIds
}

export function applyOngoingOpenEnds(entries, ongoingAnilistIds) {
    if (!ongoingAnilistIds || ongoingAnilistIds.size === 0) return { matched: 0, tvdbUpdated: 0, tmdbUpdated: 0 }
    let matched = 0
    let tvdbUpdated = 0
    let tmdbUpdated = 0

    for (const entry of entries) {
        if (entry.Type === 'Movie') continue
        const alId = toPositiveInt(entry.AniListId)
        if (alId === null || !ongoingAnilistIds.has(alId)) continue
        matched++

        if (Array.isArray(entry.TvdbSeason) && entry.TvdbSeason.length > 0) {
            const lastIdx = entry.TvdbSeason.length - 1
            if (entry.TvdbSeason[lastIdx].End !== null) {
                entry.TvdbSeason = [
                    ...entry.TvdbSeason.slice(0, lastIdx),
                    { ...entry.TvdbSeason[lastIdx], End: null }
                ]
                tvdbUpdated++
            }
        }

        if (Array.isArray(entry.TmdbSeason) && entry.TmdbSeason.length > 0) {
            const lastIdx = entry.TmdbSeason.length - 1
            if (entry.TmdbSeason[lastIdx].End !== null) {
                entry.TmdbSeason = [
                    ...entry.TmdbSeason.slice(0, lastIdx),
                    { ...entry.TmdbSeason[lastIdx], End: null }
                ]
                tmdbUpdated++
            }
        }
    }

    console.log(`Ongoing schedules matched (AniList ID only): ${matched} entries (TVDB End->null: ${tvdbUpdated}, TMDB End->null: ${tmdbUpdated}).`)
    return { matched, tvdbUpdated, tmdbUpdated }
}

function createEmptyRecord() {
    return {
        AniListId: null,
        MyAnimeListId: null,
        AniDbId: null,
        KitsuId: null,
        TmdbId: null,
        TvdbId: null,
        ImdbId: null,
        SimklId: null,
        AnimePlanetId: null,
        AniSearchId: null,
        LiveChartId: null,
        AnimeNewsNetworkId: null,
        AnimeCountdownId: null,
        AnnictId: null,
        TraktId: null,
        ShoboiId: null,
        NotifyId: null,
        HikkaId: null,
        KaizeId: null,
        NautiljonId: null,
        SilverYashaId: null,
        OtakotakuId: null,
        LetterboxdId: null,
        BangumiId: null,
        Type: null,
        TvdbSeason: null,
        TmdbSeason: null,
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
        if (candidate.AniListId !== null && existing.AniListId !== null && candidate.AniListId !== existing.AniListId) {
            return true
        }
        if (candidate.MyAnimeListId !== null && existing.MyAnimeListId !== null && candidate.MyAnimeListId !== existing.MyAnimeListId) {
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
            'AniListId',
            'MyAnimeListId',
            'AniDbId',
            'KitsuId',
            'TmdbId',
            'TvdbId',
            'ImdbId',
            'SimklId',
            'AnimePlanetId',
            'AniSearchId',
            'LiveChartId',
            'AnimeNewsNetworkId',
            'AnimeCountdownId',
            'AnnictId',
            'TraktId',
            'ShoboiId',
            'NotifyId',
            'HikkaId',
            'KaizeId',
            'NautiljonId',
            'SilverYashaId',
            'OtakotakuId',
            'LetterboxdId',
            'BangumiId',
            'Type'
        ]

        for (const field of scalarFields) {
            if (target[field] === null && candidate[field] !== null && candidate[field] !== undefined) {
                target[field] = candidate[field]
            }
        }

        if (target.TvdbSeason === null && candidate.TvdbSeason !== null && candidate.TvdbSeason !== undefined) {
            target.TvdbSeason = candidate.TvdbSeason
        }
        if (target.TmdbSeason === null && candidate.TmdbSeason !== null && candidate.TmdbSeason !== undefined) {
            target.TmdbSeason = candidate.TmdbSeason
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

    /**
     * Merges stranded conflict-free records that share any ID in UNIQUE_ID_KEYS
     * (e.g. a row bridged via KitsuId, AniDbId, HikkaId, etc. in a later source).
     */
    consolidate() {
        const countFields = rec => {
            let score = 0
            for (const key of Object.keys(rec)) {
                if (key === '_meta') continue
                if (rec[key] !== null && rec[key] !== undefined) score++
            }
            return score
        }

        const mergeInto = (keep, drop) => {
            for (const field of Object.keys(keep)) {
                if (field === '_meta') continue
                if (keep[field] === null && drop[field] !== null && drop[field] !== undefined) {
                    keep[field] = drop[field]
                }
            }
            if (drop._meta) {
                for (const mk of ['tmdbShowId', 'tmdbMovieId', 'tvdbShowId', 'tvdbMovieId']) {
                    if (keep._meta[mk] === null && drop._meta[mk] !== null && drop._meta[mk] !== undefined) {
                        keep._meta[mk] = drop._meta[mk]
                    }
                }
            }
        }

        const removed = new Set()
        let mergedCount = 0
        let passMerged = true

        while (passMerged) {
            passMerged = false
            const indicesByKeyVal = new Map(UNIQUE_ID_KEYS.map(k => [k, new Map()]))
            const addIdx = (rec, idx) => {
                for (const key of UNIQUE_ID_KEYS) {
                    const val = rec[key]
                    if (val === null || val === undefined) continue
                    const map = indicesByKeyVal.get(key)
                    let list = map.get(val)
                    if (!list) {
                        list = []
                        map.set(val, list)
                    }
                    if (!list.includes(idx)) list.push(idx)
                }
            }

            for (let i = 0; i < this.entries.length; i++) {
                if (removed.has(i)) continue
                const rec = this.entries[i]
                let targetIdx = null

                for (const key of UNIQUE_ID_KEYS) {
                    const val = rec[key]
                    if (val === null || val === undefined) continue
                    const existingList = indicesByKeyVal.get(key).get(val)
                    if (!existingList) continue
                    for (const existingIdx of existingList) {
                        if (existingIdx !== i && !removed.has(existingIdx) && !this.hasConflict(this.entries[existingIdx], rec)) {
                            targetIdx = existingIdx
                            break
                        }
                    }
                    if (targetIdx !== null) break
                }

                if (targetIdx !== null) {
                    const a = this.entries[targetIdx]
                    const b = rec
                    if (countFields(b) > countFields(a)) {
                        mergeInto(b, a)
                        removed.add(targetIdx)
                        addIdx(b, i)
                    } else {
                        mergeInto(a, b)
                        removed.add(i)
                        addIdx(a, targetIdx)
                    }
                    mergedCount++
                    passMerged = true
                    continue
                }

                addIdx(rec, i)
            }
        }

        if (mergedCount > 0) {
            this.entries = this.entries.filter((_, idx) => !removed.has(idx))
            this.indexes = new Map(UNIQUE_ID_KEYS.map(key => [key, new Map()]))
            for (const rec of this.entries) {
                this.indexRecord(rec)
            }
        }

        return mergedCount
    }
}

function parseAnibridgeEntry(topKey, subMap) {
    const candidate = createEmptyRecord()
    const tmdbRangeEntries = []
    const tvdbRangeEntries = []

    const applyKey = (keyStr, rangeObj = null) => {
        const parts = keyStr.split(':')
        const prefix = parts[0]

        if (prefix === 'anilist') {
            if (candidate.AniListId === null) candidate.AniListId = toPositiveInt(parts[1])
        } else if (prefix === 'mal') {
            if (candidate.MyAnimeListId === null) candidate.MyAnimeListId = toPositiveInt(parts[1])
        } else if (prefix === 'anidb') {
            // Prioritize :R over :S/:O if multiple exist
            const id = toPositiveInt(parts[1])
            const kind = parts[2]
            if (id !== null && (candidate.AniDbId === null || kind === 'R')) {
                candidate.AniDbId = id
            }
        } else if (prefix === 'imdb_movie') {
            if (candidate.ImdbId === null) candidate.ImdbId = toNonEmptyString(parts[1])
        } else if (prefix === 'tmdb_movie') {
            const id = toPositiveInt(parts[1])
            if (id !== null && candidate._meta.tmdbMovieId === null) {
                candidate._meta.tmdbMovieId = id
            }
        } else if (prefix === 'tvdb_movie') {
            const id = toPositiveInt(parts[1])
            if (id !== null && candidate._meta.tvdbMovieId === null) {
                candidate._meta.tvdbMovieId = id
            }
        } else if (prefix === 'tmdb_show') {
            const showId = toPositiveInt(parts[1])
            const seasonMatch = parts[2]?.match(/^s(\d+)$/i)
            if (showId !== null) {
                if (candidate._meta.tmdbShowId === null) candidate._meta.tmdbShowId = showId
                if (seasonMatch && showId === candidate._meta.tmdbShowId && rangeObj && typeof rangeObj === 'object') {
                    const season = Number(seasonMatch[1])
                    for (const [lhs, rhs] of Object.entries(rangeObj)) {
                        tmdbRangeEntries.push({ season, lhs, rhs })
                    }
                }
            }
        } else if (prefix === 'tvdb_show') {
            const showId = toPositiveInt(parts[1])
            const seasonMatch = parts[2]?.match(/^s(\d+)$/i)
            if (showId !== null) {
                if (candidate._meta.tvdbShowId === null) candidate._meta.tvdbShowId = showId
                if (seasonMatch && showId === candidate._meta.tvdbShowId && rangeObj && typeof rangeObj === 'object') {
                    const season = Number(seasonMatch[1])
                    for (const [lhs, rhs] of Object.entries(rangeObj)) {
                        tvdbRangeEntries.push({ season, lhs, rhs })
                    }
                }
            }
        }
    }

    applyKey(topKey, null)
    if (subMap && typeof subMap === 'object') {
        const subEntries = Object.entries(subMap).sort(([a], [b]) => a.localeCompare(b))
        for (const [subKey, rangeObj] of subEntries) {
            applyKey(subKey, rangeObj)
        }
    }

    candidate.TmdbSeason = buildOrderedAnibridgeSegments(tmdbRangeEntries)
    candidate.TvdbSeason = buildOrderedAnibridgeSegments(tvdbRangeEntries)
    candidate.TmdbId = candidate._meta.tmdbShowId ?? candidate._meta.tmdbMovieId
    candidate.TvdbId = candidate._meta.tvdbShowId ?? candidate._meta.tvdbMovieId

    return candidate
}

export function processAnibridgeMappings(store, anibridgeData) {
    const keys = Object.keys(anibridgeData).filter(k => k !== '$meta')

    // 1. Primary pass: anilist:* entries
    for (const key of keys) {
        if (!key.startsWith('anilist:')) continue
        const candidate = parseAnibridgeEntry(key, anibridgeData[key])
        store.merge(candidate)
    }

    // 2. Secondary pass: mal:* entries
    for (const key of keys) {
        if (!key.startsWith('mal:')) continue
        const candidate = parseAnibridgeEntry(key, anibridgeData[key])
        store.merge(candidate)
    }

    // 3. Tertiary pass: anidb:* entries (:R before :S/:O)
    const anidbKeys = keys
        .filter(k => k.startsWith('anidb:'))
        .sort((a, b) => {
            const aIsR = a.endsWith(':R') ? 0 : 1
            const bIsR = b.endsWith(':R') ? 0 : 1
            return aIsR - bIsR
        })

    for (const key of anidbKeys) {
        const candidate = parseAnibridgeEntry(key, anibridgeData[key])
        // Only merge/create if it has anilist or mal, or its AniDbId is not yet claimed
        if (candidate.AniListId !== null || candidate.MyAnimeListId !== null) {
            store.merge(candidate)
        } else if (candidate.AniDbId !== null && !store.indexes.get('AniDbId').has(candidate.AniDbId)) {
            store.merge(candidate)
        }
    }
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
                resultByIndex.set(x.index, [{ Season: x.season, Start: null, End: null }])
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
            resultByIndex.set(current.index, [{ Season: current.season, Start: start, End: end }])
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

export function processFribbMappings(store, fribbList) {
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

    for (let i = 0; i < fribbList.length; i++) {
        const item = fribbList[i]
        const candidate = createEmptyRecord()
        candidate.AniListId = toPositiveInt(item.anilist_id)
        candidate.MyAnimeListId = toPositiveInt(item.mal_id)
        candidate.AniDbId = toPositiveInt(item.anidb_id)
        candidate.KitsuId = toPositiveInt(item.kitsu_id)
        candidate.TmdbId = extractFribbTmdbId(item)
        candidate.TvdbId = toPositiveInt(item.tvdb_id)
        candidate.ImdbId = extractFribbImdbId(item)
        candidate.SimklId = toPositiveInt(item.simkl_id)
        candidate.AnimePlanetId = toNonEmptyString(item['anime-planet_id'])
        candidate.AniSearchId = toPositiveInt(item.anisearch_id)
        candidate.LiveChartId = toPositiveInt(item.livechart_id)
        candidate.AnimeNewsNetworkId = toPositiveInt(item.animenewsnetwork_id)
        candidate.AnimeCountdownId = toPositiveInt(item.animecountdown_id)
        candidate.Type = normalizeType(item.type)
        candidate.TvdbSeason = tvdbSeasonByIndex.get(i) ?? null
        candidate.TmdbSeason = tmdbSeasonByIndex.get(i) ?? null

        if (item.themoviedb_id?.movie !== undefined) {
            candidate._meta.tmdbMovieId = candidate.TmdbId
        } else if (item.themoviedb_id?.tv !== undefined) {
            candidate._meta.tmdbShowId = candidate.TmdbId
        }

        const hasAnyId = UNIQUE_ID_KEYS.some(k => candidate[k] !== null) ||
            candidate.TmdbId !== null || candidate.TvdbId !== null || candidate.ImdbId !== null
        if (!hasAnyId) continue

        store.merge(candidate)
    }
}

export function processAnimeApiMappings(store, apiList) {
    for (const item of apiList) {
        const candidate = createEmptyRecord()
        candidate.AniListId = toPositiveInt(item.anilist)
        candidate.MyAnimeListId = toPositiveInt(item.myanimelist)
        candidate.AniDbId = toPositiveInt(item.anidb)
        candidate.KitsuId = toPositiveInt(item.kitsu)
        candidate.TmdbId = toPositiveInt(item.themoviedb)
        candidate.TvdbId = toPositiveInt(item.thetvdb)
        candidate.ImdbId = toNonEmptyString(item.imdb)
        candidate.SimklId = toPositiveInt(item.simkl)
        candidate.AnimePlanetId = toNonEmptyString(item.animeplanet)
        candidate.AniSearchId = toPositiveInt(item.anisearch)
        candidate.LiveChartId = toPositiveInt(item.livechart)
        candidate.AnimeNewsNetworkId = toPositiveInt(item.animenewsnetwork)
        candidate.AnnictId = toPositiveInt(item.annict)
        candidate.TraktId = toPositiveInt(item.trakt)
        candidate.ShoboiId = toPositiveInt(item.shoboi)
        candidate.NotifyId = toNonEmptyString(item.notify)
        candidate.HikkaId = toNonEmptyString(item.hikka)
        candidate.KaizeId = toPositiveInt(item.kaize_id)
        candidate.NautiljonId = toPositiveInt(item.nautiljon_id)
        candidate.SilverYashaId = toPositiveInt(item.silveryasha)
        candidate.OtakotakuId = toPositiveInt(item.otakotaku)
        candidate.LetterboxdId = toPositiveInt(item.letterboxd_uid)

        if (item.themoviedb_type === 'movie') {
            candidate._meta.tmdbMovieId = candidate.TmdbId
        } else if (item.themoviedb_type === 'tv') {
            candidate._meta.tmdbShowId = candidate.TmdbId
        }

        const hasAnyId = UNIQUE_ID_KEYS.some(k => candidate[k] !== null) ||
            candidate.TmdbId !== null || candidate.TvdbId !== null || candidate.ImdbId !== null ||
            candidate.TraktId !== null || candidate.ShoboiId !== null
        if (!hasAnyId) continue

        store.merge(candidate)
    }
}

export function processArmMappings(store, armList) {
    if (!Array.isArray(armList)) return

    for (const item of armList) {
        const candidate = createEmptyRecord()
        candidate.AniListId = toPositiveInt(item.anilist_id)
        candidate.MyAnimeListId = toPositiveInt(item.mal_id)
        candidate.AnnictId = toPositiveInt(item.annict_id)
        candidate.ShoboiId = toPositiveInt(item.syobocal_tid)

        if (candidate.AniListId === null && candidate.MyAnimeListId === null) continue

        store.merge(candidate, { matchKeys: ['AniListId', 'MyAnimeListId'] })
    }
}

export function processKometaMappings(store, kometaData) {
    if (!kometaData || typeof kometaData !== 'object') return

    for (const [anidbStr, item] of Object.entries(kometaData)) {
        if (!item || typeof item !== 'object') continue
        const candidate = createEmptyRecord()
        candidate.AniDbId = toPositiveInt(anidbStr)
        candidate.AniListId = toPositiveInt(item.anilist_id)
        candidate.MyAnimeListId = toPositiveInt(item.mal_id)
        candidate.TvdbId = toPositiveInt(item.tvdb_id)
        candidate.ImdbId = toNonEmptyString(item.imdb_id)

        if (candidate.AniDbId === null && candidate.AniListId === null && candidate.MyAnimeListId === null) continue

        store.merge(candidate, {
            matchKeys: ['AniListId', 'MyAnimeListId', 'AniDbId'],
            createIfMissing: false
        })
    }
}

export function processBangumiDataMappings(store, bangumiData) {
    const items = Array.isArray(bangumiData?.items) ? bangumiData.items : null
    if (!items) return

    for (const item of items) {
        if (!item || !Array.isArray(item.sites)) continue
        const candidate = createEmptyRecord()
        for (const siteEntry of item.sites) {
            if (!siteEntry || !siteEntry.site) continue
            if (siteEntry.site === 'bangumi') {
                candidate.BangumiId = toPositiveInt(siteEntry.id)
            } else if (siteEntry.site === 'aniList') {
                candidate.AniListId = toPositiveInt(siteEntry.id)
            } else if (siteEntry.site === 'mal') {
                candidate.MyAnimeListId = toPositiveInt(siteEntry.id)
            } else if (siteEntry.site === 'anidb') {
                candidate.AniDbId = toPositiveInt(siteEntry.id)
            } else if (siteEntry.site === 'tmdb' && typeof siteEntry.id === 'string') {
                const match = siteEntry.id.match(/^(tv|movie)\/(\d+)$/)
                if (match) {
                    const num = toPositiveInt(match[2])
                    if (num !== null) {
                        candidate.TmdbId = num
                        if (match[1] === 'tv') candidate._meta.tmdbShowId = num
                        else candidate._meta.tmdbMovieId = num
                    }
                }
            }
        }

        if (
            candidate.AniListId === null &&
            candidate.MyAnimeListId === null &&
            candidate.AniDbId === null &&
            candidate.BangumiId === null
        ) continue

        store.merge(candidate, {
            matchKeys: ['AniListId', 'MyAnimeListId', 'AniDbId', 'BangumiId'],
            createIfMissing: false
        })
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

    const previousEntries = raw.filter(item => item && typeof item === 'object' && !('LastUpdated' in item))
    const cachedTypeIndexes = new Map(UNIQUE_ID_KEYS.map(key => [key, new Map()]))

    for (const entry of previousEntries) {
        const normalizedType = normalizeType(entry.Type)
        if (!normalizedType) continue
        const cachedItem = {
            type: normalizedType,
            al: entry.AniListId ?? null,
            mal: entry.MyAnimeListId ?? null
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
                if (entry.AniListId !== null && c.al !== null && entry.AniListId !== c.al) return false
                if (entry.MyAnimeListId !== null && c.mal !== null && entry.MyAnimeListId !== c.mal) return false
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
            ? (entry._meta.tmdbMovieId ?? entry.TmdbId ?? entry._meta.tmdbShowId ?? null)
            : (entry._meta.tmdbShowId ?? entry.TmdbId ?? entry._meta.tmdbMovieId ?? null)

        const tvdbId = isMovie
            ? (entry._meta.tvdbMovieId ?? entry.TvdbId ?? entry._meta.tvdbShowId ?? null)
            : (entry._meta.tvdbShowId ?? entry.TvdbId ?? entry._meta.tvdbMovieId ?? null)

        const out = {
            Id: 0,
            AniListId: entry.AniListId,
            MyAnimeListId: entry.MyAnimeListId,
            AniDbId: entry.AniDbId,
            KitsuId: entry.KitsuId,
            TmdbId: tmdbId,
            TvdbId: tvdbId,
            ImdbId: entry.ImdbId,
            SimklId: entry.SimklId,
            AnimePlanetId: entry.AnimePlanetId,
            AniSearchId: entry.AniSearchId,
            LiveChartId: entry.LiveChartId,
            AnimeNewsNetworkId: entry.AnimeNewsNetworkId,
            AnimeCountdownId: entry.AnimeCountdownId,
            AnnictId: entry.AnnictId,
            TraktId: entry.TraktId,
            ShoboiId: entry.ShoboiId,
            NotifyId: entry.NotifyId,
            HikkaId: entry.HikkaId,
            KaizeId: entry.KaizeId,
            NautiljonId: entry.NautiljonId,
            SilverYashaId: entry.SilverYashaId,
            OtakotakuId: entry.OtakotakuId,
            LetterboxdId: entry.LetterboxdId,
            BangumiId: entry.BangumiId,
            Type: type
        }

        if (!isMovie) {
            out.TvdbSeason = Array.isArray(entry.TvdbSeason) && entry.TvdbSeason.length > 0 ? entry.TvdbSeason : null
            out.TmdbSeason = Array.isArray(entry.TmdbSeason) && entry.TmdbSeason.length > 0 ? entry.TmdbSeason : null
        }

        return out
    })

    const numCmp = (a, b) => {
        const av = a ?? Infinity
        const bv = b ?? Infinity
        return av - bv
    }

    cleaned.sort((a, b) =>
        numCmp(a.AniListId, b.AniListId) ||
        numCmp(a.MyAnimeListId, b.MyAnimeListId) ||
        numCmp(a.AniDbId, b.AniDbId) ||
        numCmp(a.KitsuId, b.KitsuId) ||
        numCmp(a.TmdbId, b.TmdbId) ||
        numCmp(a.TvdbId, b.TvdbId) ||
        numCmp(a.SimklId, b.SimklId) ||
        numCmp(a.AniSearchId, b.AniSearchId) ||
        numCmp(a.LiveChartId, b.LiveChartId) ||
        numCmp(a.AnimeNewsNetworkId, b.AnimeNewsNetworkId) ||
        numCmp(a.AnimeCountdownId, b.AnimeCountdownId) ||
        numCmp(a.AnnictId, b.AnnictId) ||
        numCmp(a.TraktId, b.TraktId) ||
        numCmp(a.ShoboiId, b.ShoboiId) ||
        numCmp(a.KaizeId, b.KaizeId) ||
        numCmp(a.NautiljonId, b.NautiljonId) ||
        numCmp(a.SilverYashaId, b.SilverYashaId) ||
        numCmp(a.OtakotakuId, b.OtakotakuId) ||
        numCmp(a.LetterboxdId, b.LetterboxdId) ||
        numCmp(a.BangumiId, b.BangumiId) ||
        (a.AnimePlanetId ?? '').localeCompare(b.AnimePlanetId ?? '') ||
        (a.NotifyId ?? '').localeCompare(b.NotifyId ?? '') ||
        (a.HikkaId ?? '').localeCompare(b.HikkaId ?? '') ||
        (a.ImdbId ?? '').localeCompare(b.ImdbId ?? '')
    )

    for (let i = 0; i < cleaned.length; i++) {
        cleaned[i].Id = i + 1
    }

    return cleaned
}

const TRACK_ID_FIELDS = [
    'AniListId',
    'MyAnimeListId',
    'AniDbId',
    'KitsuId',
    'TmdbId',
    'TvdbId',
    'ImdbId',
    'SimklId',
    'AnimePlanetId',
    'AniSearchId',
    'LiveChartId',
    'AnimeNewsNetworkId',
    'AnimeCountdownId',
    'AnnictId',
    'TraktId',
    'ShoboiId',
    'NotifyId',
    'HikkaId',
    'KaizeId',
    'NautiljonId',
    'SilverYashaId',
    'OtakotakuId',
    'LetterboxdId',
    'BangumiId'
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

    entryCounts.TvdbSeason = 0
    entryCounts.TmdbSeason = 0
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
    missingCounts.TvdbSeason = 0
    missingCounts.TmdbSeason = 0

    missingIdLists.Type = []
    missingIdLists.TvdbSeason = []
    missingIdLists.TmdbSeason = []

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
            if (entry.TvdbSeason !== null && entry.TvdbSeason !== undefined) {
                entryCounts.TvdbSeason++
            } else {
                missingCounts.TvdbSeason++
                missingIdLists.TvdbSeason.push(entry.Id)
            }

            if (entry.TmdbSeason !== null && entry.TmdbSeason !== undefined) {
                entryCounts.TmdbSeason++
            } else {
                missingCounts.TmdbSeason++
                missingIdLists.TmdbSeason.push(entry.Id)
            }
        }
    }

    const missingsId = {}
    for (const [key, ids] of Object.entries(missingIdLists)) {
        missingsId[key] = compressIdRanges(ids)
    }

    return {
        Entry: entryCounts,
        MissingEntry: missingCounts,
        MissingsId: missingsId
    }
}

function sortSeasonMap(seasonVal) {
    if (seasonVal === null || seasonVal === undefined) return null
    if (Array.isArray(seasonVal)) {
        return seasonVal.map(seg => ({
            Season: seg.Season ?? null,
            Start: seg.Start ?? null,
            End: seg.End ?? null
        }))
    }
    if (typeof seasonVal !== 'object') return seasonVal
    const sorted = {}
    for (const key of Object.keys(seasonVal).sort((a, b) => Number(a) - Number(b))) {
        const range = seasonVal[key]
        sorted[key] = range && typeof range === 'object'
            ? { Start: range.Start ?? null, End: range.End ?? null }
            : range
    }
    return sorted
}

function canonicalizeEntryForCompare(entry) {
    const base = {
        AniListId: entry.AniListId ?? null,
        MyAnimeListId: entry.MyAnimeListId ?? null,
        AniDbId: entry.AniDbId ?? null,
        KitsuId: entry.KitsuId ?? null,
        TmdbId: entry.TmdbId ?? null,
        TvdbId: entry.TvdbId ?? null,
        ImdbId: entry.ImdbId ?? null,
        SimklId: entry.SimklId ?? null,
        AnimePlanetId: entry.AnimePlanetId ?? null,
        AniSearchId: entry.AniSearchId ?? null,
        LiveChartId: entry.LiveChartId ?? null,
        AnimeNewsNetworkId: entry.AnimeNewsNetworkId ?? null,
        AnimeCountdownId: entry.AnimeCountdownId ?? null,
        AnnictId: entry.AnnictId ?? null,
        TraktId: entry.TraktId ?? null,
        ShoboiId: entry.ShoboiId ?? null,
        NotifyId: entry.NotifyId ?? null,
        HikkaId: entry.HikkaId ?? null,
        KaizeId: entry.KaizeId ?? null,
        NautiljonId: entry.NautiljonId ?? null,
        SilverYashaId: entry.SilverYashaId ?? null,
        OtakotakuId: entry.OtakotakuId ?? null,
        LetterboxdId: entry.LetterboxdId ?? null,
        BangumiId: entry.BangumiId ?? null,
        Type: entry.Type ?? null
    }

    if ('TvdbSeason' in entry) {
        base.TvdbSeason = sortSeasonMap(entry.TvdbSeason)
    }
    if ('TmdbSeason' in entry) {
        base.TmdbSeason = sortSeasonMap(entry.TmdbSeason)
    }

    return base
}

const MATCH_WEIGHTS = [
    ['AniListId', 1000],
    ['MyAnimeListId', 1000],
    ['AniDbId', 100],
    ['KitsuId', 100],
    ['SimklId', 100],
    ['AniSearchId', 100],
    ['LiveChartId', 100],
    ['AnimePlanetId', 100],
    ['AnimeNewsNetworkId', 100],
    ['AnimeCountdownId', 100],
    ['AnnictId', 100],
    ['NotifyId', 100],
    ['HikkaId', 100],
    ['KaizeId', 100],
    ['NautiljonId', 100],
    ['SilverYashaId', 100],
    ['OtakotakuId', 100],
    ['LetterboxdId', 100],
    ['BangumiId', 100],
    ['TmdbId', 20],
    ['TvdbId', 20],
    ['ImdbId', 20],
    ['TraktId', 20],
    ['ShoboiId', 20]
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
            if (newEntry.AniListId !== null && oldEntry.AniListId != null && newEntry.AniListId !== oldEntry.AniListId) {
                return true
            }
            if (newEntry.MyAnimeListId !== null && oldEntry.MyAnimeListId != null && newEntry.MyAnimeListId !== oldEntry.MyAnimeListId) {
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

    const [anibridgeData, fribbData, animeApiData, armData, kometaData, bangumiData, animapData, xmlText, ongoingSubData] = await Promise.all([
        fetchSourceJson('AniBridge', SOURCES.anibridge),
        fetchSourceJson('Fribb anime-lists', SOURCES.fribb),
        fetchSourceJson('AnimeAPI', SOURCES.animeapi),
        fetchSourceJson('ARM', SOURCES.arm),
        fetchSourceJson('Kometa Anime-IDs', SOURCES.kometa).catch(err => {
            console.warn(`Kometa Anime-IDs unavailable (${err.message}); skipping Kometa backfill.`)
            return null
        }),
        fetchSourceJson('bangumi-data', SOURCES.bangumiData).catch(err => {
            console.warn(`bangumi-data unavailable (${err.message}); skipping Bangumi backfill.`)
            return null
        }),
        fetchSourceJson('animap', SOURCES.animap).catch(err => {
            console.warn(`animap unavailable (${err.message}); falling back to AniBridge/Fribb season order.`)
            return null
        }),
        fetch(SOURCES.animeListsXml)
            .then(res => (res.ok ? res.text() : null))
            .catch(err => {
                console.warn(`Anime-Lists XML unavailable (${err.message}); falling back to AniBridge/Fribb season order.`)
                return null
            }),
        fetchSourceJson('AnimeSchedules ongoing sub', SOURCES.ongoingSub).catch(err => {
            console.warn(`AnimeSchedules sub.json unavailable (${err.message}); skipping ongoing sub check.`)
            return null
        })
    ])

    const store = new MappingStore()

    console.log('Step 1: Processing AniBridge mappings...')
    processAnibridgeMappings(store, anibridgeData)
    console.log(`Entries after AniBridge: ${store.entries.length}`)

    console.log('Step 2: Merging Fribb anime-lists...')
    processFribbMappings(store, fribbData)
    console.log(`Entries after Fribb: ${store.entries.length}`)

    console.log('Step 3: Merging AnimeAPI...')
    processAnimeApiMappings(store, animeApiData)
    console.log(`Entries after AnimeAPI: ${store.entries.length}`)

    console.log('Step 4: Merging ARM (AniList & MAL IDs only)...')
    processArmMappings(store, armData)
    console.log(`Entries after ARM: ${store.entries.length}`)

    console.log('Step 4b: Merging Kometa Anime-IDs (filling missing existing IDs only)...')
    processKometaMappings(store, kometaData)

    console.log('Step 4c: Merging bangumi-data (BangumiId & missing existing IDs only)...')
    processBangumiDataMappings(store, bangumiData)

    const mergedExtras = store.consolidate()
    console.log(`Consolidated ${mergedExtras} conflict-free duplicate rows across all unique IDs. Total entries: ${store.entries.length}`)

    const cacheHits = applyCachedTypes(store.entries, cachedTypeIndexes)
    console.log(`Applied cached formats from mappings.json: ${cacheHits} entries skipped API lookup.`)

    const anilistNeeded = [...new Set(
        store.entries
            .filter(e => e.Type === null && e.AniListId !== null)
            .map(e => e.AniListId)
    )]

    if (anilistNeeded.length > 0) {
        const anilistFormats = await fetchAnilistFormats(anilistNeeded)
        for (const entry of store.entries) {
            if (entry.Type === null && entry.AniListId !== null) {
                const found = anilistFormats.get(entry.AniListId)
                if (found) entry.Type = found
            }
        }
    } else {
        console.log('No AniList format lookups needed.')
    }

    const malNeeded = [...new Set(
        store.entries
            .filter(e => e.Type === null && e.MyAnimeListId !== null)
            .map(e => e.MyAnimeListId)
    )]

    if (malNeeded.length > 0) {
        const malToken = process.env.MYANIMELIST_TOKEN?.trim()
        const malFormats = await fetchMalFormats(malNeeded, malToken)
        for (const entry of store.entries) {
            if (entry.Type === null && entry.MyAnimeListId !== null) {
                const found = malFormats.get(entry.MyAnimeListId)
                if (found) entry.Type = found
            }
        }
    } else {
        console.log('No MyAnimeList format lookups needed.')
    }

    console.log('Step 5: Applying ordered TvdbSeason / TmdbSeason segments...')
    applyOrderedSeasonSegments(store.entries, animapData, xmlText)

    const freshEntries = finalizeEntries(store.entries)
    const ongoingAnilistIds = collectOngoingAnilistIds(ongoingSubData)
    applyOngoingOpenEnds(freshEntries, ongoingAnilistIds)
    const { entries: finalEntries, changed, added, updated, removed } = reconcileWithExisting(freshEntries, previousEntries)

    const tracks = buildTracksStats(finalEntries)
    const tracksChanged = !fs.existsSync(TRACKS_PATH) ||
        JSON.stringify(tracks) !== JSON.stringify(previousTracks)

    if (changed) {
        const output = [...finalEntries, { LastUpdated: nowUnixSeconds() }]
        fs.writeFileSync(MAPPINGS_PATH, JSON.stringify(output, null, 2))
        console.log(`Saved ${finalEntries.length} mappings to ${MAPPINGS_PATH} (+${added} added, ${updated} replaced, ${removed} removed).`)
    } else {
        console.log('No changes detected in mappings. Skipping write to data/mappings.json.')
    }

    if (tracksChanged) {
        fs.writeFileSync(TRACKS_PATH, JSON.stringify(tracks, null, 2))
        console.log(`Saved tracking report to ${TRACKS_PATH} (Total: ${tracks.Entry.Total}, AniList: ${tracks.Entry.AniListId}).`)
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
