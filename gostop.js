// 고스톱(맞고): 컴퓨터와 1:1. 돈 없이 점수와 승패만 셉니다.
// 앞부분 goStop은 화면 없는 규칙, 뒷부분이 게임 창입니다.
const goStop = (() => {
  // 월별 4장: G 광, Y 열끗, T 띠, P 피
  const MONTHS = ['G T P P', 'Y T P P', 'G T P P', 'Y T P P', 'Y T P P', 'Y T P P',
    'Y T P P', 'G Y P P', 'Y T P P', 'Y T P P', 'G P P P', 'G Y T P'];
  const BIRDS = [2, 4, 8], RED = [1, 2, 3], BLUE = [6, 9, 10], GRASS = [4, 5, 7];
  const VALUE = { G: 4, Y: 3, T: 2, P: 1 };

  function newDeck() {
    return MONTHS.flatMap((kinds, i) => kinds.split(' ').map((kind, n) => {
      const m = i + 1;
      // 11월 첫 번째 피와 12월 피는 쌍피(2장으로 계산)
      const pi = kind === 'P' ? ((m === 11 && n === 1) || m === 12 ? 2 : 1) : 0;
      return { id: `${m}-${n}`, m, kind, pi };
    }));
  }

  function shuffle(cards) {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  }

  function deal() {
    const stock = shuffle(newDeck());
    return {
      hands: [stock.splice(0, 10), stock.splice(0, 10)],
      floor: stock.splice(0, 8),
      stock,
      taken: [[], []],
    };
  }

  function score(taken) {
    const of = kind => taken.filter(c => c.kind === kind);
    const lights = of('G'), animals = of('Y'), ribbons = of('T');
    const pi = taken.reduce((sum, c) => sum + c.pi, 0);
    const has = (cards, months) => months.every(m => cards.some(c => c.m === m));
    let points = 0;
    if (lights.length === 5) points += 15;
    else if (lights.length === 4) points += 4;
    else if (lights.length === 3) points += lights.some(c => c.m === 12) ? 2 : 3;
    if (animals.length >= 5) points += animals.length - 4;
    if (has(animals, BIRDS)) points += 5;
    if (ribbons.length >= 5) points += ribbons.length - 4;
    for (const set of [RED, BLUE, GRASS]) if (has(ribbons, set)) points += 3;
    if (pi >= 10) points += pi - 9;
    return { points, lights: lights.length, animals: animals.length, ribbons: ribbons.length, pi };
  }

  // 고 가산점과 박(2배)을 반영한 최종 점수
  function finalScore(winner, loser, goes) {
    const w = score(winner), l = score(loser);
    let total = w.points + goes;
    const notes = [];
    if (goes) notes.push(`${goes}고`);
    if (goes >= 3) total *= 2 ** (goes - 2);
    const double = (when, name) => {
      if (!when) return;
      total *= 2;
      notes.push(name);
    };
    double(w.pi >= 10 && l.pi >= 1 && l.pi < 8, '피박');
    double(w.lights >= 3 && l.lights === 0, '광박');
    double(w.animals >= 7, '멍박');
    return { total, notes };
  }

  const best = cards => cards.reduce((a, b) => (VALUE[b.kind] + b.pi > VALUE[a.kind] + a.pi ? b : a));

  // 한 차례: 손패 한 장을 내고 더미를 한 장 뒤집음. 생긴 일(뻑, 쪽 등)을 돌려줌
  function playTurn(game, who, card) {
    const { floor, hands, taken, stock } = game;
    hands[who].splice(hands[who].indexOf(card), 1);
    const flip = stock.pop();
    const events = [];
    let steal = 0;
    const same = c => floor.filter(f => f.m === c.m);
    const take = (...cards) => cards.forEach(c => {
      const i = floor.indexOf(c);
      if (i >= 0) floor.splice(i, 1);
      taken[who].push(c);
    });
    const bonus = name => {
      events.push(name);
      steal++;
    };
    const resolve = c => {
      const found = same(c);
      if (!found.length) floor.push(c);
      else if (found.length === 3) {
        take(c, ...found);
        bonus('뻑 먹기');
      } else take(c, best(found));
    };

    const found = same(card);
    if (flip.m === card.m && found.length === 0) {
      take(card, flip);
      bonus('쪽');
    } else if (flip.m === card.m && found.length === 1) {
      floor.push(card, flip);
      events.push('뻑');
    } else if (flip.m === card.m && found.length === 2) {
      take(card, flip, ...found);
      bonus('따닥');
    } else {
      resolve(card);
      resolve(flip);
    }
    if (!floor.length && hands[who].length) bonus('싹쓸이');

    // 상대의 피 가져오기 (홑피 먼저)
    const other = taken[1 - who];
    while (steal--) {
      const pis = other.filter(c => c.pi).sort((a, b) => a.pi - b.pi);
      if (!pis.length) break;
      other.splice(other.indexOf(pis[0]), 1);
      taken[who].push(pis[0]);
    }
    return { flip, events };
  }

  // 컴퓨터: 먹을 수 있으면 값이 큰 것, 없으면 가장 덜 아까운 패를 버림
  function choose(game, who) {
    const rate = c => {
      const found = game.floor.filter(f => f.m === c.m);
      return found.length ? 10 + VALUE[c.kind] + VALUE[best(found).kind] : -VALUE[c.kind] - c.pi;
    };
    return game.hands[who].reduce((a, b) => (rate(b) > rate(a) ? b : a));
  }

  return { newDeck, deal, score, finalScore, playTurn, choose };
})();

