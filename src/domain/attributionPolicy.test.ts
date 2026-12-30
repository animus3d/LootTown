import { describe, expect, it } from 'vitest';
import {
  ATTRIBUTION_POLICY_VERSION,
  evaluateCommunityAttribution,
  GITHUB_GHOST_ID,
  MAX_REPOS_PER_COMMUNITY,
} from './attributionPolicy.ts';

describe('attribution-policy-v1 synthetic cross-repository fixtures', () => {
  it('deduplicates a shared contributor and overlapping commit SHA across two linked repos', () => {
    const { coverageState, venue } = evaluateCommunityAttribution({
      community: { id: 42, name: 'Synthetic Audio Guild' },
      repositories: [
        { repositoryId: 101, slug: 'guild/core', isPublic: true, syncStatus: 'complete', syncedAt: '2026-11-18T10:00:00.000Z' },
        { repositoryId: 102, slug: 'guild/core-mirror', isPublic: true, syncStatus: 'complete', syncedAt: '2026-11-18T11:00:00.000Z' },
      ],
      commits: [
        {
          sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          repositoryId: 101,
          authorGithubId: 900001,
          authorHandle: 'loottown-synth-alice-old',
          authorType: 'User',
          committedAt: '2026-11-01T09:00:00.000Z',
        },
        {
          // Exact same SHA mirrored in repo 102 after handle rename
          sha: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
          repositoryId: 102,
          authorGithubId: 900001,
          authorHandle: 'loottown-synth-alice',
          authorType: 'User',
          committedAt: '2026-11-10T09:00:00.000Z',
        },
      ],
    });

    expect(coverageState).toBe('complete');
    expect(venue.coverage).toEqual({
      complete: true,
      lastSyncedAt: '2026-11-18T10:00:00.000Z',
      policyVersion: ATTRIBUTION_POLICY_VERSION,
    });
    expect(venue.people).toEqual([
      {
        githubId: 900001,
        handle: 'loottown-synth-alice',
        communityCommitCount: 1,
        eligible: true,
      },
    ]);
  });

  it('excludes bots, unlinked commits, ghost accounts, and merge commits', () => {
    const { venue } = evaluateCommunityAttribution({
      community: { id: 43, name: 'Synthetic Tooling Collective' },
      repositories: [
        { repositoryId: 201, slug: 'tools/cli', isPublic: true, syncStatus: 'complete', syncedAt: '2026-11-18T12:00:00.000Z' },
      ],
      commits: [
        { sha: '1111111111111111111111111111111111111111', repositoryId: 201, authorGithubId: 49699333, authorHandle: 'dependabot[bot]', authorType: 'Bot', committedAt: '2026-11-10T00:00:00.000Z' },
        { sha: '2222222222222222222222222222222222222222', repositoryId: 201, authorGithubId: null, authorHandle: null, committedAt: '2026-11-10T00:00:00.000Z' },
        { sha: '3333333333333333333333333333333333333333', repositoryId: 201, authorGithubId: GITHUB_GHOST_ID, authorHandle: 'ghost', authorType: 'User', committedAt: '2026-11-10T00:00:00.000Z' },
        { sha: '4444444444444444444444444444444444444444', repositoryId: 201, authorGithubId: 900002, authorHandle: 'loottown-synth-bob', authorType: 'User', parentCount: 2, committedAt: '2026-11-10T00:00:00.000Z' },
        { sha: '5555555555555555555555555555555555555555', repositoryId: 201, authorGithubId: 900002, authorHandle: 'loottown-synth-bob', authorType: 'User', parentCount: 1, committedAt: '2026-11-11T00:00:00.000Z' },
      ],
      knownEligibleParticipants: [
        { githubId: 900003, handle: 'loottown-synth-bounty-only' },
      ],
    });

    expect(venue.people).toEqual([
      { githubId: 900002, handle: 'loottown-synth-bob', communityCommitCount: 1, eligible: true },
      { githubId: 900003, handle: 'loottown-synth-bounty-only', communityCommitCount: 0, eligible: true },
    ]);
  });

  it('returns null commit counts (never 0) when repository coverage is partial, stale, or error', () => {
    for (const status of ['partial', 'stale', 'error'] as const) {
      const { coverageState, venue } = evaluateCommunityAttribution({
        community: { id: 44, name: 'Synthetic Incomplete Guild' },
        repositories: [
          { repositoryId: 301, slug: 'inc/a', isPublic: true, syncStatus: 'complete', syncedAt: '2026-11-18T12:00:00.000Z' },
          { repositoryId: 302, slug: 'inc/b', isPublic: true, syncStatus: status, syncedAt: null },
        ],
        commits: [
          { sha: '6666666666666666666666666666666666666666', repositoryId: 301, authorGithubId: 900004, authorHandle: 'loottown-synth-carol', committedAt: '2026-11-12T00:00:00.000Z' },
        ],
      });

      expect(coverageState).toBe(status);
      expect(venue.coverage.complete).toBe(false);
      expect(venue.people[0].communityCommitCount).toBeNull();
    }
  });

  it('rejects communities exceeding the 10-repository policy cap', () => {
    const repos = Array.from({ length: MAX_REPOS_PER_COMMUNITY + 1 }, (_, i) => ({
      repositoryId: 400 + i,
      slug: `org/repo-${i}`,
      isPublic: true,
      syncStatus: 'complete' as const,
      syncedAt: '2026-11-18T12:00:00.000Z',
    }));

    expect(() =>
      evaluateCommunityAttribution({
        community: { id: 45, name: 'Oversized Guild' },
        repositories: repos,
        commits: [],
      }),
    ).toThrow(/max 10 linked repositories/i);
  });

  it('counts resolved co-authors independently of missing attribution and linked mirrors', () => {
    const community = { id: 46, name: 'Synthetic Studio' };
    const repositories = [501, 502].map((repositoryId) => ({
      repositoryId, slug: `studio/r${repositoryId}`, isPublic: true,
      syncStatus: 'complete' as const, syncedAt: '2026-11-18T12:00:00.000Z',
    }));
    const shared = {
      sha: 'a'.repeat(40), repositoryId: 501, committedAt: '2026-11-10T00:00:00.000Z',
      authorGithubId: 900005, authorHandle: 'loottown-synth-erin',
      coAuthors: [
        { githubId: 900005, handle: 'loottown-synth-erin' },
        { githubId: 900006, handle: 'loottown-synth-finn' },
        { githubId: null, handle: null },
        { githubId: 900007, handle: 'loottown-synth[bot]' },
      ],
    };
    const commits = [
      shared, { ...shared, repositoryId: 502 },
      {
        ...shared, sha: 'b'.repeat(40), repositoryId: 502, authorGithubId: null, authorHandle: null,
        coAuthors: [{ githubId: 900006, handle: 'loottown-synth-finn' }],
      },
    ];

    const both = evaluateCommunityAttribution({ community, repositories, commits });
    expect(both.venue.people.map((p) => [p.githubId, p.communityCommitCount])).toEqual([[900005, 1], [900006, 2]]);
    expect(both.unresolvedCommitCount).toBe(2);
    expect(both.venue).not.toHaveProperty('unresolvedCommitCount');

    const unlinked = evaluateCommunityAttribution({ community, repositories: [repositories[0]], commits });
    expect(unlinked.venue.people.map((p) => p.communityCommitCount)).toEqual([1, 1]);
    expect(unlinked.unresolvedCommitCount).toBe(1);
  });

  it('does not certify a zero count without a completed repository watermark', () => {
    const result = evaluateCommunityAttribution({
      community: { id: 47, name: 'Synthetic Unsynced Studio' },
      repositories: [{ repositoryId: 601, slug: 'studio/r601', isPublic: true, syncStatus: 'complete', syncedAt: null }],
      commits: [],
      knownEligibleParticipants: [{ githubId: 900008, handle: 'loottown-synth-gale' }],
    });
    expect(result.coverageState).toBe('partial');
    expect(result.venue.people[0].communityCommitCount).toBeNull();
  });
});
