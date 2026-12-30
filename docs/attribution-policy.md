# Contributor Identity, Commit Attribution, and Coverage Policy (`attribution-policy-v1`)

**Status:** Proposed authoritative specification for DevLoot upstream projection (`devloot-xyz/LootTown#3`, `policyVersion: "attribution-policy-v1"`).  
**Scope:** Defines the deterministic identity, deduplication, exclusion, coverage, and privacy semantics for `VenueV1` (`src/contracts/venue.ts`). This document does not claim that a live DevLoot HTTP endpoint currently serves `VenueV1`.

---

## 1. Stable Contributor Identity Across Linked Repositories

- **Primary key:** Every attributed human contributor is keyed strictly by immutable numeric GitHub user ID (`githubId: positive integer`), scoped per community (`community.id`).
- **Repository cap:** A community may link at most **10 public repositories** (`MAX_REPOS_PER_COMMUNITY = 10`, matching DevLoot's `AddCommunityRepositoryUseCase`). Exceeding 10 linked repositories is a policy violation and must fail validation rather than silently truncating.
- **Handle renames:** Because GitHub usernames (`handle`) are mutable, two commits across different repositories or dates with the same `githubId` and different handles resolve to **one** community person entry. The display `handle` is taken from the most recently synced authoritative GitHub profile for that `githubId` (falling back to deterministic lexicographical order if timestamps tie).
- **No wallet or email keying:** Wallet addresses (`GET /api/developer-profile/:wallet`) and raw Git commit emails are **never** used as public identity keys or merged across accounts.

## 2. Exclusions: Bots, Unlinked, Deleted, and Co-Author Accounts

| Account / Commit Class | Rule in `attribution-policy-v1` | Output Behavior |
| --- | --- | --- |
| **Bots** | Excluded if GitHub user `type === "Bot"`, login ends with `[bot]`, or matches known automation accounts (e.g., `dependabot[bot]`, `renovate[bot]`, `github-actions[bot]`). | Omitted from `people[]` and never counted in community totals. |
| **Unlinked Git emails** (`githubId === null`) | Commits whose Git author email is not linked to a GitHub user ID cannot establish stable cross-repo identity. | Excluded from `people[]` (`eligible: false`); never merged into a synthetic "unknown" person. |
| **Deleted / Ghost accounts** (`handle === "ghost"` or `githubId === 10137`) | GitHub reassigns deleted accounts to the shared `ghost` user (`10137`). | Excluded from `people[]` so unrelated deleted authors are never collapsed into one avatar. |
| **Co-authored commits** | Use `Commit.authors` from GitHub, including the primary actor. Credit each distinct resolved `user.databaseId` once per SHA. Never parse a trailer as identity or treat it as proof of authorship. | An unresolved actor does not suppress credit for others. Count distinct affected SHAs internally (`unresolvedCommitCount`), never expose the unresolved actor. |
| **Merge commits** (`parentCount > 1`) | Excluded from authored commit counts to prevent merge-heavy maintainers from inflating counts across branches/forks. | Counted as `0` authored commits. |

## 3. Forks, Mirrors, and Duplicate SHA Deduplication

- **Community-wide SHA set:** For each eligible `githubId` within a community, the attributed commit set is the **union of distinct full 40-character lowercase Git commit SHAs** authored by that `githubId` across all linked public repositories (`<= 10`).
- **Overlapping forks and mirrors:** If a shared contributor authors commit `abc123...` and that exact SHA appears in both Repository A and Repository B (e.g., fork, mirror, or cherry-picked shared history), it yields **one** community identity and **one** counted SHA (`communityCommitCount = 1`, never `2`).
- **Repository-set changes:** Adding, removing, or relinking a repository increments the community's `repoSetGeneration`. Until every repository in the new set completes sync under the current generation, coverage MUST transition to `partial` (or `stale`) and all `communityCommitCount` values MUST serialize as `null`.
- **Attribution time window:** All history reachable from each public default-branch head pinned for this generation. Use reachability, not client-supplied author dates. Force-pushes, branch changes and unlinking invalidate prior reachability. Recompute the union from retained repositories, not by subtracting the removed repository's entire count.
- **Example:** A and B contain the same SHA credited to two resolved people and an unresolved co-author. B alone contains another SHA credited to the second person. Counts are `1, 2`; removing B and completing a fresh scan gives `1, 1`. The unresolved co-author changes neither count. Preserve the highest earned avatar band for people still represented in the community; a reduced count must not demote them. This requires upstream state separate from the current count; `VenueV1` has no tier-history field.

## 4. Coverage Semantics & Strict `null` vs. `0` Invariant

Every community projection evaluates a four-state internal coverage status mapped onto `VenueV1.coverage`:

| Internal State | Condition | `coverage.complete` | `communityCommitCount` |
| --- | --- | --- | --- |
| `complete` | All linked public repos (`0..10`) synced cleanly at the same `repoSetGeneration` with a recorded watermark, age `<= 48h` and non-truncated history. | `true` | Non-negative integer (`>= 0`). `0` is valid **only** here (e.g., eligible contributor with 0 authored commits such as a bounty-only participant). |
| `partial` | One or more linked repos are still syncing, hit API rate limits, or returned truncated history. | `false` | **`null` for every person** (unknown, never `0`). |
| `stale` | Oldest successful repository watermark is more than 48 hours old or the repository generation changed since last sync. | `false` | **`null` for every person** (unknown, never `0`). |
| `error` | One or more linked repos failed sync (404, made private, upstream error). | `false` | **`null` for every person** (unknown, never `0`). |

> **Hard Invariant (`parseVenueV1`):** Whenever `coverage.complete === false`, every `person.communityCommitCount` MUST be `null`. Unknown history must never render as `0` commits or trigger a definitive venue size tier.

### Refresh Policy & Provenance
- **Refresh cadence:** Target a daily refresh; queue a recomputation on repository link/unlink or merged bounty PR. The provider resolves freshness and generation before supplying `syncStatus` to the reference reducer; a missing watermark cannot certify a completed repository scan.
- **Provenance:** Every projection records `coverage.policyVersion = "attribution-policy-v1"` and `coverage.lastSyncedAt` (UTC ISO-8601 timestamp of the oldest completed repo watermark in the snapshot, or `null` if no complete sync exists).

### Source mapping and feasibility check (2026-12-30)

Use [the documented DevLoot source snapshot](contracts.md) (`8dd22dd8`), not a guess at a deployed endpoint. `Project` ↔ `Repository` (`server/prisma/schema.prisma:42-101`) scopes the links. The contributor index (`:992-1017`) and participation query (`prisma-project-participation.ts:11-76`) provide candidate IDs, bounty participation and sync metadata, **not** a SHA ledger. The upstream worker must obtain reachable SHAs and resolved authors; a recent contributor sync alone cannot mean complete history.

Read-only GitHub GraphQL sample: `defaultBranchRef.target` → `Commit.history(first:100)` with `oid`, `parents.totalCount` and `authors(first:25){totalCount nodes{user{databaseId login}}}`. Use `user.databaseId` as the stable key and the current `login` for display. A null user is unresolved. Paginate both connections to exhaustion, pinning history to the initial head; an API error or truncated author list makes the scan incomplete. The reducer accepts one primary actor and the remaining actors as `coAuthors`.

| Public default branch (head prefix) | Commit rows examined / total | Initial requests | Unchanged-head check |
| --- | --- | --- | --- |
| LootTown (`21ae513d`) | 7 / 7 | 1 | 1 |
| AUREN (`4e93b93c`) | 54 / 54 | 1 | 1 |
| Dex223-UI (`5bd32851`) | 100 / 2,059 | 1 sampled; 21 history pages estimated | 1 |

Two non-merge commits in the last sample returned two resolved accounts each. No raw names or emails are needed in the fixture. An unchanged head permits reuse of reachability, **not** indefinite reuse of visibility, handle or attribution: periodically reconcile identities and deletions independently. At ten unchanged repositories, ten head probes per day look feasible; changed histories require paginated reconciliation, and quotas, retries and large repositories can exceed the 24h target. The 48h cutoff is a proposed safety bound, not a measured service guarantee.

## 5. Privacy & Public-Data Review

| Projected Field | Source | Classification | Privacy & Security Review |
| --- | --- | --- | --- |
| `community.id`, `community.name` | Public DevLoot project directory | Public metadata | Non-PII; already publicly listed. |
| `coverage.complete`, `coverage.lastSyncedAt`, `coverage.policyVersion` | DevLoot sync metadata | Public operational metadata | Exposes no tokens, internal stack traces, or private repo names. |
| `people[].githubId` | Public GitHub numeric user ID | Public identifier | Immutable public GitHub ID; avoids exposing emails or wallet addresses. |
| `people[].handle` | Public GitHub login | Public identifier | Public username only; updated on rename without creating duplicate records. |
| `people[].communityCommitCount` | Deduplicated public default-branch commit SHAs | Public aggregate | Derived strictly from **public** linked repos; private repos are rejected and never counted. `null` when incomplete. |
| `people[].eligible` | Policy filter (`!bot && !ghost && githubId > 0`) | Public boolean | No private account flags, KYC status, or wallet linkage exposed. |

**Excluded fields (never projected):** Git author/committer email addresses, EVM/Solana wallet addresses, IP/session metadata, private repository commits, and unverified `Co-authored-by` emails. Requires zero expansion of GitHub OAuth scopes beyond public read-only data.

**Display, correction and retention:** Show only the current handle, available count and sync status for each contributor; `githubId` and `eligible` are projection keys, not labels. Remove people from public view when their account is deleted or they have no qualifying public activity. For a correction or removal, contact a community maintainer with the public profile and community link; do not post private emails or credentials. Recheck GitHub's mapping and invalidate affected snapshots. Keep only the internal ID, repository/SHA memberships, sync metadata and earned band needed for reconciliation. Purge that state within 30 days of venue removal. These are proposed upstream obligations, not a claim that this stateless fixture implements storage or deletion.
