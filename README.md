# Mappings

A clean, automated anime ID and season mapping JSON dataset created and maintained by **SIMPLYAKIB**.

It combines multiple upstream anime mapping databases in priority order, fills missing fields step-by-step, resolves missing anime types via AniList and MyAnimeList APIs with full local caching, and saves the unified dataset to `data/mappings.json` along with tracking stats and missing IDs in `data/tracks.json`.

## Current Entries Overview

Exact counts from the latest saved [`data/tracks.json`](data/tracks.json) (**Total entries: `39,066`**; non-movie entries used for season/episode mapping: **`32,535`**).

### IDs & Episode/Season Mappings

| Field | Entries | Missing | Coverage |
| --- | ---: | ---: | ---: |
| **Total** | **39,066** | — | **100.0%** |
| `Anilist_Id` | 22,922 | 16,144 | 58.7% |
| `MyAnimeList_Id` | 31,528 | 7,538 | 80.7% |
| `AniDb_Id` | 17,013 | 22,053 | 43.5% |
| `Kitsu_Id` | 22,560 | 16,506 | 57.7% |
| `Tmdb_Id` | 10,625 | 28,441 | 27.2% |
| `Tvdb_Id` | 10,549 | 28,517 | 27.0% |
| `Imdb_Id` | 9,303 | 29,763 | 23.8% |
| `Simkl_Id` | 14,836 | 24,230 | 38.0% |
| `AnimePlanet_Id` | 26,998 | 12,068 | 69.1% |
| `AniSearch_Id` | 21,483 | 17,583 | 55.0% |
| `LiveChart_Id` | 12,572 | 26,494 | 32.2% |
| `AnimeNewsNetwork_Id` | 12,882 | 26,184 | 33.0% |
| `AnimeCountdown_Id` | 14,768 | 24,298 | 37.8% |
| `Annict_Id` | *Pending next run* | — | — |
| `Trakt_Id` | *Pending next run* | — | — |
| `Shoboi_Id` | *Pending next run* | — | — |
| `Notify_Id` | *Pending next run* | — | — |
| `Hikka_Id` | *Pending next run* | — | — |
| `Kaize_Id` | *Pending next run* | — | — |
| `Nautiljon_Id` | *Pending next run* | — | — |
| `SilverYasha_Id` | *Pending next run* | — | — |
| `Otakotaku_Id` | *Pending next run* | — | — |
| `Letterboxd_Id` | *Pending next run* | — | — |
| `Type` (known) | 38,916 | 150 | 99.6% |
| `Tvdb_Season` *(episode ranges, non-movie)* | 9,494 | 23,041 | 29.2% |
| `Tmdb_Season` *(episode ranges, non-movie)* | 7,569 | 24,966 | 23.3% |

### Entries by `Type`

| Type | Entries | Share |
| --- | ---: | ---: |
| `Tv Show` | 9,971 | 25.5% |
| `Special` | 11,133 | 28.5% |
| `Tv Short` | 3 | 0.0% |
| `OVA` | 4,756 | 12.2% |
| `ONA` | 6,495 | 16.6% |
| `Music` | 27 | 0.1% |
| `Movie` | 6,531 | 16.7% |
| `Unknown` | 150 | 0.4% |

## What We Used (`data/mappings.json` & `data/tracks.json`)

The worker fetches and merges these sources in order (each source fills only missing fields and adds any newly discovered entries):

