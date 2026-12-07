import { describe, expect, it } from 'vitest';
import {
  createBlindTournament,
  exportBlindVoteHtml,
  recordTournamentVote,
  resolveBlindContestant,
  type BlindEntryInput,
} from '../blind-tournament';

function makeEntries(count: number): BlindEntryInput[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `entry-${i + 1}`,
    realLabel: `Secret Look ${String.fromCharCode(65 + i)}`,
    realDetails: `deltaH=${i * 15}deg`,
    thumbnailDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
  }));
}

describe('blind-tournament engine & offline HTML exporter', () => {
  it('runs a full 8-entry A–H elimination bracket to a single winner with hidden labels', () => {
    const entries = makeEntries(8);
    let state = createBlindTournament(entries, 42);

    expect(state.contestants.length).toBe(8);
    expect(state.completed).toBe(false);
    expect(state.matches.length).toBe(4); // Round 1: 4 matches

    // Verify aliases never expose real labels
    for (const c of state.contestants) {
      expect(c.blindAlias).toMatch(/^Option #\d+$/);
      expect(c.blindAlias).not.toContain('Secret Look');
    }

    let voteCount = 0;
    while (!state.completed && state.activeMatchId) {
      const match = state.matches.find((m) => m.matchId === state.activeMatchId)!;
      state = recordTournamentVote(state, match.matchId, match.leftBlindId);
      voteCount++;
    }

    expect(voteCount).toBe(7); // Single elimination of 8 = 7 matches
    expect(state.completed).toBe(true);
    expect(state.winnerBlindId).not.toBeNull();
    expect(state.rankings.length).toBe(8);
    expect(state.rankings[0]).toBe(state.winnerBlindId);

    const winner = resolveBlindContestant(state, state.winnerBlindId!);
    expect(winner?.realLabel).toContain('Secret Look');
  });

  it('handles non-power-of-two brackets (e.g. 6 Game Art Mood Keys) cleanly with byes', () => {
    const moodEntries = makeEntries(6);
    let state = createBlindTournament(moodEntries, 99);

    expect(state.contestants.length).toBe(6);
    expect(state.matches.length).toBe(3); // Round 1: 3 pairs -> 3 winners

    let voteCount = 0;
    while (!state.completed && state.activeMatchId) {
      const match = state.matches.find((m) => m.matchId === state.activeMatchId)!;
      state = recordTournamentVote(state, match.matchId, match.rightBlindId);
      voteCount++;
    }

    expect(voteCount).toBe(5); // Single elimination of 6 = 5 matches
    expect(state.completed).toBe(true);
    expect(new Set(state.rankings).size).toBe(6);
  });

  it('exports a 100% self-contained offline HTML voting file with XSS escaping', () => {
    const entries: BlindEntryInput[] = [
      {
        id: 'var-a',
        realLabel: '<script>alert(1)</script> Variant A',
        realDetails: 'Warm key',
        thumbnailDataUrl: 'data:image/png;base64,AAAA',
      },
      {
        id: 'var-b',
        realLabel: 'Variant B',
        realDetails: 'Cool key',
        thumbnailDataUrl: 'data:image/png;base64,BBBB',
      },
    ];

    const html = exportBlindVoteHtml(entries, {
      title: 'Team Vote <2026>',
      seed: 7,
    });

    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Team Vote &lt;2026&gt;');
    // Embedded script JSON escapes `<` so `</script>` cannot break out
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('\\u003cscript\\u003e');
    // Zero external network assets
    expect(html).not.toMatch(/https?:\/\//i);
  });
});
