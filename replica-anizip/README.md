# replica-anizip

Pure Node.js (in-memory, no UI, no saved output files) replica of `api.ani.zip/mappings` built by combining multiple verified anime mapping databases with conflict-free priority.

## How `api.ani.zip` Works (Research Findings)

1. **ID Cross-Reference Layer (`mappings`)**: Built primarily from older `Fribb/anime-lists` (`anime-offline-database` + `Anime-Lists/anime-lists`), which is why `api.ani.zip` includes `notifymoe_id` and leaves `Overflow` (`anilist_id=113417`) disconnected from `anidb_id=15274` and leaves `AoT Final Season Special 2` (`anilist_id=162314`) missing its AniDB/TVDB links.
2. **Episode Placement Rules**: Uses `Anime-Lists/anime-lists` XML `<mapping-list>` rules:
   - Exact pair rules like `<mapping anidbseason="1" tvdbseason="0">;9-1;18-2;</mapping>` move mid-season recap episodes (e.g., **Chobits ep 9 and 18**) into TVDB Season 0 (`S00E01`, `S00E02`).
   - Range offset rules like `<mapping anidbseason="1" tvdbseason="1" start="10" end="17" offset="-1"/>` shift subsequent episodes so they match TVDB Season 1 numbering.
   - `defaulttvdbseason="a"` (e.g., **One Piece `anidb=69`**) joins directly by TVDB absolute episode number (placing ep `542` at `S15E26` and ep `590` at `S00E39`).
3. **Single-ID Limitation**: Calling `https://api.ani.zip/mappings?anilist_id=59,21` returns HTTP `404`. `replica-anizip` supports both single IDs and comma-separated IDs.

## Database Priority Hierarchy in `replica-anizip`

1. `overrides.js` — Verified curated patches for edge cases (`113417` Overflow, `162314` AoT Final Season Special 2).
2. `cplieger/animap` — Primary TVDB episode & split-part mapper (carries real TVDB episode IDs and separates `regular` vs `special`).
3. `Anime-Lists/anime-lists` — XML `<mapping-list>` parser + TMDB TV season/offset mapper.
4. `Fribb/anime-lists` — Cross-platform IDs and type.
5. `nattadasu/animeApi` — Extra cross-platform IDs.
6. `kawaiioverflow/arm` — Extra AniList ↔ MAL links.
7. `anibridge/anibridge-mappings` — Lowest-priority fallback only (never overrides `animap` or `Anime-Lists`).
8. AniList GraphQL (live in-memory) — Titles, images, format, and `isAdult` (hentai/adult) check.

## Usage (No UI, Nothing Saved to Disk)

```bash
# Run the 10-show accuracy & edge-case verification report
node replica-anizip/cli.js --verify

# Query single or comma-separated IDs (works like api.ani.zip)
node replica-anizip/cli.js --anilist_id=59,21
node replica-anizip/cli.js --anilist_id=113417
node replica-anizip/cli.js --anilist_id=162314
node replica-anizip/cli.js --mal_id=40746

# Optional JSON-only HTTP server (defaults to port 3001)
node replica-anizip/server.js
```
