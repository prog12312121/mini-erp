// Windows XP 테마의 창 버튼: 최대화/복원, 최소화·닫기(둘 다 작업 표시줄에 남고 누르면 다시 열림).
// 버튼은 항상 붙여 두고 CSS가 XP 테마에서만 보여줍니다.
const xpWindows = (() => {
  const main = document.querySelector('main');
  const tasks = document.getElementById('tasks');
  document.getElementById('taskbar').hidden = false;
  const states = new Map(); // 창 제목 -> 'min' | 'max' | 'closed' (화면을 다시 그려도 유지)

  const sizes = new Map(); // 창 제목 -> 드래그로 바꾼 크기
  // 크기 조절이 끝나면 저장해 두어 화면을 다시 그려도 유지
  addEventListener('pointerup', () => main.querySelectorAll('[data-win]').forEach(card => {
    const { width, height } = card.style;
    if (width || height) sizes.set(card.dataset.win, { width, height });
  }));

  function apply(card) {
    Object.assign(card.style, sizes.get(card.dataset.win));
    const state = states.get(card.dataset.win);
    for (const s of ['min', 'max', 'closed']) card.classList.toggle('win-' + s, state === s);
    const max = card.querySelector('.win-btns [data-act="max"]');
    max.textContent = state === 'max' ? '❐' : '□';
    max.title = state === 'max' ? '이전 크기로' : '최대화';
  }

  function drawTasks() {
    tasks.replaceChildren(...[...main.querySelectorAll('[data-win]')]
      .filter(card => ['min', 'closed'].includes(states.get(card.dataset.win)))
      .map(card => {
        const button = document.createElement('button');
        button.textContent = card.dataset.win;
        button.onclick = () => set(card, null);
        return button;
      }));
  }

  function set(card, state) {
    if (state) states.set(card.dataset.win, state);
    else states.delete(card.dataset.win);
    apply(card);
    drawTasks();
  }

  function decorate() {
    main.querySelectorAll('.card:not([data-win]):not(.login)').forEach(card => {
      const title = card.querySelector(':scope > h2');
      if (!title) return;
      card.dataset.win = title.textContent;
      const box = document.createElement('div');
      box.className = 'win-btns';
      box.innerHTML = `<button type="button" data-act="min" title="최소화">_</button>
        <button type="button" data-act="max">□</button>
        <button type="button" data-act="closed" class="close" title="닫기">✕</button>`;
      box.onclick = e => {
        e.stopPropagation();
        const act = e.target.dataset.act;
        if (act) set(card, states.get(card.dataset.win) === act ? null : act);
      };
      title.ondblclick = () => set(card, states.get(card.dataset.win) === 'max' ? null : 'max');
      card.append(box);
      // 창 안을 스크롤해도 제목 줄과 버튼은 제자리에
      card.onscroll = () => {
        const move = `translate(${card.scrollLeft}px, ${card.scrollTop}px)`;
        title.style.transform = box.style.transform = move;
      };
      apply(card);
    });
    drawTasks();
  }

  new MutationObserver(records => {
    if (records.some(r => [...r.addedNodes].some(n => n.classList?.contains('card') || n.querySelector?.('.card')))) decorate();
  }).observe(main, { childList: true, subtree: true });

  return { reset: () => states.clear() };
})();
