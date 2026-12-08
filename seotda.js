// 섯다: 컴퓨터와 1:1. 베팅 없이 '승부' 또는 '죽기'만 고르고 승패를 셉니다.
// 앞부분 seotda는 화면 없는 족보 규칙, 뒷부분이 게임 창입니다.
const seotda = (() => {
  // 1~10월 두 장씩. 1·3·8월은 광, 4·7·9월은 열끗이 특수패
  const newDeck = () => Array.from({ length: 10 }, (_, i) => i + 1).flatMap(m => [
    { m, kind: [1, 3, 8].includes(m) ? 'G' : 'Y' },
    { m, kind: 'T' },
  ]);

  // 두 장의 족보: 이름과 순위(클수록 강함)
  function rank(hand) {
    const [a, b] = [...hand].sort((x, y) => x.m - y.m);
    const pair = `${a.m},${b.m}`;
    const lights = a.kind === 'G' && b.kind === 'G';
    const animals = a.kind === 'Y' && b.kind === 'Y';
    const ends = (a.m + b.m) % 10;
    const plain = { value: ends, name: ends === 9 ? '갑오 (9끗)' : ends === 0 ? '망통' : `${ends}끗` };

    if (lights) return pair === '3,8' ? { value: 100, name: '38광땡' }
      : pair === '1,8' ? { value: 99, name: '18광땡' } : { value: 98, name: '13광땡' };
    if (a.m === b.m) return { value: 80 + a.m, name: a.m === 10 ? '장땡' : `${a.m}땡` };
    if (pair === '4,7' && animals) return { ...plain, name: '암행어사', special: 'inspector' };
    if (pair === '3,7' && a.kind === 'G' && b.kind === 'Y') return { ...plain, name: '땡잡이', special: 'catcher' };
    if (pair === '4,9') return { ...plain, name: animals ? '멍텅구리 구사' : '구사', special: animals ? 'bigRedeal' : 'redeal' };
    const named = { '1,2': [70, '알리'], '1,4': [69, '독사'], '1,9': [68, '구삥'],
      '1,10': [67, '장삥'], '4,10': [66, '장사'], '4,6': [65, '세륙'] }[pair];
    return named ? { value: named[0], name: named[1] } : plain;
  }

  // 1: 내가 이김, -1: 짐, 0: 다시 (비김 또는 구사)
  function compare(mine, theirs) {
    const x = rank(mine), y = rank(theirs);
    for (const [p, q, sign] of [[x, y, 1], [y, x, -1]]) {
      if (p.special === 'inspector' && (q.value === 98 || q.value === 99)) return sign;
      if (p.special === 'catcher' && q.value >= 81 && q.value <= 89) return sign;
      if (p.special === 'redeal' && q.value <= 70) return 0;
      if (p.special === 'bigRedeal' && q.value <= 89) return 0;
    }
    return Math.sign(x.value - y.value);
  }

  return { newDeck, rank, compare };
})();

if (typeof document !== 'undefined') (() => {
  const opener = document.createElement('button');
  opener.type = 'button';
  opener.textContent = '🀄 섯다';
  document.getElementById('startMenu').append(opener);

  const win = document.createElement('section');
  win.id = 'seotda';
  win.className = 'game';
  win.hidden = true;
  win.setAttribute('aria-label', '섯다');
  win.innerHTML = `
    <header>섯다<button type="button" data-act="close" title="닫기">✕</button></header>
    <div class="table">
      <p>컴퓨터 <b data-their-name></b></p><div class="hand" data-theirs></div>
      <p>나 <b data-my-name></b></p><div class="hand" data-mine></div>
      <p class="result" role="status"></p>
      <div class="row">
        <button type="button" data-act="show">승부</button>
        <button type="button" data-act="die">죽기</button>
        <button type="button" data-act="deal">새 게임</button>
      </div>
      <p class="record"></p>
    </div>`;
  document.body.append(win);

  const $ = selector => win.querySelector(selector);
  const record = { win: 0, lose: 0, draw: 0 };
  let mine, theirs, over;

  const label = c => ({ G: '광', Y: '열', T: '띠' })[c.kind];
  const face = c => `<span class="hwatu ${c.kind}">${c.m}월<small>${label(c)}</small></span>`;
  const back = '<span class="hwatu back">?</span>';

  function draw(message) {
    $('[data-mine]').innerHTML = mine.map(face).join('');
    $('[data-theirs]').innerHTML = over ? theirs.map(face).join('') : back + back;
    $('[data-my-name]').textContent = seotda.rank(mine).name;
    $('[data-their-name]').textContent = over ? seotda.rank(theirs).name : '?';
    $('.result').textContent = message;
    $('[data-act=show]').disabled = $('[data-act=die]').disabled = over;
    $('.record').textContent = `${record.win}승 ${record.lose}패 ${record.draw}무`;
  }

  function finish(result, message) {
    over = true;
    record[result]++;
    draw(message);
  }

  function deal() {
    const deck = seotda.newDeck();
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    mine = deck.slice(0, 2);
    theirs = deck.slice(2, 4);
    over = false;
    draw('승부할지 죽을지 고르세요');
  }

  opener.onclick = () => {
    win.hidden = false;
    if (!mine) deal();
  };
  win.onclick = e => {
    const act = e.target.dataset.act;
    if (act === 'close') win.hidden = true;
    if (act === 'deal') deal();
    if (over) return;
    if (act === 'die') finish('lose', '죽었습니다');
    if (act === 'show') {
      const result = seotda.compare(mine, theirs);
      if (result > 0) finish('win', '이겼습니다!');
      else if (result < 0) finish('lose', '졌습니다');
      else finish('draw', '비겼습니다. 새 게임으로 다시 하세요');
    }
  };
})();
