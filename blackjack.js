// 윈도우 테마의 시작 메뉴와 블랙잭. 돈이나 칩 없이 승패만 셉니다.
(() => {
  const start = document.querySelector('#taskbar .start');

  const menu = document.createElement('div');
  menu.id = 'startMenu';
  menu.hidden = true;
  menu.innerHTML = '<button type="button">🃏 블랙잭</button>';

  const win = document.createElement('section');
  win.id = 'blackjack';
  win.className = 'game';
  win.hidden = true;
  win.setAttribute('aria-label', '블랙잭');
  win.innerHTML = `
    <header>블랙잭<button type="button" data-act="close" title="닫기">✕</button></header>
    <div class="table">
      <p>딜러 <b data-dealer-score></b></p><div class="hand" data-dealer></div>
      <p>나 <b data-my-score></b></p><div class="hand" data-mine></div>
      <p class="result" role="status"></p>
      <div class="row">
        <button type="button" data-act="hit">한 장 더 (Hit)</button>
        <button type="button" data-act="stand">멈추기 (Stand)</button>
        <button type="button" data-act="deal">새 게임</button>
      </div>
      <p class="record"></p>
    </div>`;
  document.body.append(menu, win);

  const $ = selector => win.querySelector(selector);
  const record = { win: 0, lose: 0, draw: 0 };
  let deck, mine, dealer, over;

  function newDeck() {
    const cards = ['♠', '♥', '♦', '♣'].flatMap(suit =>
      ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].map(rank => ({ suit, rank })));
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  }

  // A는 21을 넘지 않으면 11, 넘으면 1
  function score(hand) {
    let total = 0, aces = 0;
    for (const { rank } of hand) {
      total += rank === 'A' ? 11 : ['J', 'Q', 'K'].includes(rank) ? 10 : Number(rank);
      if (rank === 'A') aces++;
    }
    while (total > 21 && aces--) total -= 10;
    return total;
  }

  const face = c => `<span class="playing${'♥♦'.includes(c.suit) ? ' red' : ''}">${c.rank}<br>${c.suit}</span>`;

  function draw(message = '') {
    $('[data-mine]').innerHTML = mine.map(face).join('');
    $('[data-dealer]').innerHTML = over ? dealer.map(face).join('') : face(dealer[0]) + '<span class="playing back">?</span>';
    $('[data-my-score]').textContent = score(mine);
    $('[data-dealer-score]').textContent = over ? score(dealer) : '?';
    $('.result').textContent = message;
    $('[data-act=hit]').disabled = $('[data-act=stand]').disabled = over;
    $('.record').textContent = `${record.win}승 ${record.lose}패 ${record.draw}무`;
  }

  function finish(result, message) {
    over = true;
    record[result]++;
    draw(message);
  }

  function deal() {
    deck = newDeck();
    mine = [deck.pop(), deck.pop()];
    dealer = [deck.pop(), deck.pop()];
    over = false;
    const me = score(mine) === 21, them = score(dealer) === 21;
    if (me && them) finish('draw', '둘 다 블랙잭, 비겼습니다');
    else if (me) finish('win', '블랙잭! 이겼습니다');
    else if (them) finish('lose', '딜러 블랙잭, 졌습니다');
    else draw('한 장 더 받을지 고르세요');
  }

  function hit() {
    mine.push(deck.pop());
    if (score(mine) > 21) finish('lose', '21을 넘었습니다. 졌습니다');
    else if (score(mine) === 21) stand();
    else draw('한 장 더 받을지 고르세요');
  }

  // 딜러는 17 이상이 될 때까지 받음
  function stand() {
    while (score(dealer) < 17) dealer.push(deck.pop());
    const me = score(mine), them = score(dealer);
    if (them > 21 || me > them) finish('win', '이겼습니다!');
    else if (me < them) finish('lose', '졌습니다');
    else finish('draw', '비겼습니다');
  }

  // 목록에서 게임을 고르면 먼저 열려 있던 게임 창을 닫음
  menu.addEventListener('click', () => document.querySelectorAll('.game').forEach(g => (g.hidden = true)), true);
  // 시작 버튼: 메뉴를 열고 닫음
  start.addEventListener('click', () => (menu.hidden = !menu.hidden));
  document.addEventListener('click', e => {
    if (e.target !== start) menu.hidden = true;
  });
  menu.querySelector('button').onclick = () => {
    win.hidden = false;
    if (!deck) deal();
  };
  win.onclick = e => {
    const act = e.target.dataset.act;
    if (act === 'close') win.hidden = true;
    if (act === 'deal') deal();
    if (act === 'hit' && !over) hit();
    if (act === 'stand' && !over) stand();
  };
})();
