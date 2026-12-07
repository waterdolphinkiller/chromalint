/**
 * @module lib/blind-tournament
 * Blind A/B elimination tournament engine for Character Lab A–H variants or
 * Game Art 6 Mood Keys. Strips labels & numeric parameters during voting to
 * prevent anchoring bias, and exports a 100% self-contained offline HTML voting
 * file teams can open in any browser.
 */

export interface BlindEntryInput {
  /** Real internal ID (e.g. variant ID or mood key ID). */
  id: string;
  /** Real human-readable label (hidden until tournament completes!). */
  realLabel: string;
  /** Optional subtitle/parameters summary revealed only after voting. */
  realDetails?: string;
  /** Optional data URL thumbnail (`data:image/png;base64,...`) for visual comparison. */
  thumbnailDataUrl?: string;
}

export interface BlindContestant {
  /** Opaque blind token (e.g. `blind-1`) shown during matches. */
  blindId: string;
  /** Neutral blind alias (e.g. `Option #1`). */
  blindAlias: string;
  /** Real internal ID — kept hidden in UI until reveal. */
  realId: string;
  realLabel: string;
  realDetails?: string;
  thumbnailDataUrl?: string;
}

export interface TournamentMatch {
  matchId: string;
  round: number;
  indexInRound: number;
  leftBlindId: string;
  rightBlindId: string;
  winnerBlindId: string | null;
}

