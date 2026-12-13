// ルール本体。画面にもCPUにも依存しない。
// カードは 0..51。マーク = floor(c/13)（0:♣ 1:♦ 2:♥ 3:♠）、数 = c%13（0:2 … 12:A）
(function (root) {
  const NT = 4;
  const MIN_LEVEL = 7;
  const MAX_LEVEL = 13;
  const suitOf = (c) => Math.floor(c / 13);
  const rankOf = (c) => c % 13;

  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function newGame(first, rng = Math.random) {
    return {
      phase: 'draft',
      deck: shuffle([...Array(52).keys()], rng),
      hands: [[], []],
      seen: [[], []], // 自分で中身を見て捨てたカード
      first,
      turn: first,
      bid: null, // {player, level, strain}
      passes: 0,
      history: [],
      leader: null,
      trick: [], // [{player, card}]
      tricks: [0, 0],
      taken: [[], []], // 取ったトリックの札
      played: [],
      voids: [[false, false, false, false], [false, false, false, false]],
      winner: null,
    };
  }

  // 配り：いま判断するカード
  const drawnCard = (g) => g.deck[0];

  // keep=true: 見たカードを取り、次の1枚は見ずに捨てる
  // keep=false: 見たカードを捨て、次の1枚を必ず取る
  function draft(g, keep) {
    if (g.phase !== 'draft') throw new Error('not drafting');
    const p = g.turn;
    const first = g.deck.shift();
    const second = g.deck.shift();
    if (keep) {
      g.hands[p].push(first);
    } else {
      g.seen[p].push(first);
      g.hands[p].push(second);
    }
    g.turn = 1 - p;
    if (g.deck.length === 0) {
      g.phase = 'bid';
      g.turn = g.first;
    }
    return { player: p, kept: keep, got: keep ? first : second };
  }

  const bidValue = (level, strain) => level * 5 + strain;

  function canBid(g, level, strain) {
    if (level < MIN_LEVEL || level > MAX_LEVEL) return false;
    return !g.bid || bidValue(level, strain) > bidValue(g.bid.level, g.bid.strain);
  }

  function placeBid(g, level, strain) {
    if (g.phase !== 'bid' || !canBid(g, level, strain)) throw new Error('bad bid');
    g.bid = { player: g.turn, level, strain };
    g.history.push({ player: g.turn, level, strain });
    g.turn = 1 - g.turn;
  }

  // 戻り値: 'play'（競り終了） / 'continue' / 'redeal'
  function pass(g) {
    if (g.phase !== 'bid') throw new Error('not bidding');
    g.history.push({ player: g.turn, pass: true });
    if (g.bid) {
      g.phase = 'play';
      g.leader = g.turn = g.bid.player;
      return 'play';
    }
    g.passes++;
    if (g.passes >= 2) return 'redeal';
    g.turn = 1 - g.turn;
    return 'continue';
  }

  function legalCards(g, p) {
    const hand = g.hands[p];
    if (g.trick.length !== 1) return hand.slice();
    const led = suitOf(g.trick[0].card);
    const follow = hand.filter((c) => suitOf(c) === led);
    return follow.length ? follow : hand.slice();
  }

  function beats(reply, lead, trump) {
    if (suitOf(reply) === suitOf(lead)) return rankOf(reply) > rankOf(lead);
    return suitOf(reply) === trump;
  }

  function playCard(g, card) {
    const p = g.turn;
    if (g.phase !== 'play' || g.trick.length >= 2 || !legalCards(g, p).includes(card)) {
      throw new Error('bad card');
    }
    if (g.trick.length === 1) {
      const led = suitOf(g.trick[0].card);
      if (suitOf(card) !== led) g.voids[p][led] = true;
    }
    g.hands[p].splice(g.hands[p].indexOf(card), 1);
    g.trick.push({ player: p, card });
    g.played.push(card);
    g.turn = 1 - p;
  }

  // 2枚出たトリックを回収する。勝った人を返す
  function collectTrick(g) {
    const [a, b] = g.trick;
    const w = beats(b.card, a.card, g.bid.strain) ? b.player : a.player;
    g.tricks[w]++;
    g.taken[w].push([a.card, b.card]);
    g.trick = [];
    g.leader = g.turn = w;
    const d = g.bid.player;
    if (g.tricks[d] >= g.bid.level) finish(g, d);
    else if (g.tricks[1 - d] > 13 - g.bid.level) finish(g, 1 - d);
    return w;
  }

  function finish(g, winner) {
    g.phase = 'over';
    g.winner = winner;
  }

  const api = {
    NT, MIN_LEVEL, MAX_LEVEL, suitOf, rankOf, shuffle, newGame, drawnCard, draft,
    bidValue, canBid, placeBid, pass, legalCards, beats, playCard, collectTrick,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Game = api;
})(this);
