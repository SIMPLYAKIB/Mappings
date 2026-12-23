/**
 * Zero-dependency parser for Anime-Lists/anime-lists XML (`anime-list-master.xml`).
 *
 * Understands:
 * - <anime anidbid="..." tvdbid="..." defaulttvdbseason="..." episodeoffset="..."
 *          tmdbtv="..." tmdbseason="..." tmdboffset="..." tmdbid="..." imdbid="...">
 * - <mapping anidbseason="1" tvdbseason="0">;9-1;18-2;</mapping>
 * - <mapping anidbseason="1" tvdbseason="1" start="10" end="17" offset="-1"/>
 * - <mapping anidbseason="1" tmdbseason="2" start="62" end="77" offset="-61"/>
 */

function parseAttrs(attrString) {
  const attrs = {}
  const re = /([a-zA-Z0-9_:-]+)="([^"]*)"/g
  let m
  while ((m = re.exec(attrString)) !== null) {
    attrs[m[1]] = m[2]
  }
  return attrs
}

function toIntOrNull(value) {
  if (value === undefined || value === null || value === '') return null
  const num = Number(value)
  return Number.isInteger(num) ? num : null
}

function toPositiveIntOrNull(value) {
  const num = toIntOrNull(value)
  return num !== null && num > 0 ? num : null
}

function parsePairList(body) {
  const pairs = []
  if (!body) return pairs
  for (const token of body.split(';')) {
    const trimmed = token.trim()
    if (!trimmed) continue
    const [srcStr, dstStr] = trimmed.split('-')
    const src = toIntOrNull(srcStr)
    const dst = toIntOrNull(dstStr)
    if (src !== null && dst !== null) {
      pairs.push({ src, dst })
    }
  }
  return pairs
}

function parseSeasonAttr(value) {
  if (value === undefined || value === null || value === '') return null
  if (value.toLowerCase() === 'a') return 'a'
  return toIntOrNull(value)
}

function parseMappingRules(block) {
  const rules = []
  const re = /<mapping\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mapping>)/g
  let m
  while ((m = re.exec(block)) !== null) {
    const attrs = parseAttrs(m[1] || '')
    const body = (m[2] || '').trim()
    const rule = {
      anidbSeason: toIntOrNull(attrs.anidbseason),
      tvdbSeason: parseSeasonAttr(attrs.tvdbseason),
      tmdbSeason: parseSeasonAttr(attrs.tmdbseason),
      start: toIntOrNull(attrs.start),
      end: toIntOrNull(attrs.end),
      offset: toIntOrNull(attrs.offset) ?? 0,
      pairs: parsePairList(body)
    }
    rules.push(rule)
  }
  return rules
}

/**
 * Parses `anime-list-master.xml` into a Map keyed by AniDB ID.
 */
export function parseAnimeListsXml(xmlText) {
  const byAnidb = new Map()
  const animeRe = /<anime\b([^>]*)>([\s\S]*?)<\/anime>/g
  let match

  while ((match = animeRe.exec(xmlText)) !== null) {
    const attrs = parseAttrs(match[1] || '')
    const body = match[2] || ''
    const anidbId = toPositiveIntOrNull(attrs.anidbid)
    if (anidbId === null) continue

    const nameMatch = body.match(/<name>([\s\S]*?)<\/name>/)
    const beforeMatch = body.match(/<before>([\s\S]*?)<\/before>/)
    const mappingListMatch = body.match(/<mapping-list>([\s\S]*?)<\/mapping-list>/)

    const tvdbId = toPositiveIntOrNull(attrs.tvdbid)
    const tmdbTvId = toPositiveIntOrNull(attrs.tmdbtv)
    const tmdbMovieId = toPositiveIntOrNull(attrs.tmdbid)
    const imdbId = attrs.imdbid && attrs.imdbid.trim() ? attrs.imdbid.trim() : null

    byAnidb.set(anidbId, {
      anidbId,
      name: nameMatch ? nameMatch[1].trim() : null,
      tvdbId,
      defaultTvdbSeason: parseSeasonAttr(attrs.defaulttvdbseason),
      episodeOffset: toIntOrNull(attrs.episodeoffset) ?? 0,
      tmdbTvId,
      tmdbSeason: parseSeasonAttr(attrs.tmdbseason),
      tmdbOffset: toIntOrNull(attrs.tmdboffset) ?? 0,
      tmdbMovieId,
      imdbId,
      beforePairs: beforeMatch ? parsePairList(beforeMatch[1]) : [],
      rules: mappingListMatch ? parseMappingRules(mappingListMatch[1]) : []
    })
  }

  return byAnidb
}

/**
 * Resolves an AniDB (season, episode) coordinate against an Anime-Lists entry
 * for either `'tvdb'` or `'tmdb'`.
 *
 * `anidbSeason`: 1 = regular, 0 = special.
 */
export function resolveAnimeListEpisode(xmlEntry, target, anidbSeason, epNum) {
  if (!xmlEntry || epNum === null || epNum === undefined) return null
  const seasonField = target === 'tmdb' ? 'tmdbSeason' : 'tvdbSeason'

  // 1. Explicit pair mappings (;9-1;18-2;) take top priority — this is how
  //    mid-season specials (like Chobits ep 9 -> S00E01) are placed.
  for (const rule of xmlEntry.rules) {
    if (rule.anidbSeason !== anidbSeason) continue
    const dstSeason = rule[seasonField]
    if (dstSeason === null) continue
    for (const pair of rule.pairs) {
      if (pair.src === epNum) {
        if (pair.dst === 0) return { season: dstSeason, episode: 0, ignored: true, via: 'pair' }
        return { season: dstSeason, episode: pair.dst, ignored: false, via: 'pair' }
      }
    }
  }

  // 2. Range offset rules (start="10" end="17" offset="-1") shift remaining episodes.
  for (const rule of xmlEntry.rules) {
    if (rule.anidbSeason !== anidbSeason) continue
    const dstSeason = rule[seasonField]
    if (dstSeason === null || rule.start === null) continue
    const inStart = epNum >= rule.start
    const inEnd = rule.end === null || epNum <= rule.end
    if (inStart && inEnd) {
      return {
        season: dstSeason,
        episode: epNum + rule.offset,
        ignored: false,
        via: `range(${rule.start}-${rule.end ?? ''},offset:${rule.offset})`
      }
    }
  }

  // 3. Default season + global offset fallback (regular episodes only).
  if (anidbSeason === 1) {
    const defaultSeason = target === 'tmdb' ? xmlEntry.tmdbSeason : xmlEntry.defaultTvdbSeason
    const globalOffset = target === 'tmdb' ? xmlEntry.tmdbOffset : xmlEntry.episodeOffset
    if (defaultSeason === 'a') {
      return { season: 'a', episode: epNum + globalOffset, ignored: false, via: 'absolute' }
    }
    if (typeof defaultSeason === 'number') {
      return { season: defaultSeason, episode: epNum + globalOffset, ignored: false, via: 'default' }
    }
  }

  return null
}
