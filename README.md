# Mappings

> [!WARNING]
> # 🚧 UNDER MAINTENANCE 🚧
> **This repository is currently under maintenance.** Some features, files, or APIs may be temporarily broken or unavailable. Please check back later.

![Maintenance](https://img.shields.io/badge/Status-Under%20Maintenance-orange?style=for-the-badge&logo=github)


A clean, automated anime ID and season mapping JSON dataset created and maintained by **SIMPLYAKIB**.

It combines multiple upstream anime mapping databases in priority order, fills missing fields step-by-step, resolves missing anime types via AniList and MyAnimeList APIs with full local caching, and saves the unified dataset to `data/mappings.json` along with tracking stats and missing IDs in `data/tracks.json`.

## What We Used (`data/mappings.json` & `data/tracks.json`)

Direct repositories and APIs used by the workflow (in the same order as **Credits** below):

1. **[cplieger/animap](https://github.com/cplieger/animap)** — Ordered TVDB episode and split-part season mapping (`TvdbSeason`).
2. **[Anime-Lists/anime-lists](https://github.com/Anime-Lists/anime-lists)** — XML `<mapping-list>` rules for `TmdbSeason` and fallback `TvdbSeason` episode ranges (non-movies).
3. **[Fribb/anime-lists](https://github.com/Fribb/anime-lists)** — Cross-platform IDs (`Kitsu`, `Simkl`, `Anime-Planet`, `AniSearch`, `LiveChart`, `AnimeNewsNetwork`, `AnimeCountdown`, etc.), `Type`, and season/episode-offset fallback.
4. **[nattadasu/animeApi](https://github.com/nattadasu/animeApi)** — Extra cross-platform IDs and backfill (`AnnictId`, `TraktId`, `ShoboiId`, `NotifyId`, `HikkaId`, `KaizeId`, `NautiljonId`, `SilverYashaId`, `OtakotakuId`, `LetterboxdId`). Keeps valid `TraktId` show IDs.
5. **[kawaiioverflow/arm](https://github.com/kawaiioverflow/arm)** — Missing `AniListId`, `MyAnimeListId`, `AnnictId`, and `ShoboiId` bridge (plus missing AniList/MAL entries).
6. **[anibridge/anibridge-mappings](https://github.com/anibridge/anibridge-mappings)** — Base IDs (`AniList`, `MAL`, `AniDB`, `IMDb`, `TMDB`, `TVDB`) and initial/fallback TVDB/TMDB season episode ranges.
7. **[Kometa-Team/Anime-IDs](https://github.com/Kometa-Team/Anime-IDs)** — Fills missing existing IDs (`AniListId`, `MyAnimeListId`, `TvdbId`, `ImdbId`) matched safely on existing entries without creating duplicates or adding new ID types.
8. **[bangumi-data/bangumi-data](https://github.com/bangumi-data/bangumi-data)** — Adds `BangumiId` (direct numeric ID only, no links or streaming IDs) and fills missing `AniListId`, `MyAnimeListId`, `AniDbId`, and `TmdbId` on existing conflict-free entries.
9. **[SIMPLYAKIB/AnimeSchedules](https://github.com/SIMPLYAKIB/AnimeSchedules)** — Ongoing sub schedule (`data/sub.json`) matched by `AniListId` only (non-movies) to keep the last `TvdbSeason` / `TmdbSeason` segment open-ended (`End: null`).
10. **[AniList](https://anilist.co)** — GraphQL API fallback for missing `Type` values (skipped when already cached in `data/mappings.json`).
11. **[MyAnimeList](https://myanimelist.net)** — API v2 fallback for any remaining missing `Type` values (skipped when already cached).

**How `utils/mappings.js` runs them:** it loads **AniBridge** first as the base table, merges **Fribb**, **AnimeAPI**, **ARM**, **Kometa Anime-IDs**, and **bangumi-data**, runs **Cross-ID Consolidation** across all 19 unique IDs (without merging conflicting `AniListId` / `MyAnimeListId` rows or shared show IDs like `TmdbId`, `TvdbId`, `ImdbId`, `TraktId`, `ShoboiId`), fills missing `Type` via cache → **AniList** → **MyAnimeList**, applies ordered seasons from **animap** and **Anime-Lists** XML, applies ongoing `End: null` from **AnimeSchedules**, and writes `data/mappings.json` and `data/tracks.json`.

The files are updated automatically via GitHub Actions (`workflow_dispatch`) and are **only rewritten/committed when data actually changes**.

---

## How to Use

You can fetch `data/mappings.json` and `data/tracks.json` directly from the GitHub Raw URLs:

```text
https://raw.githubusercontent.com/SIMPLYAKIB/Mappings/main/data/mappings.json
https://raw.githubusercontent.com/SIMPLYAKIB/Mappings/main/data/tracks.json
```

### Quick JavaScript Example

```js
const res = await fetch('https://raw.githubusercontent.com/SIMPLYAKIB/Mappings/main/data/mappings.json')
const mappings = await res.json()

// The last item in the array is { LastUpdated: <unix_seconds> }
const entries = mappings.filter(item => !('LastUpdated' in item))
const naruto = entries.find(item => item.AniListId === 20)
console.log(naruto)
```

### JSON Format

- `Id` is a sequential number (`1`, `2`, `3`, ...).
- Each entry includes **24 ID fields** in fixed order (missing values are kept as `null`, never omitted).
- `Type` is always normalized to one of:
  `Tv Show`, `Special`, `Tv Short`, `OVA`, `ONA`, `Music`, `Movie`, or `null`.
- `TvdbSeason` and `TmdbSeason` are ordered arrays of `{ "Season": number, "Start": number | null, "End": number | null }`, or `null` if no season mapping exists (`End` is set to `null` on the last segment when the `AniListId` is listed as ongoing in `data/sub.json`).
- For **`"Type": "Movie"`**, `TvdbSeason` and `TmdbSeason` are **not included** at all.
- The final item in the array is `{ "LastUpdated": <unix_seconds> }`.

**TV Show Example (illustrative values showing exact field order):**

```json
{
  "Id": 1,
  "AniListId": 20,
  "MyAnimeListId": 20,
  "AniDbId": 239,
  "KitsuId": 11,
  "TmdbId": 46260,
  "TvdbId": 78857,
  "ImdbId": "tt0409591",
  "SimklId": 39508,
  "AnimePlanetId": "naruto",
  "AniSearchId": 2788,
  "LiveChartId": 3592,
  "AnimeNewsNetworkId": 1825,
  "AnimeCountdownId": 39508,
  "AnnictId": 123,
  "TraktId": 46260,
  "ShoboiId": 512,
  "NotifyId": "abc123",
  "HikkaId": "naruto-example",
  "KaizeId": 12,
  "NautiljonId": 34,
  "SilverYashaId": 56,
  "OtakotakuId": 78,
  "LetterboxdId": null,
  "BangumiId": 2124,
  "Type": "Tv Show",
  "TvdbSeason": [
    { "Season": 1, "Start": 1, "End": 35 },
    { "Season": 2, "Start": 1, "End": 48 }
  ],
  "TmdbSeason": [
    { "Season": 1, "Start": 1, "End": 52 },
    { "Season": 2, "Start": 53, "End": 104 }
  ]
}
```

**Movie Example (`TvdbSeason` and `TmdbSeason` omitted):**

```json
{
  "Id": 2,
  "AniListId": 164,
  "MyAnimeListId": 164,
  "AniDbId": 7,
  "KitsuId": 142,
  "TmdbId": 128,
  "TvdbId": null,
  "ImdbId": "tt0119698",
  "SimklId": 36228,
  "AnimePlanetId": "princess-mononoke",
  "AniSearchId": 3320,
  "LiveChartId": 3081,
  "AnimeNewsNetworkId": 197,
  "AnimeCountdownId": 36228,
  "AnnictId": 456,
  "TraktId": 128,
  "ShoboiId": null,
  "NotifyId": null,
  "HikkaId": "princess-mononoke-example",
  "KaizeId": null,
  "NautiljonId": null,
  "SilverYashaId": null,
  "OtakotakuId": null,
  "LetterboxdId": 12345,
  "BangumiId": 310,
  "Type": "Movie"
}
```

**Tracking Report Example (`data/tracks.json`):**

The schema tracks all **24 ID fields**, `Type`, `TvdbSeason`, and `TmdbSeason` (live counts are always kept in `data/tracks.json`; the newest ID fields appear on the next workflow run):

```json
{
  "Entry": {
    "Total": 39066,
    "AniListId": 22922,
    "MyAnimeListId": 31528,
    "AniDbId": 17013,
    "KitsuId": 22560,
    "TmdbId": 10625,
    "TvdbId": 10549,
    "ImdbId": 9303,
    "SimklId": 14836,
    "AnimePlanetId": 26998,
    "AniSearchId": 21483,
    "LiveChartId": 12572,
    "AnimeNewsNetworkId": 12882,
    "AnimeCountdownId": 14768,
    "AnnictId": 0,
    "TraktId": 0,
    "ShoboiId": 0,
    "NotifyId": 0,
    "HikkaId": 0,
    "KaizeId": 0,
    "NautiljonId": 0,
    "SilverYashaId": 0,
    "OtakotakuId": 0,
    "LetterboxdId": 0,
    "BangumiId": 0,
    "TvdbSeason": 9494,
    "TmdbSeason": 7569,
    "Type": {
      "Tv Show": 9971,
      "Special": 11133,
      "Tv Short": 3,
      "OVA": 4756,
      "ONA": 6495,
      "Music": 27,
      "Movie": 6531,
      "Unknown": 150
    }
  },
  "MissingEntry": {
    "AniListId": 16144,
    "MyAnimeListId": 7538,
    "AniDbId": 22053,
    "KitsuId": 16506,
    "TmdbId": 28441,
    "TvdbId": 28517,
    "ImdbId": 29763,
    "SimklId": 24230,
    "AnimePlanetId": 12068,
    "AniSearchId": 17583,
    "LiveChartId": 26494,
    "AnimeNewsNetworkId": 26184,
    "AnimeCountdownId": 24298,
    "Type": 150,
    "TvdbSeason": 23041,
    "TmdbSeason": 24966
  },
  "MissingsId": {
    "AniListId": "22853, 22855-22857, ...",
    "MyAnimeListId": "2078, 2413, ...",
    "Type": "102, 504-506, ...",
    "TvdbSeason": "3, 9-12, ...",
    "TmdbSeason": "4-7, 12, ..."
  }
}
```

---

## How to Set Up Your Own Copy

### 1. Fork or Copy This Repository
Fork `SIMPLYAKIB/Mappings` to your GitHub account. You **must** keep the `LICENSE` file (GPL-3.0) and give credit to **SIMPLYAKIB** (see [License & Rules](#license--rules) below).

### 2. Add Your Repository Secrets
1. Go to [MyAnimeList API Settings](https://myanimelist.net/apiconfig) and create an app to get a **Client ID**.
2. In your GitHub repository, go to **Settings → Secrets and variables → Actions → New repository secret**.
3. Add:
   - **`MYANIMELIST_TOKEN`** *(Required)* — Your MyAnimeList API v2 Client ID (`X-MAL-CLIENT-ID`) or Bearer token.
   - **`ANILIST_TOKEN`** *(Optional)* — Optional AniList API token if you choose to provide one.

### 3. Set Up External Dispatch (Every 4 Hours)
The `.github/workflows/update-mappings.yaml` workflow uses `workflow_dispatch` so you can trigger it reliably every **4 hours** using an external cron service like **[cron-job.org](https://cron-job.org)** (free).

#### a. Create a GitHub Token
1. Go to **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Select **Only select repositories** → pick your forked repository.
3. Under **Repository permissions**, set **Actions** to **Read and write** *(leave everything else as No access)*.
4. Generate and copy the token (starts with `github_pat_...`).

#### b. Create the Cron Job on cron-job.org
1. Log in to [cron-job.org](https://cron-job.org) and click **Create cronjob**.
2. **Common** tab:
   - **Title:** `Update Mappings`
   - **URL:**
     ```text
     https://api.github.com/repos/YOUR_USERNAME/YOUR_REPO/actions/workflows/update-mappings.yaml/dispatches
     ```
     *(Replace `YOUR_USERNAME` and `YOUR_REPO` with your own.)*
   - **Execution schedule:** Set to **every 4 hours**.
3. **Advanced** tab:
   - **Request method:** `POST`
   - **Headers:**

     | Key | Value |
     |---|---|
     | `Accept` | `application/vnd.github+json` |
     | `Authorization` | `Bearer YOUR_GITHUB_TOKEN` |
     | `Content-Type` | `application/json` |
     | `X-GitHub-Api-Version` | `2022-11-28` |
     | `User-Agent` | `cron-job-org` |

   - **Request body:**
     ```json
     {"ref":"main"}
     ```
4. Click **TEST RUN** (`204 No Content` means it triggered successfully), then click **CREATE**.

### 4. Local Commands (Optional)

```bash
pnpm install
MYANIMELIST_TOKEN=your_mal_token pnpm run update-mappings
```

---

## Credits

- **Creator & Maintainer:** **SIMPLYAKIB**
- **Workflow Mapping Sources:**
  - **[cplieger/animap](https://github.com/cplieger/animap)** — Ordered TVDB episode and split-part mapping (`TvdbSeason`)
  - **[Anime-Lists/anime-lists](https://github.com/Anime-Lists/anime-lists)** — XML `<mapping-list>` rules and TMDB season/episode mapping (`TmdbSeason`)
  - **[Fribb Anime Lists](https://github.com/Fribb/anime-lists)** — Cross-platform IDs (MAL, AniList, AniDB, Kitsu, TVDB, TMDB, IMDb, Simkl, Anime-Planet, AniSearch, LiveChart, AnimeNewsNetwork, AnimeCountdown)
  - **[nattadasu AnimeAPI](https://github.com/nattadasu/animeApi)** — Additional cross-platform ID lookup and backfill (`AnnictId`, `TraktId`, `ShoboiId`, `NotifyId`, `HikkaId`, `KaizeId`, `NautiljonId`, `SilverYashaId`, `OtakotakuId`, `LetterboxdId`)
  - **[kawaiioverflow ARM](https://github.com/kawaiioverflow/arm)** — AniList ↔ MyAnimeList, Annict, and Shoboi ID bridge
  - **[AniBridge Mappings](https://github.com/anibridge/anibridge-mappings)** — Base IDs and season mapping fallback
  - **[Kometa-Team/Anime-IDs](https://github.com/Kometa-Team/Anime-IDs)** — Fills missing existing IDs (`AniListId`, `MyAnimeListId`, `TvdbId`, `ImdbId`)
  - **[bangumi-data/bangumi-data](https://github.com/bangumi-data/bangumi-data)** — Adds `BangumiId` (numeric ID only) and fills missing `AniListId`, `MyAnimeListId`, `AniDbId`, and `TmdbId`
  - **[SIMPLYAKIB/AnimeSchedules](https://github.com/SIMPLYAKIB/AnimeSchedules)** — Ongoing sub schedule (`data/sub.json`) used to keep the last season segment open-ended (`End: null`) by `AniListId`
- **Metadata APIs:**
  - **[AniList](https://anilist.co)** — GraphQL API for resolving missing anime types
  - **[MyAnimeList](https://myanimelist.net)** — API v2 fallback for missing anime types

---

## License & Rules

This project is licensed under the **GNU General Public License v3.0 (GPL-3.0)**. See [LICENSE](LICENSE) for the full text.

If you fork, copy, modify, or use this project for your own repository or app, you **must** follow these rules:

- **Keep the same license (GPL-3.0):** You cannot remove the `LICENSE` file or switch the project (or modified versions of it) to a different/closed license.
- **Give credit:** Keep credit to **SIMPLYAKIB** and preserve the original copyright and license notices.
- **Share source code (Copyleft):** If you distribute or publish a modified version, you must make its complete source code publicly available under GPL-3.0.
- **State your changes:** Clearly note what changes you made compared to the original version.
- **No warranty:** This software is provided "as is", without any warranty or liability.
