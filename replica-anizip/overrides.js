/**
 * Curated, conflict-free manual overrides for verified edge cases that
 * upstream anime mapping databases either miss, leave split, or misalign.
 *
 * Rules:
 * - Never mutate upstream source objects directly.
 * - Only patch fields that are confirmed missing or proven inaccurate.
 * - Keep every override explicitly linked to its real verified IDs.
 */

export const CURATED_OVERRIDES = [
  {
    reason: 'Overflow (isAdult/hentai ONA): api.ani.zip splits AniList 113417 / MAL 40746 from AniDB 15274 / TVDB 373728 / TMDB 95897.',
    match: { anilist_id: 113417, mal_id: 40746, anidb_id: 15274 },
    ids: {
      anilist_id: 113417,
      mal_id: 40746,
      anidb_id: 15274,
      thetvdb_id: 373728,
      themoviedb_id: '95897',
      kitsu_id: 42766,
      anisearch_id: 14792,
      livechart_id: 9681,
      animeplanet_id: 'overflow',
      type: 'ONA'
    },
    extra_mal_ids: [40746],
    isAdult: true,
    tvdb_default: { season: 1, episodeOffset: 0 },
    tmdb_default: { season: 1, episodeOffset: 0 }
  },
  {
    reason: 'Attack on Titan Final Season THE FINAL CHAPTERS Special 2: AniList 162314 has no MAL ID on AniList and shares AniDB 17303 (episode 2) with Special 1 (146984).',
    match: { anilist_id: 162314 },
    ids: {
      anilist_id: 162314,
      mal_id: null,
      anidb_id: 17303,
      kitsu_id: 47132,
      thetvdb_id: 267440,
      themoviedb_id: '1429',
      imdb_id: 'tt2560140',
      type: 'SPECIAL'
    },
    // Special 2 corresponds exclusively to AniDB 17303 regular episode 2 -> TVDB/TMDB S04E30 (abs ep 89).
    part_filter: { anidb_id: 17303, kind: 'regular', start: 2, end: 2 },
    related_mal_ids: [51535],
    isAdult: false,
    tvdb_default: { season: 4, episodeOffset: 28, absoluteOffset: 87 },
    tmdb_default: { season: 4, episodeOffset: 28 },
    explicit_episodes: {
      '1': {
        seasonNumber: 4,
        episodeNumber: 30,
        absoluteEpisodeNumber: 89,
        tvdbShowId: 267440,
        tvdbId: 9644229,
        anidbEid: 263167,
        tmdbSeasonNumber: 4,
        tmdbEpisodeNumber: 30,
        episode: '1',
        sourceEpisode: '2',
        isSpecialPlacement: false,
        title: {
          en: 'The Battle of Heaven and Earth / A Long Dream / Toward the Tree on That Hill',
          ja: '天と地の戦い / 長い夢 / あの丘の木に向かって'
        }
      }
    }
  }
]

/**
 * Finds curated overrides matching an entry by AniList ID, MAL ID, or AniDB ID.
 * Special split overrides (with `part_filter`) only match their exact `anilist_id`
 * so they never overwrite a sibling entry that shares the same `anidb_id`.
 */
export function findMatchingOverrides({ anilist_id = null, mal_id = null, anidb_id = null } = {}) {
  const matches = []
  for (const ov of CURATED_OVERRIDES) {
    if (ov.part_filter) {
      if (anilist_id !== null && ov.match.anilist_id === anilist_id) {
        matches.push(ov)
      }
      continue
    }
    if (
      (anilist_id !== null && ov.match.anilist_id === anilist_id) ||
      (mal_id !== null && ov.match.mal_id === mal_id) ||
      (anidb_id !== null && ov.match.anidb_id === anidb_id)
    ) {
      matches.push(ov)
    }
  }
  return matches
}
