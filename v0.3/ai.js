// CPUの思考。自分の手札と、自分が見たカードだけを使う（相手の手札は覗かない）。
// 相手の手札を何通りも仮定して試し、いちばん成績の良い手を選ぶ。
(function (root) {
  const G = typeof module !== 'undefined' ? require('./game.js') : root.Game;
  const { suitOf, rankOf, NT } = G;

  const EXACT = 10; // 残りがこの枚数以下なら完全読み

  // ---- 手札はマークごとの13ビット ----
  const toMasks = (cards) => {
    const m = [0, 0, 0, 0];
    for (const c of cards) m[suitOf(c)] |= 1 << rankOf(c);
    return m;
  };
  const popcount = (x) => {
    let n = 0;
    for (; x; x &= x - 1) n++;
    return n;
  };
  const count = (h) => popcount(h[0]) + popcount(h[1]) + popcount(h[2]) + popcount(h[3]);
  const highest = (m) => 31 - Math.clz32(m);
  const lowest = (m) => highest(m & -m);

  // 連続するカードは同じ価値なので1枚だけ試す（強い順）
  function distinct(mine, other) {
    const out = [];
    let prevMine = false;
    for (let r = 12; r >= 0; r--) {
      const b = 1 << r;
      if (mine & b) {
        if (!prevMine) out.push(r);
        prevMine = true;
      } else if (other & b) {
        prevMine = false;
      }
    }
    return out;
  }

  // ---- 完全読み ----
  function makeSolver(trump) {
    const memo = new Map();

    function key(L, O) {
      let a = 0, b = 0;
      for (let s = 0; s < 4; s++) {
        let v = 1;
        let u = L[s] | O[s];
        while (u) {
          const bit = 1 << highest(u);
          v = v * 2 + (L[s] & bit ? 0 : 1);
          u ^= bit;
        }
        if (s < 2) a = a * 16384 + v;
        else b = b * 16384 + v;
      }
      return a + '.' + b;
    }

    // リードする側がこれから取るトリック数
    function solve(L, O, n, alpha, beta) {
      if (n === 0) return 0;
      if (alpha >= n) return n;
      if (beta <= 0) return 0;
      const k = key(L, O);
      let e = memo.get(k);
      if (e) {
        if (e[0] >= beta) return e[0];
        if (e[1] <= alpha) return e[1];
        if (e[0] === e[1]) return e[0];
        alpha = Math.max(alpha, e[0]);
        beta = Math.min(beta, e[1]);
      }
      const a0 = alpha;
      let best = -1;
      outer: for (let s = 0; s < 4; s++) {
        for (const r of distinct(L[s], O[s])) {
          const v = lead(L, O, n, s, r, alpha, beta);
          if (v > best) best = v;
          if (best > alpha) alpha = best;
          if (alpha >= beta) break outer;
        }
      }
      if (!e) memo.set(k, (e = [0, n]));
      if (best <= a0) e[1] = Math.min(e[1], best);
      else if (best >= beta) e[0] = Math.max(e[0], best);
      else e[0] = e[1] = best;
      return best;
    }

    // L が (s,r) を出したときの L 側の取れる数（相手は最小化）
    function lead(L, O, n, s, r, alpha, beta) {
      const L2 = L.slice();
      L2[s] &= ~(1 << r);
      let worst = n + 1;
      for (let t = 0; t < 4; t++) {
        if (O[s] && t !== s) continue;
        for (const q of distinct(O[t], L2[t])) {
          const v = reply(L2, O, n, s, r, t, q, alpha, Math.min(beta, worst));
          if (v < worst) worst = v;
          if (worst <= alpha) return worst;
        }
      }
      return worst;
    }

    // リードされた札(s,r)に O が (t,q) で応じたときの L 側の数。L は出した札を除いた手札
    function reply(L, O, n, s, r, t, q, alpha, beta) {
      const O2 = O.slice();
      O2[t] &= ~(1 << q);
      const oWins = t === s ? q > r : t === trump;
      if (oWins) return n - 1 - solve(O2, L, n - 1, n - 1 - beta, n - 1 - alpha);
      return 1 + solve(L, O2, n - 1, alpha - 1, beta - 1);
    }

    return { solve, lead, reply };
  }

  // ---- 簡易な打ち方（先読み用） ----
  function pickLead(L, O, trump) {
    // 相手に負けない札があれば出す
    for (let s = 0; s < 4; s++) {
      if (!L[s]) continue;
      const top = highest(L[s]);
      const ruffable = trump !== NT && s !== trump && !O[s] && O[trump];
      if (!ruffable && (!O[s] || highest(O[s]) < top)) return [s, top];
    }
    let best = -1, len = -1;
    for (let s = 0; s < 4; s++) {
      if (!L[s]) continue;
      const l = popcount(L[s]) - (s === trump ? 0.5 : 0);
      if (l > len) { len = l; best = s; }
    }
    return [best, lowest(L[best])];
  }

  function pickReply(O, s, r, trump) {
    if (O[s]) {
      const above = O[s] & ~((2 << r) - 1);
      return [s, above ? lowest(above) : lowest(O[s])];
    }
    if (trump !== NT && O[trump]) return [trump, lowest(O[trump])];
    let best = -1, low = 99;
    for (let t = 0; t < 4; t++) {
      if (O[t] && lowest(O[t]) < low) { low = lowest(O[t]); best = t; }
    }
    return [best, low];
  }

  // L がリードする局面から、L 側が取るトリック数を見積もる
  function playout(L, O, n, trump, solver) {
    let a = L.slice(), b = O.slice();
    let score = 0, mine = true;
    while (n > EXACT) {
      const [s, r] = pickLead(a, b, trump);
      const [t, q] = pickReply(b, s, r, trump);
      a[s] &= ~(1 << r);
      b[t] &= ~(1 << q);
      const replyWins = t === s ? q > r : t === trump;
      const leaderWon = !replyWins;
      if (leaderWon === mine) score++;
      if (replyWins) { [a, b] = [b, a]; mine = !mine; }
      n--;
    }
    const rest = solver.solve(a, b, n, -1, n + 1);
    return score + (mine ? rest : n - rest);
  }

  // ---- 相手の手札の推定 ----
  function unknownCards(g, p) {
    const known = new Set([...g.hands[p], ...g.seen[p], ...g.played]);
    const out = [];
    for (let c = 0; c < 52; c++) {
      if (!known.has(c) && !g.voids[1 - p][suitOf(c)]) out.push(c);
    }
    return out;
  }

  // 相手は良い札を選んで取っているので、強い札ほど持たれやすくする
  function sampleHand(pool, size, rng) {
    return pool
      .map((c) => [c, Math.pow(rng(), 1 / (1 + rankOf(c) * 0.12))])
      .sort((x, y) => y[1] - x[1])
      .slice(0, size)
      .map((x) => x[0]);
  }

  // ---- 配り ----
  function chooseDraft(g, p) {
    const c = G.drawnCard(g);
    const hand = g.hands[p];
    const len = hand.filter((x) => suitOf(x) === suitOf(c)).length;
    // 次の1枚の期待値より良ければ取る
    const value = rankOf(c) + Math.max(0, len - 2) * 1.2;
    return value >= 7.5;
  }

  // ---- ビッド ----
  // マーク（切り札）ごとに、自分が宣言者になった場合の取れる数の分布を調べる
  function estimate(g, p, rng = Math.random, samples = 48) {
    const mine = toMasks(g.hands[p]);
    const pool = unknownCards(g, p);
    const hands = [];
    for (let i = 0; i < samples; i++) hands.push(toMasks(sampleHand(pool, 13, rng)));
    const result = [];
    for (let strain = 0; strain <= NT; strain++) {
      const solver = makeSolver(strain);
      result.push(hands.map((o) => playout(mine, o, 13, strain, solver)));
    }
    return result;
  }

  // 戻り値: {level, strain} または null（パス）
  function chooseBid(g, p, rng = Math.random) {
    const est = estimate(g, p, rng);
    const chance = (strain, level) => est[strain].filter((t) => t >= level).length / est[strain].length;
    let best = null;
    for (let level = G.MIN_LEVEL; level <= G.MAX_LEVEL && !best; level++) {
      let top = 0.6;
      for (let strain = 0; strain <= NT; strain++) {
        if (!G.canBid(g, level, strain)) continue;
        const pr = chance(strain, level);
        if (pr >= top) { top = pr; best = { level, strain }; }
      }
    }
    return best;
  }

  // ---- カードを出す ----
  function chooseCard(g, p, rng = Math.random) {
    const legal = G.legalCards(g, p);
    if (legal.length === 1) return legal[0];
    const trump = g.bid.strain;
    const declarer = g.bid.player;
    // この後の自分の目標トリック数
    const target = (p === declarer ? g.bid.level : 14 - g.bid.level) - g.tricks[p];
    const mine = toMasks(g.hands[p]);
    const n = g.hands[p].length;
    const following = g.trick.length === 1;
    const oppSize = g.hands[1 - p].length;
    const pool = unknownCards(g, p);
    const samples = n <= EXACT ? 40 : 30;
    const score = legal.map(() => 0);
    const solver = makeSolver(trump);

    for (let i = 0; i < samples; i++) {
      const opp = toMasks(sampleHand(pool, oppSize, rng));
      legal.forEach((card, k) => {
        const s = suitOf(card), r = rankOf(card);
        const a = mine.slice();
        a[s] &= ~(1 << r);
        let tricks;
        if (following) {
          const win = G.beats(card, g.trick[0].card, trump);
          // 応じた後は両者の手札が同じ枚数になる
          const rest = n - 1;
          const leaderMine = win;
          const L = leaderMine ? a : opp;
          const O = leaderMine ? opp : a;
          const v = rest <= EXACT ? solver.solve(L, O, rest, -1, rest + 1) : playout(L, O, rest, trump, solver);
          tricks = (win ? 1 : 0) + (leaderMine ? v : rest - v);
        } else if (n <= EXACT) {
          tricks = solver.lead(mine, opp, n, s, r, -1, n + 1);
        } else {
          const [t, q] = pickReply(opp, s, r, trump);
          const b = opp.slice();
          b[t] &= ~(1 << q);
          const oppWins = t === s ? q > r : t === trump;
          const rest = n - 1;
          const v = playout(oppWins ? b : a, oppWins ? a : b, rest, trump, solver);
          tricks = oppWins ? rest - v : 1 + v;
        }
        score[k] += (tricks >= target ? 1 : 0) + tricks * 0.03;
      });
    }
    // 同点なら弱い札を残さず使う
    let best = 0;
    const weight = (c) => rankOf(c) + (suitOf(c) === trump ? 13 : 0);
    for (let k = 1; k < legal.length; k++) {
      const d = score[k] - score[best];
      if (d > 1e-9 || (d > -1e-9 && weight(legal[k]) < weight(legal[best]))) best = k;
    }
    return legal[best];
  }

  const api = { chooseDraft, chooseBid, chooseCard, makeSolver, toMasks, count, estimate };
  if (typeof module !== 'undefined') module.exports = api;
  else root.AI = api;
})(this);