export interface BlindTournamentState {
  contestants: BlindContestant[];
  /** Ordered list of all matches across active & completed rounds. */
  matches: TournamentMatch[];
  currentRound: number;
  /** Next undecided match ID, or `null` if tournament is complete. */
  activeMatchId: string | null;
  completed: boolean;
  winnerBlindId: string | null;
  /** Ordered from 1st place (winner) down to earliest eliminated contestants. */
  rankings: string[];
  /** Tracks elimination round per blindId (higher = lasted longer). */
  eliminatedInRound: Record<string, number>;
  /** Internal queue of contestants waiting for the next round (including byes). */
  nextRoundQueue: string[];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithSeed<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  const rand = mulberry32(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildRoundMatches(
  pool: string[],
  round: number,
): { matches: TournamentMatch[]; byeIds: string[] } {
  const matches: TournamentMatch[] = [];
  const byeIds: string[] = [];
  let idx = 0;

  for (let i = 0; i < pool.length; i += 2) {
    if (i + 1 < pool.length) {
      matches.push({
        matchId: `r${round}-m${idx}`,
        round,
        indexInRound: idx,
        leftBlindId: pool[i],
        rightBlindId: pool[i + 1],
        winnerBlindId: null,
      });
      idx++;
    } else {
      // Odd contestant receives a bye straight to the next round
      byeIds.push(pool[i]);
    }
  }
  return { matches, byeIds };
}

/**
 * Initialize a blind single-elimination A/B tournament from 2–8 entries.
 * Labels and details are replaced with neutral blind aliases (`Option #1`..`#N`).
 */
export function createBlindTournament(
  entries: readonly BlindEntryInput[],
  seed = Date.now(),
): BlindTournamentState {
  if (entries.length < 2) {
    throw new Error('Blind tournament requires at least 2 entries.');
  }

  const shuffled = shuffleWithSeed(entries, seed);
  const contestants: BlindContestant[] = shuffled.map((entry, idx) => ({
    blindId: `blind-${idx + 1}`,
    blindAlias: `Option #${idx + 1}`,
    realId: entry.id,
    realLabel: entry.realLabel,
    realDetails: entry.realDetails,
    thumbnailDataUrl: entry.thumbnailDataUrl,
  }));

  const pool = contestants.map((c) => c.blindId);
  const { matches, byeIds } = buildRoundMatches(pool, 1);

  return {
    contestants,
    matches,
    currentRound: 1,
    activeMatchId: matches[0]?.matchId ?? null,
    completed: false,
    winnerBlindId: null,
    rankings: [],
    eliminatedInRound: {},
    nextRoundQueue: byeIds,
  };
}

/**
 * Record a blind A/B vote for `matchId`, advancing the winner and automatically
 * generating the next bracket round (or finalizing rankings) when a round finishes.
 */
export function recordTournamentVote(
  state: BlindTournamentState,
  matchId: string,
  winnerBlindId: string,
): BlindTournamentState {
  if (state.completed) return state;

  const target = state.matches.find((m) => m.matchId === matchId);
  if (!target) {
    throw new Error(`Unknown tournament match: ${matchId}`);
  }
  if (target.winnerBlindId !== null) {
    throw new Error(`Match ${matchId} already has a recorded vote.`);
  }
  if (winnerBlindId !== target.leftBlindId && winnerBlindId !== target.rightBlindId) {
    throw new Error(`Contestant ${winnerBlindId} is not in match ${matchId}.`);
  }

  const loserBlindId =
    winnerBlindId === target.leftBlindId ? target.rightBlindId : target.leftBlindId;

  const updatedMatches = state.matches.map((m) =>
    m.matchId === matchId ? { ...m, winnerBlindId } : m,
  );
  const eliminatedInRound: Record<string, number> = {
    ...state.eliminatedInRound,
    [loserBlindId]: target.round,
  };
  const nextRoundQueue = [...state.nextRoundQueue, winnerBlindId];

  // Check if current round still has undecided matches
  const remainingInRound = updatedMatches.find(
    (m) => m.round === state.currentRound && m.winnerBlindId === null,
  );
  if (remainingInRound) {
    return {
      ...state,
      matches: updatedMatches,
      eliminatedInRound,
      nextRoundQueue,
      activeMatchId: remainingInRound.matchId,
    };
  }

  // Current round finished: check if we have a single champion!
  if (nextRoundQueue.length === 1) {
    const champion = nextRoundQueue[0];
    const rankings = [
      champion,
      ...state.contestants
        .map((c) => c.blindId)
        .filter((id) => id !== champion)
        .sort((a, b) => (eliminatedInRound[b] ?? 0) - (eliminatedInRound[a] ?? 0)),
    ];
    return {
      ...state,
      matches: updatedMatches,
      eliminatedInRound,
      nextRoundQueue: [],
      activeMatchId: null,
      completed: true,
      winnerBlindId: champion,
      rankings,
    };
  }

  // Otherwise spawn next round
  const nextRound = state.currentRound + 1;
  const { matches: newRoundMatches, byeIds } = buildRoundMatches(nextRoundQueue, nextRound);
  return {
    ...state,
    matches: [...updatedMatches, ...newRoundMatches],
    currentRound: nextRound,
    eliminatedInRound,
    nextRoundQueue: byeIds,
    activeMatchId: newRoundMatches[0]?.matchId ?? null,
  };
}

/** Retrieve the real contestant record for a given `blindId` (for post-vote reveal). */
export function resolveBlindContestant(
  state: BlindTournamentState,
  blindId: string,
): BlindContestant | undefined {
  return state.contestants.find((c) => c.blindId === blindId);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeScriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

export interface BlindVoteHtmlOptions {
  title?: string;
  subtitle?: string;
  seed?: number;
}

/**
 * Generates a 100% self-contained offline static HTML voting file for team review.
 * Contains zero external CDN requests — teams can open the `.html` locally in any browser,
 * run the blind A/B elimination bracket, reveal labels at the end, and download vote JSON.
 */
export function exportBlindVoteHtml(
  entries: readonly BlindEntryInput[],
  options: BlindVoteHtmlOptions = {},
): string {
  if (entries.length < 2) {
    throw new Error('Cannot export blind vote HTML with fewer than 2 entries.');
  }

  const initial = createBlindTournament(entries, options.seed ?? 1337);
  const title = escapeHtml(options.title || 'ChromaLint Blind A/B Color Vote');
  const subtitle = escapeHtml(
    options.subtitle ||
      'Labels & slider parameters are hidden until voting finishes to eliminate bias.',
  );

  const safeDataJson = escapeScriptJson(initial.contestants);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #18181b; color: #ececf1; font-family: system-ui, -apple-system, sans-serif; min-height: 100vh; display: flex; flex-direction: column; }
  header { padding: 20px 28px; border-bottom: 1px solid #383842; display: flex; justify-content: space-between; align-items: center; gap: 16px; }
  h1 { margin: 0; font-size: 20px; }
  .sub { margin: 4px 0 0; color: #a1a1aa; font-size: 13px; }
  main { flex: 1; padding: 24px 28px; max-width: 1280px; width: 100%; margin: 0 auto; }
  .arena { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px; margin-top: 16px; }
  .card { background: #222226; border: 2px solid #383842; border-radius: 14px; padding: 16px; cursor: pointer; transition: border-color .15s, transform .15s; display: flex; flex-direction: column; gap: 12px; }
  .card:hover { border-color: #38bdf8; transform: translateY(-2px); }
  .thumb { width: 100%; aspect-ratio: 4 / 3; object-fit: contain; background: #3a3a3a; border-radius: 10px; }
  .alias { font-weight: 700; font-size: 16px; display: flex; justify-content: space-between; align-items: center; }
  .btn { background: #38bdf8; color: #09090b; border: none; border-radius: 8px; padding: 10px 16px; font-weight: 700; cursor: pointer; }
  .btn-sec { background: #2a2a30; color: #ececf1; border: 1px solid #383842; border-radius: 8px; padding: 10px 16px; font-weight: 600; cursor: pointer; }
  .rank-list { list-style: none; padding: 0; margin: 16px 0; display: grid; gap: 10px; }
  .rank-item { background: #222226; border: 1px solid #383842; border-radius: 10px; padding: 12px 16px; display: flex; align-items: center; gap: 16px; }
  .rank-item img { width: 72px; height: 54px; object-fit: contain; background: #3a3a3a; border-radius: 6px; }
  .badge { font-family: ui-monospace, monospace; font-size: 12px; padding: 4px 8px; border-radius: 6px; background: #2a2a30; color: #38bdf8; }
</style>
</head>
<body>
<header>
  <div>
    <h1>${title}</h1>
    <p class="sub">${subtitle}</p>
  </div>
  <div id="status" class="badge">Round 1</div>
</header>
<main id="app"></main>
<script>
(function(){
  const contestants = ${safeDataJson};
  const byId = Object.fromEntries(contestants.map(c => [c.blindId, c]));
  let round = 1;
  let pool = contestants.map(c => c.blindId);
  let pairs = [];
  let nextPool = [];
  let pairIdx = 0;
  const eliminated = {};
  const history = [];

  function startRound(list) {
    pairs = [];
    nextPool = [];
    pairIdx = 0;
    for (let i = 0; i < list.length; i += 2) {
      if (i + 1 < list.length) pairs.push([list[i], list[i + 1]]);
      else nextPool.push(list[i]);
    }
  }

  function pick(winnerId, loserId) {
    history.push({ round, winnerId, loserId });
    eliminated[loserId] = round;
    nextPool.push(winnerId);
    pairIdx++;
    if (pairIdx >= pairs.length) {
      if (nextPool.length === 1) {
        renderDone(nextPool[0]);
        return;
      }
      round++;
      startRound(nextPool);
    }
    renderMatch();
  }

  function renderMatch() {
    const [leftId, rightId] = pairs[pairIdx];
    const left = byId[leftId];
    const right = byId[rightId];
    document.getElementById('status').textContent = 'Round ' + round + ' • Match ' + (pairIdx + 1) + '/' + pairs.length;
    const app = document.getElementById('app');
    app.innerHTML = '';
    const arena = document.createElement('div');
    arena.className = 'arena';
    [left, right].forEach((c, idx) => {
      const other = idx === 0 ? right : left;
      const card = document.createElement('div');
      card.className = 'card';
      card.onclick = () => pick(c.blindId, other.blindId);
      if (c.thumbnailDataUrl) {
        const img = document.createElement('img');
        img.className = 'thumb';
        img.src = c.thumbnailDataUrl;
        img.alt = c.blindAlias;
        card.appendChild(img);
      }
      const row = document.createElement('div');
      row.className = 'alias';
      row.textContent = c.blindAlias;
      const btn = document.createElement('span');
      btn.className = 'badge';
      btn.textContent = 'Vote';
      row.appendChild(btn);
      card.appendChild(row);
      arena.appendChild(card);
    });
    app.appendChild(arena);
  }

  function renderDone(championId) {
    document.getElementById('status').textContent = 'Voting Complete';
    const ranked = [championId].concat(
      contestants.map(c => c.blindId).filter(id => id !== championId)
        .sort((a, b) => (eliminated[b] || 0) - (eliminated[a] || 0))
    );
    const app = document.getElementById('app');
    app.innerHTML = '<h2>Blind Bracket Results (Labels Revealed)</h2>';
    const ul = document.createElement('ul');
    ul.className = 'rank-list';
    ranked.forEach((id, idx) => {
      const c = byId[id];
      const li = document.createElement('li');
      li.className = 'rank-item';
      if (c.thumbnailDataUrl) {
        const img = document.createElement('img');
        img.src = c.thumbnailDataUrl;
        li.appendChild(img);
      }
      const info = document.createElement('div');
      info.innerHTML = '<strong>#' + (idx + 1) + ' ' + c.realLabel.replace(/</g, '&lt;') + '</strong>' +
        '<div class="sub">' + c.blindAlias + (c.realDetails ? ' • ' + c.realDetails.replace(/</g, '&lt;') : '') + '</div>';
      li.appendChild(info);
      ul.appendChild(li);
    });
    app.appendChild(ul);
    const dl = document.createElement('button');
    dl.className = 'btn';
    dl.textContent = 'Download Vote JSON';
    dl.onclick = () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        winner: byId[championId],
        rankings: ranked.map(id => byId[id].realId),
        votes: history
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'chromalint-blind-vote-result.json';
      a.click();
    };
    app.appendChild(dl);
  }

  startRound(pool);
  renderMatch();
})();
</script>
</body>
</html>`;
}