1. **[AniBridge Mappings](https://github.com/anibridge/anibridge-mappings)** (`mappings.json` latest release) — Primary IDs (`AniList`, `MAL`, `AniDB`, `IMDb`, `TMDB`, `TVDB`) and initial TVDB/TMDB season episode ranges.
2. **[Fribb Anime Lists](https://github.com/Fribb/anime-lists)** (`anime-list-full.json`) — Fills missing IDs (`Kitsu`, `Simkl`, `Anime-Planet`, `AniSearch`, `LiveChart`, `AnimeNewsNetwork`, `AnimeCountdown`, etc.), `Type`, and season/episode-offset fallback ranges (`Tvdb_Season` / `Tmdb_Season`).
3. **[nattadasu AnimeAPI](https://github.com/nattadasu/animeApi)** (`animeapi.json`) — Fills remaining missing IDs including `Annict_Id`, `Trakt_Id`, `Shoboi_Id`, `Notify_Id`, `Hikka_Id`, `Kaize_Id`, `Nautiljon_Id`, `SilverYasha_Id`, `Otakotaku_Id`, and `Letterboxd_Id` (keeps valid `Trakt_Id` show IDs; `Trakt_Season` is not included because no source provides verified episode-level Trakt ranges).
4. **[kawaiioverflow ARM](https://github.com/kawaiioverflow/arm)** (`arm.json`) — Fills remaining missing `Anilist_Id`, `MyAnimeList_Id`, `Annict_Id`, and `Shoboi_Id` values (and creates entries for any missing AniList/MAL anime).
5. **Cross-ID Consolidation**:
   - Merges conflict-free duplicate rows that share any of the **18 unique IDs** (`Anilist_Id`, `MyAnimeList_Id`, `AniDb_Id`, `Kitsu_Id`, `AniSearch_Id`, `LiveChart_Id`, `AnimePlanet_Id`, `AnimeNewsNetwork_Id`, `AnimeCountdown_Id`, `Simkl_Id`, `Annict_Id`, `Notify_Id`, `Hikka_Id`, `Kaize_Id`, `Nautiljon_Id`, `SilverYasha_Id`, `Otakotaku_Id`, `Letterboxd_Id`), while keeping conflicting `Anilist_Id` / `MyAnimeList_Id` entries separate.
   - Show-level IDs shared across multiple seasons (`Tmdb_Id`, `Tvdb_Id`, `Imdb_Id`, `Trakt_Id`, `Shoboi_Id`) are not used for auto-merging.
6. **Format Lookup Fallback (Cached)**:
   - Checks the existing `data/mappings.json` (or raw GitHub URL fallback) first and **skips** API lookups for any entry that already has a `Type`.
   - **[AniList GraphQL API](https://anilist.co)** — Resolves missing `Type` in batches of 50 IDs (up to 30 requests/minute with smart rate-limit handling).
   - **[MyAnimeList API v2](https://myanimelist.net)** — Resolves any remaining missing `Type` at 5 parallel lookups every 2 seconds within a 1-minute window.
7. **Ordered Season Segments & Ongoing Check**:
   - Applies ordered `Tvdb_Season` segments from **[cplieger/animap](https://github.com/cplieger/animap)** (with **[Anime-Lists/anime-lists](https://github.com/Anime-Lists/anime-lists)** XML fallback) and `Tmdb_Season` segments from **Anime-Lists** XML (skipped for movies).
   - Checks **[SIMPLYAKIB/AnimeSchedules](https://github.com/SIMPLYAKIB/AnimeSchedules)** (`data/sub.json`) using `Anilist_Id` only (non-movies) and sets `end: null` on the last `Tvdb_Season` / `Tmdb_Season` segment so ongoing shows stay open-ended.
8. **Whole-Entry Update & Tracks Report**:
   - Compares every anime entry across all fields (all 23 IDs, `Type`, `Tvdb_Season`, `Tmdb_Season`). If even a single field changed, the whole entry is replaced with the fresh data (keeping its permanent `Id`) and `lastUpdated` is updated.
   - Generates `data/tracks.json` with `Entry`, `Missing_Entry`, and `Missings_Id` (using our permanent `Id` numbers, without `lastUpdated`).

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

// The last item in the array is { lastUpdated: <unix_seconds> }
const entries = mappings.filter(item => !('lastUpdated' in item))
const naruto = entries.find(item => item.Anilist_Id === 20)
console.log(naruto)
```

### JSON Format

- `Id` is a sequential number (`1`, `2`, `3`, ...).
- Each entry includes **23 ID fields** in fixed order (missing values are kept as `null`, never omitted).
- `Type` is always normalized to one of:
  `Tv Show`, `Special`, `Tv Short`, `OVA`, `ONA`, `Music`, `Movie`, or `null`.
- `Tvdb_Season` and `Tmdb_Season` are ordered arrays of `{ "season": number, "start": number | null, "end": number | null }`, or `null` if no season mapping exists (`end` is set to `null` on the last segment when the `Anilist_Id` is listed as ongoing in `data/sub.json`).
- `Trakt_Season` is **not** included because no source provides verified episode-level Trakt mappings.
- For **`"Type": "Movie"`**, `Tvdb_Season` and `Tmdb_Season` are **not included** at all.
- The final item in the array is `{ "lastUpdated": <unix_seconds> }`.

**TV Show Example (illustrative values showing exact field order):**

```json
[
  {
    "Id": 1,
    "Anilist_Id": 20,
    "MyAnimeList_Id": 20,
    "AniDb_Id": 239,
    "Kitsu_Id": 11,
    "Tmdb_Id": 46260,
    "Tvdb_Id": 78857,
    "Imdb_Id": "tt0409591",
    "Simkl_Id": 39508,
    "AnimePlanet_Id": "naruto",
    "AniSearch_Id": 2788,
    "LiveChart_Id": 3592,
    "AnimeNewsNetwork_Id": 1825,
    "AnimeCountdown_Id": 39508,
    "Annict_Id": 123,
    "Trakt_Id": 46260,
    "Shoboi_Id": 512,
    "Notify_Id": "abc123",
    "Hikka_Id": "naruto-example",
    "Kaize_Id": 12,
    "Nautiljon_Id": 34,
    "SilverYasha_Id": 56,
    "Otakotaku_Id": 78,
    "Letterboxd_Id": null,
    "Type": "Tv Show",
    "Tvdb_Season": [
      { "season": 1, "start": 1, "end": 35 },
      { "season": 2, "start": 1, "end": 48 }
    ],
    "Tmdb_Season": [
      { "season": 1, "start": 1, "end": 52 },
      { "season": 2, "start": 53, "end": 104 }
    ]
  },
  {
    "lastUpdated": 1766320000
  }
]
```

**Movie Example (`Tvdb_Season` and `Tmdb_Season` omitted):**

```json
{
  "Id": 2,
  "Anilist_Id": 164,
  "MyAnimeList_Id": 164,
  "AniDb_Id": 7,
  "Kitsu_Id": 142,
  "Tmdb_Id": 128,
  "Tvdb_Id": null,
  "Imdb_Id": "tt0119698",
  "Simkl_Id": 36228,
  "AnimePlanet_Id": "princess-mononoke",
  "AniSearch_Id": 3320,
  "LiveChart_Id": 3081,
  "AnimeNewsNetwork_Id": 197,
  "AnimeCountdown_Id": 36228,
  "Annict_Id": 456,
  "Trakt_Id": 128,
  "Shoboi_Id": null,
  "Notify_Id": null,
  "Hikka_Id": "princess-mononoke-example",
  "Kaize_Id": null,
  "Nautiljon_Id": null,
  "SilverYasha_Id": null,
  "Otakotaku_Id": null,
  "Letterboxd_Id": 12345,
  "Type": "Movie"
}
```

**Tracking Report Example (`data/tracks.json` — no `lastUpdated`):**

The schema tracks all **23 ID fields**, `Type`, `Tvdb_Season`, and `Tmdb_Season` (live counts are always kept in `data/tracks.json`; the 10 newest ID fields appear on the next workflow run):

```json
{
  "Entry": {
    "Total": 39066,
    "Anilist_Id": 22922,
    "MyAnimeList_Id": 31528,
    "AniDb_Id": 17013,
    "Kitsu_Id": 22560,
    "Tmdb_Id": 10625,
    "Tvdb_Id": 10549,
    "Imdb_Id": 9303,
    "Simkl_Id": 14836,
    "AnimePlanet_Id": 26998,
    "AniSearch_Id": 21483,
    "LiveChart_Id": 12572,
    "AnimeNewsNetwork_Id": 12882,
    "AnimeCountdown_Id": 14768,
    "Annict_Id": 0,
    "Trakt_Id": 0,
    "Shoboi_Id": 0,
    "Notify_Id": 0,
    "Hikka_Id": 0,
    "Kaize_Id": 0,
    "Nautiljon_Id": 0,
    "SilverYasha_Id": 0,
    "Otakotaku_Id": 0,
    "Letterboxd_Id": 0,
    "Tvdb_Season": 9494,
    "Tmdb_Season": 7569,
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
  "Missing_Entry": {
    "Anilist_Id": 16144,
    "MyAnimeList_Id": 7538,
    "AniDb_Id": 22053,
    "Kitsu_Id": 16506,
    "Tmdb_Id": 28441,
    "Tvdb_Id": 28517,
    "Imdb_Id": 29763,
    "Simkl_Id": 24230,
    "AnimePlanet_Id": 12068,
    "AniSearch_Id": 17583,
    "LiveChart_Id": 26494,
    "AnimeNewsNetwork_Id": 26184,
    "AnimeCountdown_Id": 24298,
    "Type": 150,
    "Tvdb_Season": 23041,
    "Tmdb_Season": 24966
  },
  "Missings_Id": {
    "Anilist_Id": "22853, 22855-22857, ...",
    "MyAnimeList_Id": "2078, 2413, ...",
    "Type": "102, 504-506, ...",
    "Tvdb_Season": "3, 9-12, ...",
    "Tmdb_Season": "4-7, 12, ..."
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
  - **[cplieger/animap](https://github.com/cplieger/animap)** — Ordered TVDB episode and split-part mapping (`Tvdb_Season`)
  - **[Anime-Lists/anime-lists](https://github.com/Anime-Lists/anime-lists)** — XML `<mapping-list>` rules and TMDB season/episode mapping (`Tmdb_Season`)
  - **[Fribb Anime Lists](https://github.com/Fribb/anime-lists)** — Cross-platform IDs (MAL, AniList, AniDB, Kitsu, TVDB, TMDB, IMDb, Simkl, Anime-Planet, AniSearch, LiveChart, AnimeNewsNetwork, AnimeCountdown)
  - **[nattadasu AnimeAPI](https://github.com/nattadasu/animeApi)** — Additional cross-platform ID lookup and backfill (`Annict_Id`, `Trakt_Id`, `Shoboi_Id`, `Notify_Id`, `Hikka_Id`, `Kaize_Id`, `Nautiljon_Id`, `SilverYasha_Id`, `Otakotaku_Id`, `Letterboxd_Id`)
  - **[kawaiioverflow ARM](https://github.com/kawaiioverflow/arm)** — AniList ↔ MyAnimeList, Annict, and Shoboi ID bridge
  - **[AniBridge Mappings](https://github.com/anibridge/anibridge-mappings)** — Base IDs and season mapping fallback
  - **[SIMPLYAKIB/AnimeSchedules](https://github.com/SIMPLYAKIB/AnimeSchedules)** — Ongoing sub schedule (`data/sub.json`) used to keep the last season segment open-ended (`end: null`) by `Anilist_Id`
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
