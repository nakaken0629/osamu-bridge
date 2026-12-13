// 画面と進行。あなた = 0、CPU = 1
(function () {
  const ME = 0, CPU = 1;
  const NAMES = ['あなた', 'CPU'];
  const SUITS = ['♣︎', '♦︎', '♥︎', '♠︎'];
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const HAND_ORDER = [3, 2, 0, 1]; // ♠♥♣♦（赤黒を交互に）

  let g;
  let first = Math.random() < 0.5 ? ME : CPU;
  let token = 0; // 「最初から」で古いタイマーを無効にする
  let selected = null;
  let newCard = null;
  let bidLevel = 7, bidStrain = null;

  const $ = (id) => document.getElementById(id);
  const isRed = (s) => s === 1 || s === 2;
  const strainName = (s) => (s === Game.NT ? 'NT' : SUITS[s]);
  const bidName = (b) => `${b.level}${strainName(b.strain)}`;
  const cardName = (c) => SUITS[Game.suitOf(c)] + RANKS[Game.rankOf(c)];

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function button(text, onClick, cls) {
    const b = el('button', cls, text);
    b.onclick = onClick;
    return b;
  }
  function cardEl(c, cls = '', tag = 'div') {
    const s = Game.suitOf(c);
    const e = el(tag, `card ${isRed(s) ? 'red' : ''} ${cls}`);
    e.append(el('span', '', RANKS[Game.rankOf(c)]), el('i', '', SUITS[s]));
    e.setAttribute('aria-label', cardName(c));
    return e;
  }
  function group(cls, ...children) {
    const d = el('div', cls);
    d.append(...children);
    return d;
  }
  const table = (...children) => $('table').replaceChildren(...children);
  const message = (t) => { $('message').textContent = t; };

  function later(ms, fn) {
    const t = token;
    setTimeout(() => { if (t === token) fn(); }, ms);
  }

  // ---- 共通の表示 ----
  function renderInfo() {
    const tricks = (p) => (g.phase === 'play' || g.phase === 'over' ? `<b>${g.tricks[p]}</b> トリック` : `手札 <b>${g.hands[p].length}</b>`);
    $('cpu-info').innerHTML = `CPU<br>${tricks(CPU)}`;
    $('my-info').innerHTML = `あなた<br>${tricks(ME)}`;
    let text = '';
    if (g.phase === 'draft') text = `配り<br>山札 <b>${g.deck.length}</b>`;
    else if (g.phase === 'bid') text = g.bid ? `現在のビッド<br><b>${bidName(g.bid)}</b>（${NAMES[g.bid.player]}）` : 'ビッド';
    else {
      const need = g.bid.player === ME ? g.bid.level : 14 - g.bid.level;
      text = `<b>${bidName(g.bid)}</b>（${NAMES[g.bid.player]}の宣言）<br>あなたは${need}トリックで勝ち`;
    }
    $('contract').innerHTML = text;
  }

  function renderHand(onPlay) {
    const hand = g.hands[ME].slice().sort((a, b) =>
      HAND_ORDER.indexOf(Game.suitOf(a)) - HAND_ORDER.indexOf(Game.suitOf(b)) || b - a);
    const legal = onPlay ? Game.legalCards(g, ME) : null;
    const rows = hand.length > 7 ? [hand.slice(0, Math.ceil(hand.length / 2)), hand.slice(Math.ceil(hand.length / 2))] : [hand];
    $('hand').replaceChildren(...rows.map((row) => group('row', ...row.map((c) => {
      const ok = legal && legal.includes(c);
      const cls = `${legal && !ok ? 'dim' : ''} ${selected === c ? 'selected' : ''} ${newCard === c ? 'new' : ''}`;
      const e = cardEl(c, cls, 'button');
      e.disabled = !ok;
      if (ok) {
        e.onclick = () => {
          if (selected === c) onPlay(c);
          else { selected = c; renderHand(onPlay); }
        };
      }
      return e;
    }))));
  }

  // ---- 配り ----
  function draftStep() {
    renderInfo();
    renderHand();
    if (g.phase === 'bid') return startBid();
    if (g.turn === CPU) {
      table(el('div', 'card big back'));
      message('CPUがカードを選んでいます…');
      return later(700, () => {
        const r = Game.draft(g, AI.chooseDraft(g, CPU));
        message(r.kept ? 'CPUはめくったカードを取りました' : 'CPUはめくったカードを捨て、次の1枚を取りました');
        renderInfo();
        later(900, draftStep);
      });
    }
    const c = Game.drawnCard(g);
    const decide = (keep) => {
      const r = Game.draft(g, keep);
      newCard = r.got;
      renderInfo();
      renderHand();
      if (keep) {
        table(el('div', 'card big back'));
        message(`${cardName(c)} を取りました。次の1枚は見ずに捨てました`);
        later(1100, draftStep);
      } else {
        table(cardEl(r.got, 'big'), button('次へ', draftStep));
        message(`${cardName(c)} を捨てて、${cardName(r.got)} が手札に入りました`);
      }
    };
    table(cardEl(c, 'big'), group('buttons',
      button('取る', () => decide(true)),
      button('捨てる', () => decide(false), 'sub')));
    message('取ると次の1枚は見ずに捨てます。捨てると次の1枚が手札になります');
  }

  // ---- ビッド ----
  function startBid() {
    newCard = null;
    bidStep();
  }

  function historyEl() {
    const text = g.history.map((h) => `${NAMES[h.player]}：${h.pass ? 'パス' : bidName(h)}`).join('　→　');
    return el('div', 'history', text);
  }

  function bidStep() {
    renderInfo();
    renderHand();
    if (g.phase === 'play') return startPlay();
    if (g.turn === CPU) {
      table(historyEl());
      message('CPUが考えています…');
      return later(600, () => {
        const b = AI.chooseBid(g, CPU);
        if (b) {
          Game.placeBid(g, b.level, b.strain);
          bidStep();
        } else {
          afterPass(Game.pass(g));
        }
      });
    }
    const minFor = (s) => {
      for (let l = Game.MIN_LEVEL; l <= Game.MAX_LEVEL; l++) if (Game.canBid(g, l, s)) return l;
      return 14;
    };
    const min = Math.min(...[0, 1, 2, 3, 4].map(minFor));
    bidLevel = Math.max(min, Math.min(bidLevel, 13));
    renderBidPanel(min);
    message(g.bid ? `CPUは ${bidName(g.bid)} の宣言。上回るかパスしてください` : 'あなたのビッドです');
  }

  function renderBidPanel(min) {
    const parts = [historyEl()];
    if (min <= 13) {
      if (bidStrain != null && !Game.canBid(g, bidLevel, bidStrain)) bidStrain = null;
      const step = (d) => () => { bidLevel += d; renderBidPanel(min); };
      const minus = button('−', step(-1));
      const plus = button('＋', step(1));
      minus.disabled = bidLevel <= min;
      plus.disabled = bidLevel >= 13;
      parts.push(group('stepper', minus, el('b', '', String(bidLevel)), plus));
      parts.push(group('strains', ...[0, 1, 2, 3, 4].map((s) => {
        const b = button(strainName(s), () => { bidStrain = s; renderBidPanel(min); },
          `${isRed(s) ? 'red' : ''} ${bidStrain === s ? 'selected' : ''}`);
        b.disabled = !Game.canBid(g, bidLevel, s);
        return b;
      })));
    }
    const declare = button(bidStrain == null ? 'マークを選ぶ' : `${bidLevel}${strainName(bidStrain)} を宣言`, () => {
      Game.placeBid(g, bidLevel, bidStrain);
      bidStep();
    });
    declare.disabled = bidStrain == null;
    parts.push(group('buttons', declare, button('パス', () => afterPass(Game.pass(g)), 'sub')));
    table(...parts);
  }

  function afterPass(result) {
    if (result === 'continue') return bidStep();
    renderInfo();
    if (result === 'redeal') {
      table(historyEl(), button('配り直す', start));
      message('2人ともパスしました');
      return;
    }
    table(historyEl(), button('プレイ開始', startPlay));
    message(`${NAMES[g.bid.player]}の ${bidName(g.bid)} に決まりました`);
  }

  // ---- プレイ ----
  function startPlay() {
    selected = null;
    playStep();
  }

  function trickEl() {
    const side = (p) => {
      const t = g.trick.find((x) => x.player === p);
      return group('', t ? cardEl(t.card, 'big') : el('div', 'slot'), el('span', '', NAMES[p]));
    };
    return group('trick', side(CPU), side(ME));
  }

  function playStep() {
    renderInfo();
    table(trickEl());
    if (g.trick.length === 2) {
      renderHand();
      const [a, b] = g.trick;
      const w = Game.beats(b.card, a.card, g.bid.strain) ? b.player : a.player;
      message(`${NAMES[w]}のトリック`);
      return later(1400, () => {
        Game.collectTrick(g);
        if (g.phase === 'over') return showResult();
        playStep();
      });
    }
    if (g.turn === CPU) {
      renderHand();
      message(g.trick.length ? 'CPUが考えています…' : 'CPUから出します…');
      return later(600, () => {
        Game.playCard(g, AI.chooseCard(g, CPU));
        playStep();
      });
    }
    message('あなたの番です（カードを2回タップで出す）');
    renderHand((c) => {
      selected = null;
      Game.playCard(g, c);
      playStep();
    });
  }

  function showResult() {
    renderInfo();
    renderHand();
    const d = g.bid.player;
    table(
      el('div', 'result', g.winner === ME ? 'あなたの勝ち！' : 'あなたの負け'),
      el('div', '', `${NAMES[d]}の ${bidName(g.bid)} は${g.winner === d ? '成功' : '失敗'}`),
      el('div', '', `トリック　あなた ${g.tricks[ME]} － ${g.tricks[CPU]} CPU`),
      button('もう一度', start));
    message('');
  }

  // ---- 開始 ----
  function start() {
    token++;
    g = Game.newGame(first);
    first = 1 - first;
    selected = newCard = bidStrain = null;
    bidLevel = 7;
    draftStep();
  }

  // 誤タップ防止のため2回押しで最初から
  let armed = false;
  $('restart').onclick = () => {
    if (armed) { armed = false; $('restart').textContent = '最初から'; return start(); }
    armed = true;
    $('restart').textContent = 'もう一度押す';
    setTimeout(() => { armed = false; $('restart').textContent = '最初から'; }, 2500);
  };
  $('help').onclick = () => $('rules').showModal();

  start();
})();
