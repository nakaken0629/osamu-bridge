// node test.js で実行する
const assert = require('assert');
const G = require('./game.js');
const AI = require('./ai.js');

let seed = 1;
const rng = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

// 完全読みを、工夫なしの総当たりと突き合わせる
function brute(L, O, trump) {
  if (!L.length) return 0;
  let best = 0;
  for (const a of L) {
    const follow = O.filter((c) => G.suitOf(c) === G.suitOf(a));
    let worst = 99;
    for (const b of follow.length ? follow : O) {
      const L2 = L.filter((c) => c !== a);
      const O2 = O.filter((c) => c !== b);
      const v = G.beats(b, a, trump) ? L2.length - brute(O2, L2, trump) : 1 + brute(L2, O2, trump);
      worst = Math.min(worst, v);
    }
    best = Math.max(best, worst);
  }
  return best;
}
for (let i = 0; i < 400; i++) {
  const deck = G.shuffle([...Array(52).keys()], rng);
  const n = 2 + (i % 4);
  const L = deck.slice(0, n), O = deck.slice(n, 2 * n);
  const trump = i % 5;
  const got = AI.makeSolver(trump).solve(AI.toMasks(L), AI.toMasks(O), n, -1, n + 1);
  assert.strictEqual(got, brute(L, O, trump), `solver ${i}`);
}

// CPU同士で最後まで遊ぶ
const slowest = { bid: 0, card: 0 };
let games = 0, made = 0, redeals = 0;
const timed = (k, f) => {
  const t = Date.now();
  const r = f();
  slowest[k] = Math.max(slowest[k], Date.now() - t);
  return r;
};
while (games < 40) {
  const g = G.newGame(games % 2, rng);
  while (g.phase === 'draft') G.draft(g, AI.chooseDraft(g, g.turn));
  assert.strictEqual(g.hands[0].length, 13);
  assert.strictEqual(g.hands[1].length, 13);
  let redeal = false;
  while (g.phase === 'bid') {
    const b = timed('bid', () => AI.chooseBid(g, g.turn, rng));
    if (b) G.placeBid(g, b.level, b.strain);
    else if (G.pass(g) === 'redeal') { redeal = true; break; }
  }
  if (redeal) { redeals++; assert(redeals < 100); continue; }
  while (g.phase === 'play') {
    G.playCard(g, timed('card', () => AI.chooseCard(g, g.turn, rng)));
    if (g.trick.length === 2) G.collectTrick(g);
  }
  assert(g.winner === 0 || g.winner === 1);
  for (const p of [0, 1]) assert.strictEqual(g.taken[p].length, g.tricks[p]);
  games++;
  if (g.winner === g.bid.player) made++;
}
console.log('OK', { games, made, redeals, slowestMs: slowest });