if (typeof document !== 'undefined') (() => {
  const GOAL = 7; // 맞고는 7점부터 고/스톱
  const opener = document.createElement('button');
  opener.type = 'button';
  opener.textContent = '🎴 고스톱';
  document.getElementById('startMenu').append(opener);

  const win = document.createElement('section');
  win.id = 'gostop';
  win.className = 'game';
  win.hidden = true;
  win.setAttribute('aria-label', '고스톱');
  win.innerHTML = `
    <header>고스톱 (맞고)<button type="button" data-act="close" title="닫기">✕</button></header>
    <div class="table">
      <p>컴퓨터 <b data-score="1"></b></p><div class="hand small" data-taken="1"></div>
      <p>바닥 <span data-stock></span></p><div class="hand" data-floor></div>
      <p>나 <b data-score="0"></b></p><div class="hand small" data-taken="0"></div>
      <p>내 패 (낼 패를 클릭)</p><div class="hand" data-mine></div>
      <p class="result" role="status"></p>
      <div class="row">
        <button type="button" data-act="go">고</button>
        <button type="button" data-act="stop">스톱</button>
        <button type="button" data-act="deal">새 게임</button>
      </div>
      <p class="record"></p>
    </div>`;
  document.body.append(win);

  const $ = selector => win.querySelector(selector);
  const record = { win: 0, lose: 0, draw: 0 };
  let game, turn, over, asking, goes, goAt, timer;

  const NAMES = { G: '광', Y: '열', T: '띠', P: '피' };
  function label(c) {
    if (c.pi === 2) return '쌍피';
    if (c.m === 12 && c.kind === 'G') return '비광';
    if (c.kind === 'Y' && [2, 4, 8].includes(c.m)) return '새';
    if (c.kind === 'T') return c.m <= 3 ? '홍단' : [6, 9, 10].includes(c.m) ? '청단' : c.m === 12 ? '띠' : '초단';
    return NAMES[c.kind];
  }
  const inner = c => `${c.m}월<small>${label(c)}</small>`;
  const face = c => `<span class="hwatu ${c.kind}">${inner(c)}</span>`;
  const sorted = cards => [...cards].sort((a, b) => a.m - b.m);

  function draw(message) {
    for (const who of [0, 1]) {
      const s = goStop.score(game.taken[who]);
      $(`[data-score="${who}"]`).textContent =
        `${s.points}점 (광 ${s.lights} · 열 ${s.animals} · 띠 ${s.ribbons} · 피 ${s.pi})${goes[who] ? ` · ${goes[who]}고` : ''}`;
      $(`[data-taken="${who}"]`).innerHTML = [...game.taken[who]]
        .sort((a, b) => 'GYTP'.indexOf(a.kind) - 'GYTP'.indexOf(b.kind)).map(face).join('');
    }
    $('[data-stock]').textContent = `(더미 ${game.stock.length}장)`;
    $('[data-floor]').innerHTML = sorted(game.floor).map(face).join('');
    const locked = over || asking || turn !== 0;
    $('[data-mine]').innerHTML = sorted(game.hands[0]).map(c => {
      const match = game.floor.some(f => f.m === c.m) ? ' match' : '';
      return `<button type="button" class="hwatu ${c.kind}${match}" data-card="${c.id}"${locked ? ' disabled' : ''}>${inner(c)}</button>`;
    }).join('');
    $('[data-act=go]').hidden = $('[data-act=stop]').hidden = !asking;
    $('.result').textContent = message;
    $('.record').textContent = `${record.win}승 ${record.lose}패 ${record.draw}무`;
  }

  function end(winner) {
    over = true;
    asking = false;
    if (winner === null) {
      record.draw++;
      return draw('나가리 (비김)');
    }
    record[winner ? 'lose' : 'win']++;
    const { total, notes } = goStop.finalScore(game.taken[winner], game.taken[1 - winner], goes[winner]);
    draw(`${winner ? '컴퓨터 승' : '이겼습니다!'} ${total}점${notes.length ? ` (${notes.join(', ')})` : ''}`);
  }

  function next(message) {
    if (!game.hands[0].length && !game.hands[1].length) return end(null);
    turn = 1 - turn;
    draw(message);
    if (turn === 1) timer = setTimeout(computer, 900);
  }

  function play(who, card) {
    const { flip, events } = goStop.playTurn(game, who, card);
    const message = `${who ? '컴퓨터' : '나'}: ${card.m}월 ${label(card)} 냄, ${flip.m}월 ${label(flip)} 뒤집음${events.length ? ` · ${events.join(', ')}!` : ''}`;
    const { points } = goStop.score(game.taken[who]);
    // 7점 이상이고 지난번 고 때보다 점수가 올랐을 때만 고/스톱
    if (points < GOAL || points <= goAt[who]) return next(message);
    if (!game.hands[who].length) return end(who);
    if (who === 0) {
      asking = true;
      return draw(`${points}점! 고 할까요, 스톱 할까요?`);
    }
    if (points >= 10 || game.hands[1].length < 4) return end(1);
    go(1);
  }

  function go(who) {
    asking = false;
    goes[who]++;
    goAt[who] = goStop.score(game.taken[who]).points;
    next(`${who ? '컴퓨터' : '나'}: ${goes[who]}고!`);
  }

  function computer() {
    play(1, goStop.choose(game, 1));
  }

  function start() {
    clearTimeout(timer);
    game = goStop.deal();
    turn = 0;
    over = asking = false;
    goes = [0, 0];
    goAt = [0, 0];
    draw('낼 패를 고르세요. 테두리가 있는 패는 바닥과 짝이 맞습니다.');
  }

  opener.onclick = () => {
    win.hidden = false;
    if (!game) start();
  };
  win.onclick = e => {
    const button = e.target.closest('button');
    if (!button) return;
    const { act, card } = button.dataset;
    if (act === 'close') win.hidden = true;
    if (act === 'deal') start();
    if (act === 'go' && asking) go(0);
    if (act === 'stop' && asking) end(0);
    if (card && !over && !asking && turn === 0) play(0, game.hands[0].find(c => c.id === card));
  };
})();
