// 画面と進行。あなた = 0、CPU = 1
(function () {
  const ME = 0, CPU = 1;
  const NAMES = ['あなた', '父'];
  const SUITS = ['♣︎', '♦︎', '♥︎', '♠︎'];
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const HAND_ORDER = [3, 2, 0, 1]; // ♠♥♣♦（赤黒を交互に）
  const MOVE = 180; // カードの移動時間（ミリ秒）

  let g;
  let first = Math.random() < 0.5 ? ME : CPU;
  let token = 0; // 「最初から」で古いタイマーを無効にする
  let selected = null;
  let newCard = null;
  let hiddenCard = null; // 移動中のカードは手札の場所だけ空けておく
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
  // 父の吹き出し（一行）
  const say = (...lines) => { $('bubble').replaceChildren(el('span', '', lines[Math.floor(Math.random() * lines.length)])); };

  function later(ms, fn) {
    const t = token;
    setTimeout(() => { if (t === token) fn(); }, ms);
  }

  // ---- 共通の表示 ----
  // 手札が1列に収まるように重ねる
  function fanOut(box) {
    const cards = [...box.children];
    if (cards.length < 2) return;
    const w = cards[0].offsetWidth;
    const step = Math.min(w + 4, (box.clientWidth - w) / (cards.length - 1));
    cards.slice(1).forEach((c) => { c.style.marginLeft = `${step - w}px`; });
  }

  function renderCpuHand(count = g.hands[CPU].length) {
    $('cpu-hand').replaceChildren(...Array.from({ length: count }, () => el('div', 'card back')));
    fanOut($('cpu-hand'));
  }

  function renderTricks() {
    const show = g.phase === 'play' || g.phase === 'over';
    $('cpu-tricks').hidden = $('my-tricks').hidden = !show;
    for (const [id, p] of [['cpu-tricks', CPU], ['my-tricks', ME]]) {
      $(id).replaceChildren(...g.taken[p].map((cards) => group('', ...cards.map((c) =>
        el('span', isRed(Game.suitOf(c)) ? 'red' : '', cardName(c))))));
    }
  }

  function renderHand(onPlay) {
    const hand = g.hands[ME].slice().sort((a, b) =>
      HAND_ORDER.indexOf(Game.suitOf(a)) - HAND_ORDER.indexOf(Game.suitOf(b)) || b - a);
    const legal = onPlay ? Game.legalCards(g, ME) : null;
    $('hand').replaceChildren(...hand.map((c) => {
      const ok = legal && legal.includes(c);
      const cls = `${legal && !ok ? 'dim' : ''} ${selected === c ? 'selected' : ''} ${newCard === c ? 'new' : ''}`;
      const e = cardEl(c, cls, 'button');
      e.dataset.card = c;
      if (hiddenCard === c) e.style.visibility = 'hidden';
      e.disabled = !ok;
      if (ok) {
        e.onclick = () => {
          if (selected === c) onPlay(c);
          else { selected = c; renderHand(onPlay); }
        };
      }
      return e;
    }));
    fanOut($('hand'));
  }

  // ---- 配り ----
  // カードを from の位置から to の位置へ動かす
  async function fly(node, from, to, ms = MOVE) {
    const base = from.width >= to.width ? from : to;
    const at = (r) => ({ transform: `translate(${r.left - base.left}px, ${r.top - base.top}px) scale(${r.width / base.width}, ${r.height / base.height})` });
    node.classList.add('flying');
    Object.assign(node.style, { left: `${base.left}px`, top: `${base.top}px`, width: `${base.width}px`, height: `${base.height}px` });
    if (node.classList.contains('big') && !node.classList.contains('back')) {
      node.style.fontSize = `${base.height * 0.26}px`;
      node.querySelector('i').style.fontSize = `${base.height * 0.33}px`;
    }
    document.body.append(node);
    await node.animate([at(from), at(to)], { duration: ms, easing: 'ease-in-out', fill: 'forwards' }).finished;
    node.remove();
  }

  const wait = (ms) => new Promise((resolve) => later(ms, resolve));
  const rectOf = (id) => $(id).getBoundingClientRect();
  const back = () => el('div', 'card back');
  const cpuSlot = () => $('cpu-hand').lastElementChild.getBoundingClientRect();
  const handSlot = (c) => $('hand').querySelector(`[data-card="${c}"]`).getBoundingClientRect();

  function pile(label, id, count) {
    const top = count > 0 ? back() : el('div', 'slot');
    top.id = id;
    top.setAttribute('aria-label', label);
    return group('', top);
  }

  function renderDraft(deck, discard, ...stage) {
    table(group('piles', pile('山札', 'deck', deck), pile('捨て札', 'discard', discard)), group('stage', ...stage));
  }

  function draftStep() {
    renderCpuHand();
    renderTricks();
    renderHand();
    if (g.phase === 'bid') return startBid();
    const deck = g.deck.length;
    const discard = 52 - deck - g.hands[ME].length - g.hands[CPU].length;
    if (g.turn === CPU) {
      renderDraft(deck, discard);
      message('父がカードを選んでいます…');
      return later(255, cpuDraft);
    }
    const c = Game.drawnCard(g);
    const shown = cardEl(c, 'big');
    const take = button('取る', () => decide(true));
    const drop = button('捨てる', () => decide(false), 'sub');
    renderDraft(deck - 1, discard, shown, group('buttons choices', take, drop));
    message('取ると次の1枚は見ずに捨てます。捨てると次の1枚が手札になります');

    async function decide(keep) {
      const t = token;
      take.disabled = drop.disabled = true;
      const from = shown.getBoundingClientRect();
      const r = Game.draft(g, keep);
      newCard = hiddenCard = r.got;
      renderHand();
      shown.style.visibility = 'hidden';

      if (keep) {
        message(`${cardName(c)} を取りました。次の1枚は見ずに捨てます`);
        await fly(cardEl(c), from, handSlot(c));
        if (t !== token) return;
        hiddenCard = null;
        renderHand();
        renderDraft(deck - 2, discard);
        await fly(back(), rectOf('deck'), rectOf('discard'));
        if (t !== token) return;
        renderDraft(deck - 2, discard + 1);
      } else {
        message(`${cardName(c)} を捨てて、次の1枚を取ります`);
        await fly(cardEl(c), from, rectOf('discard'));
        if (t !== token) return;
        const got = cardEl(r.got, 'big new');
        renderDraft(deck - 2, discard + 1, got);
        got.style.visibility = 'hidden';
        await fly(cardEl(r.got), rectOf('deck'), got.getBoundingClientRect());
        if (t !== token) return;
        got.style.visibility = '';
        message(`${cardName(r.got)} が手札に入ります`);
        await wait(345);
        const mid = got.getBoundingClientRect();
        got.style.visibility = 'hidden';
        await fly(cardEl(r.got), mid, handSlot(r.got));
        if (t !== token) return;
        hiddenCard = null;
        renderHand();
      }
      await wait(150);
      draftStep();
    }
  }

  async function cpuDraft() {
    const t = token;
    const deck = g.deck.length;
    const discard = 52 - deck - g.hands[ME].length - g.hands[CPU].length;
    const drawn = back();
    drawn.classList.add('big');
    renderDraft(deck - 1, discard, drawn);
    await fly(back(), rectOf('deck'), drawn.getBoundingClientRect());
    if (t !== token) return;
    await wait(150);

    const r = Game.draft(g, AI.chooseDraft(g, CPU));
    const from = drawn.getBoundingClientRect();
    renderCpuHand();
    const slot = $('cpu-hand').lastElementChild;
    slot.style.visibility = 'hidden';
    drawn.style.visibility = 'hidden';

    if (r.kept) {
      message('父はめくったカードを取りました');
      say('お、これはいいな', 'もらっておくか');
      await fly(back(), from, cpuSlot());
      if (t !== token) return;
      slot.style.visibility = '';
      renderDraft(deck - 2, discard);
      await fly(back(), rectOf('deck'), rectOf('discard'));
      if (t !== token) return;
      renderDraft(deck - 2, discard + 1);
    } else {
      message('父はめくったカードを捨て、次の1枚を取ります');
      say('これはいらんな', '次に期待だ');
      await fly(back(), from, rectOf('discard'));
      if (t !== token) return;
      renderDraft(deck - 2, discard + 1);
      await fly(back(), rectOf('deck'), cpuSlot());
      if (t !== token) return;
      slot.style.visibility = '';
    }
    await wait(195);
    draftStep();
  }

  // ---- ビッド ----
  function startBid() {
    newCard = null;
    say('さて、どうするかな');
    bidStep();
  }

  function historyEl() {
    const text = g.history.map((h) => `${NAMES[h.player]}：${h.pass ? 'パス' : bidName(h)}`).join('　→　');
    return el('div', 'history', text);
  }

  function bidStep() {
    renderCpuHand();
    renderHand();
    if (g.phase === 'play') return startPlay();
    if (g.turn === CPU) {
      table(historyEl());
      message('父が考えています…');
      return later(600, () => {
        const b = AI.chooseBid(g, CPU);
        if (b) {
          Game.placeBid(g, b.level, b.strain);
          say(`${bidName(g.bid)} でいくぞ`);
          bidStep();
        } else {
          say('パスだ');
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
    message(g.bid ? `父は ${bidName(g.bid)} の宣言。上回るかパスしてください` : 'あなたのビッドです');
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
      say(`ほう、${bidName(g.bid)} か`);
      bidStep();
    });
    declare.disabled = bidStrain == null;
    parts.push(group('buttons', declare, button('パス', () => afterPass(Game.pass(g)), 'sub')));
    table(...parts);
  }

  function afterPass(result) {
    if (result === 'continue') return bidStep();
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
    say(g.bid.player === CPU ? '父さんに任せろ' : 'お手並み拝見だ');
    playStep();
  }

  function trickEl() {
    const side = (p) => {
      const t = g.trick.find((x) => x.player === p);
      const card = t ? cardEl(t.card, 'big') : el('div', 'slot');
      card.dataset.player = p;
      return group('', card, el('span', '', NAMES[p]));
    };
    return group('trick', side(CPU), side(ME));
  }

  function contractEl() {
    const need = g.bid.player === ME ? g.bid.level : 14 - g.bid.level;
    const e = el('div', 'contract');
    e.append(el('div', '', `${bidName(g.bid)}（${NAMES[g.bid.player]}の宣言）`), el('div', '', `あなたは${need}トリックで勝ち`));
    return e;
  }

  const onTable = (p) => $('table').querySelector(`.trick [data-player="${p}"]`);

  function playStep() {
    renderCpuHand();
    renderTricks();
    table(contractEl(), trickEl());
    if (g.trick.length === 2) {
      renderHand();
      const [a, b] = g.trick;
      const w = Game.beats(b.card, a.card, g.bid.strain) ? b.player : a.player;
      message(`${NAMES[w]}のトリック`);
      if (w === CPU) say('いただき', 'よしよし');
      else say('やるな', 'そう来たか');
      return later(705, collect);
    }
    if (g.turn === CPU) {
      renderHand();
      message(g.trick.length ? '父が考えています…' : '父から出します…');
      return later(300, () => {
        const card = AI.chooseCard(g, CPU);
        play(card, cpuSlot());
      });
    }
    message('あなたの番です（カードを2回タップで出す）');
    renderHand((c) => {
      selected = null;
      play(c, handSlot(c));
    });
  }

  // 手札の from の位置から場へ出す
  async function play(card, from) {
    const t = token;
    const p = g.turn;
    Game.playCard(g, card);
    renderCpuHand();
    renderHand();
    table(contractEl(), trickEl());
    const dest = onTable(p);
    dest.style.visibility = 'hidden';
    await fly(cardEl(card, 'big'), from, dest.getBoundingClientRect());
    if (t === token) playStep();
  }

  // 場の2枚を、取った側の置き場へ移す
  async function collect() {
    const t = token;
    const moving = g.trick.map((x) => ({ card: x.card, from: onTable(x.player).getBoundingClientRect() }));
    const w = Game.collectTrick(g);
    renderTricks();
    table(contractEl(), trickEl());
    const pair = $(w === CPU ? 'cpu-tricks' : 'my-tricks').lastElementChild;
    pair.style.visibility = 'hidden';
    await Promise.all(moving.map((m, i) =>
      fly(cardEl(m.card, 'big'), m.from, pair.children[i].getBoundingClientRect())));
    if (t !== token) return;
    pair.style.visibility = '';
    if (g.phase === 'over') return showResult();
    playStep();
  }

  function showResult() {
    if (g.winner === CPU) say('まだまだだな');
    else say('まいった、強くなったな');
    renderCpuHand();
    renderTricks();
    renderHand();
    const d = g.bid.player;
    table(
      el('div', 'result', g.winner === ME ? 'あなたの勝ち！' : 'あなたの負け'),
      el('div', '', `${NAMES[d]}の ${bidName(g.bid)} は${g.winner === d ? '成功' : '失敗'}`),
      el('div', '', `トリック　あなた ${g.tricks[ME]} － ${g.tricks[CPU]} 父`),
      button('もう一度', start));
    message('');
  }

  // ---- 開始 ----
  function start() {
    token++;
    g = Game.newGame(first);
    first = 1 - first;
    selected = newCard = hiddenCard = bidStrain = null;
    document.querySelectorAll('.flying').forEach((n) => n.remove());
    bidLevel = 7;
    say('よし、やるか');
    draftStep();
  }

  $('restart').onclick = start;
  $('help').onclick = () => {
    $('rules').showModal();
    // 前の位置が残らないように先頭へ戻す。表示後に位置が戻るブラウザがあるので次の描画でも行う
    $('rules').scrollTop = 0;
    requestAnimationFrame(() => { $('rules').scrollTop = 0; });
  };
  // 開いている間はボタンが押せない扱いになるので、ボタンの位置を押したら閉じる
  $('rules').addEventListener('click', (e) => {
    const r = $('help').getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) $('rules').close();
  });

  window.addEventListener('resize', () => { fanOut($('hand')); fanOut($('cpu-hand')); });

  start();
})();
