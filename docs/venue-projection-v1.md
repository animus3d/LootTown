# Public Community Venue Projection (`v1`)

> **Status:** Proposed read contract & reference projection for upstream DevLoot (`devloot-xyz/devloot`), tracked in `devloot-xyz/LootTown#4` (depends on `#3`). No live DevLoot endpoint URL is claimed until deployed upstream.

## Contract Summary
- **Schema Version:** `1` (`schemaVersion: 1`), directly convertible to `VenueV1` (`src/contracts/venue.ts`).
- **Policy Version:** `attribution-policy-v1` (proposed in [#41](https://github.com/devloot-xyz/LootTown/pull/41)). Flatten each commit into one row per GitHub-resolved author or co-author with the current public handle. Deduplicate by person and canonical SHA across linked **public** repositories; never sum per-repo counts. Track unresolved authors internally without suppressing resolved credit.
- **Stable Identifiers:** `community.id`, `repositories[].id`, and `people[].githubId` are positive integer IDs.
- **Privacy & Visibility:**
  - Only `visibility === "public"` repositories are included in the projection.
  - Private affiliations, OAuth/access tokens, email addresses, and wallet-as-identity fields are strictly forbidden by `.strict()` schema validation.

## Coverage States & HTTP Semantics
Target daily refresh. A complete snapshot reports the **oldest** public repository watermark. If any watermark is missing, the history is incomplete; if the oldest exceeds 48 hours, the snapshot is stale. Neither case certifies a community count or a complete watermark. The repository sidecar still records individual sync times.

| `coverage.state` | `coverage.complete` | `communityCommitCount` | HTTP Status | Meaning |
| --- | --- | --- | --- | --- |
| `complete` | `true` | `number` (`>= 0`) | `200 OK` | All linked public repos synced within freshness window |
| `partial` | `false` | `null` | `200 OK` | One or more linked public repos incomplete/syncing |
| `stale` | `false` | `null` | `200 OK` | Sync snapshot older than freshness SLA |
| `empty` | `true` | `[]` (no people) | `200 OK` | Community has zero linked public repos or zero eligible contributors |
| `unavailable` | `false` | `[]` | `503 Service Unavailable` | Upstream sync store unavailable |

## Snapshot Cursor Pagination
- Pages are served from an immutable `snapshotId` ordered deterministically by `(eligible DESC, communityCommitCount DESC NULLS LAST, githubId ASC)`.
- Passing `cursor` locks the read to `snapshotId`; if the underlying snapshot changed, the server returns `409 Conflict` so clients never observe cross-page count drift.
