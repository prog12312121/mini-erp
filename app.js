const main = document.querySelector('main');
const nav = document.querySelector('nav');
const cfg = window.ERP_CONFIG || {};
const isDemo = cfg.mode !== 'supabase';
// persistSession: false = 로그인을 저장하지 않음 (창을 나가면 다시 로그인)
const db = isDemo ? null : supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: false } });
const store = isDemo ? demoStore() : supabaseStore(db);

const TABS = { dashboard: '📊 현황', items: '📦 품목·재고', partners: '🏢 거래처', purchase: '🛒 구매', sale: '💰 판매', ledger: '📒 재고 수불부' };
const NAMES = { purchase: '구매', sale: '판매' };
const KIND = { customer: '고객사', supplier: '공급사', both: '고객·공급' };
let tab = 'dashboard';
// 수정·삭제·전표 취소 가능 여부 (체험 모드는 항상 가능, 로그인 모드는 관리자만. DB에서도 막음)
let isAdmin = isDemo;
let ledgerItem = null;

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n).toLocaleString('ko-KR');
const won = n => num(n) + '원';
const total = order => order.erp_order_lines.reduce((s, l) => s + l.qty * l.price, 0);
const canTrade = (partner, type) => partner.kind === 'both' || partner.kind === (type === 'sale' ? 'customer' : 'supplier');

let msgTimer;
function toast(text) {
  const el = document.getElementById('msg');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => (el.hidden = true), 4000);
}
const guard = fn => async (...args) => {
  try { await fn(...args); } catch (e) { toast(e.message); }
};

// ── 테마 ──────────────────────────────────────────
const themeSelect = document.getElementById('theme');
themeSelect.value = localStorage.getItem('erp_theme')
  || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const applyTheme = () => {
  const root = document.documentElement;
  root.dataset.theme = themeSelect.value;
  // 윈도우 테마에서는 창 버튼과 작업 표시줄 사용
  root.toggleAttribute('data-windows', ['win98', 'xp', 'win7'].includes(themeSelect.value));
};
themeSelect.onchange = () => {
  localStorage.setItem('erp_theme', themeSelect.value);
  applyTheme();
};
applyTheme();

// ── 환율 (무료 공개 API, 하루 한 번 갱신) ─────────
const FX = [['USD', '미국 달러', 1], ['JPY', '일본 엔', 100], ['CNY', '중국 위안', 1]];
let fxCache = null; // 10분 동안은 다시 요청하지 않음

async function showRates(box) {
  try {
    if (!fxCache || Date.now() - fxCache.at > 10 * 60 * 1000) {
      const data = await (await fetch('https://open.er-api.com/v6/latest/USD')).json();
      if (data.result !== 'success') throw new Error('환율 응답 오류');
      fxCache = { at: Date.now(), rates: data.rates, updated: data.time_last_update_unix * 1000 };
    }
    const { rates, updated } = fxCache;
    box.querySelectorAll('b').forEach((cell, i) => {
      const [code, , unit] = FX[i];
      const value = rates.KRW / rates[code] * unit;
      if (!Number.isFinite(value)) throw new Error('환율 응답 오류');
      cell.textContent = value.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '원';
    });
    box.querySelector('[data-fx-time]').textContent = `${new Date(updated).toLocaleString('ko-KR')} 기준 (참고용)`;
  } catch {
    box.querySelector('[data-fx-time]').textContent = '환율을 가져오지 못했습니다';
  }
}

// ── CSV (엑셀) 내보내기 ──────────────────────────
function downloadCsv(name, columns, rows) {
  const cell = v => {
    let s = String(v ?? '');
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // 엑셀 수식 실행 방지
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = [columns.map(c => cell(c.label)), ...rows.map(r => columns.map(c => cell(c.value(r))))];
  const blob = new Blob(['﻿' + lines.map(l => l.join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}_${today()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ── PDF 내보내기 ─────────────────────────────────
// 인쇄용 표만 따로 만들어 브라우저의 "PDF로 저장"을 사용 (한글 글꼴 문제 없음)
function printPdf(title, columns, rows) {
  const area = document.getElementById('print');
  const cls = c => (c.num ? ' class="num"' : '');
  area.innerHTML = `<h1>${esc(title)}</h1><p>출력일 ${today()} · ${rows.length}건</p>
    <table><thead><tr>${columns.map(c => `<th${cls(c)}>${c.label}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${columns.map(c => `<td${cls(c)}>${c.num ? num(c.value(r)) : esc(c.value(r))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const pageTitle = document.title;
  document.title = `${title}_${today()}`; // 저장할 때 기본 파일 이름
  addEventListener('afterprint', () => (document.title = pageTitle), { once: true });
  print();
}

// ── 목록: 검색, 기간 필터, 내보내기 공통 ─────────
// columns: { label, value(row) 원본값, html?(row) 화면 표시, num? }
// pageSize를 주면 화면만 나눠 보여주고, 내보내기는 검색 결과 전체를 담음
const listPages = {}; // 목록 제목 -> 보던 페이지 (수정·삭제로 다시 그려도 유지)
function listCard({ title, columns, rows, dateKey, actions, pdf, pageSize }) {
  const card = document.createElement('div');
  card.className = 'card';
  card.innerHTML = `<h2>${title}</h2>
    <div class="row">
      <label>검색<input type="search" name="q" placeholder="검색어"></label>
      ${dateKey ? '<label>시작일<input type="date" name="from"></label><label>종료일<input type="date" name="to"></label>' : ''}
      <span class="spacer"></span>
      <button type="button" data-csv>엑셀(CSV) 내보내기</button>
      ${pdf ? '<button type="button" data-pdf>PDF 내보내기</button>' : ''}
    </div>
    <div data-body></div>`;
  const field = name => card.querySelector(`[name=${name}]`)?.value || '';
  let shown = rows;

  const draw = () => {
    const q = field('q').trim().toLowerCase();
    shown = rows.filter(r =>
      (!q || columns.some(c => String(c.value(r) ?? '').toLowerCase().includes(q)))
      && (!field('from') || r[dateKey] >= field('from'))
      && (!field('to') || r[dateKey] <= field('to')));
    const cls = c => (c.num ? ' class="num"' : '');
    const size = pageSize || shown.length || 1;
    const last = Math.max(1, Math.ceil(shown.length / size));
    const page = Math.min(listPages[title] || 1, last);
    const button = (to, text) => `<button type="button" data-page="${to}"${to < 1 || to > last ? ' disabled' : ''}${to === page ? ' class="primary" aria-current="page"' : ''}>${text}</button>`;
    const pager = last > 1
      ? `<div class="row pager">${button(page - 1, '◀ 이전')}${Array.from({ length: last }, (_, i) => button(i + 1, i + 1)).join('')}${button(page + 1, '다음 ▶')}</div>`
      : '';
    card.querySelector('[data-body]').innerHTML = shown.length
      ? `<table><thead><tr>${columns.map(c => `<th${cls(c)}>${c.label}</th>`).join('')}${actions ? '<th></th>' : ''}</tr></thead>
         <tbody>${shown.slice((page - 1) * size, page * size).map(r => `<tr>${columns.map(c =>
           `<td${cls(c)}>${c.html ? c.html(r) : c.num ? num(c.value(r)) : esc(c.value(r))}</td>`).join('')}${actions ? `<td>${actions(r)}</td>` : ''}</tr>`).join('')}</tbody></table>
         <p class="muted">${shown.length}건${last > 1 ? ` · ${page} / ${last} 페이지` : ''}</p>${pager}`
      : '<p class="muted">데이터가 없습니다.</p>';
  };
  card.oninput = () => {
    listPages[title] = 1; // 검색 조건이 바뀌면 첫 페이지부터
    draw();
  };
  card.querySelector('[data-body]').addEventListener('click', e => {
    const to = e.target.dataset.page;
    if (!to) return;
    listPages[title] = Number(to);
    draw();
  });
  card.querySelector('[data-csv]').onclick = () => downloadCsv(title, columns, shown);
  if (pdf) card.querySelector('[data-pdf]').onclick = () => printPdf(title, columns, shown);
  draw();
  main.append(card);
  return card;
}

// ── 자동화: 발주 추천 ─────────────────────────────
// 안전재고보다 적으면 안전재고의 2배까지 채우도록, 마지막으로 산 공급사에 제안
function reorderPlan(items, partners, orders) {
  const suppliers = partners.filter(p => canTrade(p, 'purchase'));
  return items.filter(i => i.stock < i.safety_stock).map(item => {
    const last = orders.find(o => o.type === 'purchase' && o.erp_order_lines.some(l => l.item_id === item.id));
    const supplier = suppliers.find(p => p.id === last?.partner_id) || suppliers[0];
    return { item, supplier, qty: item.safety_stock * 2 - item.stock };
  });
}

async function placeReorders(plan) {
  const groups = new Map();
  for (const p of plan) {
    if (!groups.has(p.supplier.id)) groups.set(p.supplier.id, []);
    groups.get(p.supplier.id).push({ item_id: p.item.id, qty: p.qty, price: Number(p.item.buy_price) });
  }
  for (const [supplierId, lines] of groups) await store.createOrder('purchase', supplierId, today(), lines);
  return groups.size;
}

// 추가하기 전 확인 창. 누른 버튼의 값을 돌려줌 (Esc·취소는 '')
function confirmDialog(title, body, fixes, text, onChange, choices = [['ok', '추가']]) {
  const dialog = document.createElement('dialog');
  dialog.innerHTML = `<h2>입력 확인 - ${title}</h2>
    <form method="dialog">
      ${fixes.length ? `<div class="typo"><b>⚠ 오타로 보여 고쳤습니다. 맞는지 확인하세요.</b>
        <ul>${fixes.map(f => `<li><s>${esc(f.from)}</s> → <b>${esc(f.to)}</b></li>`).join('')}</ul>
        고친 문장: ${esc(text)}</div>` : ''}
      <div class="scroll">${body}</div>
      <div class="row buttons">${choices.map(([value, label]) => `<button class="primary" value="${value}">${label}</button>`).join('')}${fixes.length ? '<button value="raw">고치지 않고 원문대로</button>' : ''}<button value="">취소 (다시 쓰기)</button></div>
    </form>`;
  document.body.append(dialog);
  dialog.onchange = onChange;
  dialog.showModal();
  // 오타를 고친 경우에는 Enter 연타로 저장되지 않게 취소에 초점
  dialog.querySelector(fixes.length ? 'button[value=""]' : 'select, button.primary').focus();
  return new Promise(resolve => {
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue);
    };
  });
}

// ── 자동화: 문장 입력 ─────────────────────────────
// 해석 결과를 보여주고 확인하면 저장
async function addBySentence(sentence, raw = false) {
  const [items, partners] = await Promise.all([store.items(), store.partners()]);
  const { text, fixes } = raw ? { text: sentence, fixes: [] } : fixTypos(sentence, items, partners);
  const r = parseSentence(text, items, partners);

  const money = v => `<b>${won(v)}</b> <span class="muted">(${koreanWon(v)})</span>`;
  const info = rows => `<table>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`;
  let title, body, onChange, choices;
  // 가격을 안 쓴 줄은 품목에 등록된 단가 사용
  const priceOf = (line, type) => line.price ?? Number(items.find(i => i.id === line.item_id)?.[type === 'sale' ? 'sell_price' : 'buy_price'] ?? 0);
  if (r.kind === 'order') {
    let partnerCell = r.partner && esc(r.partner.name) + (r.partner.isNew ? ' <b class="badge">새 거래처</b>' : '');
    if (r.type) r.lines.forEach(l => (l.price = priceOf(l, r.type)));
    else choices = [['purchase', '구매로 추가'], ['sale', '판매로 추가']];
    if (!r.partner) {
      // 거래처 생략: 같은 품목을 마지막으로 거래한 곳 → 최근 거래처 → 첫 거래처 순으로 선택
      const targets = partners.filter(p => canTrade(p, r.type));
      if (!targets.length) throw new Error(`${NAMES[r.type]}할 수 있는 거래처를 먼저 등록하세요`);
      const recent = (await store.orders())
        .filter(o => o.type === r.type && targets.some(p => p.id === o.partner_id))
        .sort((a, b) => b.order_date.localeCompare(a.order_date) || b.id - a.id);
      const last = recent.find(o => o.erp_order_lines.some(l => l.item_id === r.lines[0].item_id)) || recent[0];
      r.partner = targets.find(p => p.id === last?.partner_id) || targets[0];
      partnerCell = `<select aria-label="거래처">${targets.map(p =>
        `<option value="${p.id}" ${p === r.partner ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
        <div class="muted">문장에 없어서 자동으로 골랐습니다. 다르면 바꾸세요.</div>`;
      onChange = e => (r.partner = targets.find(p => p.id === Number(e.target.value)));
    }
    title = r.type ? `${NAMES[r.type]} 전표` : '구매인지 판매인지 골라 주세요';
    body = info([['일자', r.date], ['거래처', partnerCell]])
      + `<table><thead><tr><th>품목</th><th class="num">수량</th><th class="num">단가</th><th class="num">금액</th></tr></thead><tbody>${r.lines.map(l =>
        `<tr><td>${esc(l.name)}${l.isNew ? ' <b class="badge">새 품목</b>' : ''}</td><td class="num">${num(l.qty)} ${esc(l.unit)}</td><td class="num">${l.price === null ? '등록 단가' : money(l.price)}</td><td class="num">${l.price === null ? '-' : money(l.qty * l.price)}</td></tr>`).join('')}</tbody></table>`
      + (r.lines.some(l => l.isNew) ? '<p class="muted">새 품목은 자동 등록됩니다. 판매단가와 안전재고는 0이니 품목·재고에서 입력하세요.</p>' : '')
      + (r.lines.some(l => l.price === null) ? '' : `<p class="total">합계 ${money(r.lines.reduce((s, l) => s + l.qty * l.price, 0))}</p>`);
  } else if (r.kind === 'item') {
    const v = r.values;
    v.code = nextCode(items);
    title = '품목 등록';
    body = info([['품목코드', v.code], ['품목명', esc(v.name)], ['단위', esc(v.unit)],
      ['구매단가', money(v.buy_price)], ['판매단가', money(v.sell_price)], ['안전재고', num(v.safety_stock)]]);
  } else {
    const v = r.values;
    title = '거래처 등록';
    body = info([['거래처명', esc(v.name)], ['구분', KIND[v.kind]], ['연락처', esc(v.phone) || '-']]);
  }
  const answer = await confirmDialog(title, body, fixes, text, onChange, choices);
  if (!answer) return false;
  if (answer === 'raw') return addBySentence(sentence, true);

  if (r.kind === 'order') {
    r.type ||= answer;
    r.lines.forEach(l => (l.price = priceOf(l, r.type)));
    // 새 거래처 등록: 판매면 고객사, 구매면 공급사
    if (r.partner.isNew) {
      await store.save('partners', { name: r.partner.name, kind: r.type === 'sale' ? 'customer' : 'supplier', phone: '', memo: '' }, null);
      r.partner = (await store.partners()).find(p => p.name === r.partner.name);
    }
    // 새 품목을 먼저 등록하고 번호를 받아 전표에 연결
    let current = items;
    for (const line of r.lines.filter(l => l.isNew)) {
      if (!current.some(i => i.name === line.name)) {
        await store.save('items', { code: nextCode(current), name: line.name, unit: line.unit, buy_price: line.price, sell_price: 0, safety_stock: 0 }, null);
        current = await store.items();
      }
      line.item_id = current.find(i => i.name === line.name).id;
    }
    await store.createOrder(r.type, r.partner.id, r.date, r.lines.map(({ item_id, qty, price }) => ({ item_id, qty, price })));
  } else {
    await store.save(r.kind === 'item' ? 'items' : 'partners', r.values, null);
  }
  toast('추가했습니다');
  return true;
}

const nextCode = items => 'P' + String(Math.max(0, ...items.map(i => Number(/^P(\d+)$/.exec(i.code)?.[1] || 0))) + 1).padStart(3, '0');

// ── 화면 ──────────────────────────────────────────
const views = {
  async dashboard() {
    const [items, partners, orders] = await Promise.all([store.items(), store.partners(), store.orders()]);
    const now = new Date();
    const months = [5, 4, 3, 2, 1, 0].map(back =>
      new Date(now.getFullYear(), now.getMonth() - back, 1).toLocaleDateString('sv-SE').slice(0, 7));
    const sum = (type, month) => orders.filter(o => o.type === type && o.order_date.startsWith(month))
      .reduce((s, o) => s + total(o), 0);
    const monthly = months.map(m => ({ m, sale: sum('sale', m), buy: sum('purchase', m) }));
    const max = Math.max(1, ...monthly.flatMap(d => [d.sale, d.buy]));
    const sold = new Map();
    orders.filter(o => o.type === 'sale' && o.order_date >= months[0]).forEach(o =>
      o.erp_order_lines.forEach(l => sold.set(l.erp_items.name, (sold.get(l.erp_items.name) || 0) + l.qty * l.price)));
    const top = [...sold].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const plan = reorderPlan(items, partners, orders);
    const ready = plan.filter(p => p.supplier);
    const thisMonth = monthly.at(-1);

    main.innerHTML = `
      <div class="card"><h2>문장으로 입력</h2>
        <form id="quick" class="row">
          <input name="sentence" aria-label="문장으로 입력" autocomplete="off" placeholder="업체명 물품 개수 가격 (예: 미래상사 볼펜 10 500)">
          <button class="primary">추가</button>
        </form>
        <div class="muted">여러 품목: "미래상사 볼펜 10 500, 노트 5 1500" · 필요하면 "구매/판매", "어제"를 덧붙이세요<br>
          등록: "품목 추가 지우개 구매 200원 판매 400원 안전재고 30" / "고객사 추가 서울상사 02-123-4567"</div>
      </div>
      <div class="stats">
        <div class="card">이번 달 매출<b>${won(thisMonth.sale)}</b></div>
        <div class="card">이번 달 매입<b>${won(thisMonth.buy)}</b></div>
        <div class="card">재고 금액 (구매단가 기준)<b>${won(items.reduce((s, i) => s + i.stock * i.buy_price, 0))}</b></div>
        <div class="card">재고 부족 품목<b class="${plan.length ? 'low' : ''}">${plan.length}개</b></div>
      </div>
      <div id="fx">
        <div class="stats">${FX.map(([code, name, unit]) => `<div class="card">${name} (${unit} ${code})<b>…</b></div>`).join('')}</div>
        <div class="muted"><span data-fx-time>환율을 가져오는 중</span> · <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">Rates By Exchange Rate API</a></div>
      </div>
      <div class="charts">
        <div class="card"><h2>최근 6개월 매출·매입</h2>
          <div class="bars">${monthly.map(d => `
            <div class="month">
              <div class="pair">
                <i class="sale" style="height:${d.sale / max * 100}%" title="매출 ${won(d.sale)}"></i>
                <i class="buy" style="height:${d.buy / max * 100}%" title="매입 ${won(d.buy)}"></i>
              </div>${Number(d.m.slice(5))}월
            </div>`).join('')}</div>
          <div class="legend"><i class="sale"></i>매출<i class="buy"></i>매입</div>
        </div>
        <div class="card"><h2>많이 팔린 품목 (6개월 매출액)</h2>
          ${top.length ? top.map(([name, v]) => `
            <div class="rank"><span>${esc(name)}</span><div><i class="sale" style="width:${v / top[0][1] * 100}%"></i></div><span>${won(v)}</span></div>`).join('')
            : '<p class="muted">판매 내역이 없습니다.</p>'}
        </div>
      </div>
      <div class="card"><h2>자동 발주 추천</h2>
        ${plan.length ? `
          <table><thead><tr><th>품목</th><th class="num">현재고</th><th class="num">안전재고</th><th class="num">추천 수량</th><th>공급사</th><th class="num">예상 금액</th></tr></thead>
          <tbody>${plan.map(p => `<tr><td>${esc(p.item.name)}</td><td class="num low">${num(p.item.stock)}</td><td class="num">${num(p.item.safety_stock)}</td>
            <td class="num">${num(p.qty)}</td><td>${p.supplier ? esc(p.supplier.name) : '공급사를 등록하세요'}</td><td class="num">${won(p.qty * p.item.buy_price)}</td></tr>`).join('')}</tbody></table>
          <p><button class="primary" id="reorder" ${ready.length ? '' : 'disabled'}>추천대로 구매 전표 만들기</button></p>`
          : '<p class="muted">안전재고보다 적은 품목이 없습니다.</p>'}
      </div>`;

    showRates(main.querySelector('#fx')); // 기다리지 않음: 환율이 늦어도 현황은 바로 보임
    const quick = main.querySelector('#quick');
    quick.onsubmit = guard(async e => {
      e.preventDefault();
      const submit = quick.querySelector('button');
      submit.disabled = true;
      try {
        if (await addBySentence(quick.elements.sentence.value)) {
          await render();
          main.querySelector('#quick input').focus();
        }
      } finally {
        submit.disabled = false;
      }
    });

    const button = main.querySelector('#reorder');
    if (button) button.onclick = guard(async () => {
      const amount = ready.reduce((s, p) => s + p.qty * p.item.buy_price, 0);
      if (!confirm(`${ready.length}개 품목, ${won(amount)}의 구매 전표를 만들까요?\n(전표를 만들면 바로 재고에 반영됩니다)`)) return;
      button.disabled = true;
      try {
        toast(`구매 전표 ${await placeReorders(ready)}건을 만들었습니다`);
      } finally {
        await render();
      }
    });
  },

  async items() {
    const items = await store.items();
    crud('items', items, '품목', [
      { key: 'code', label: '품목코드 (자동)', value: nextCode(items), required: true },
      { key: 'name', label: '품목명', required: true },
      { key: 'unit', label: '단위', value: 'EA', required: true },
      { key: 'buy_price', label: '구매단가', type: 'number', value: 0 },
      { key: 'sell_price', label: '판매단가', type: 'number', value: 0 },
      { key: 'safety_stock', label: '안전재고', type: 'number', value: 0 },
    ], [
      { label: '코드', value: i => i.code },
      { label: '품목', value: i => i.name },
      { label: '단위', value: i => i.unit },
      { label: '구매단가', value: i => Number(i.buy_price), num: true },
      { label: '판매단가', value: i => Number(i.sell_price), num: true },
      { label: '안전재고', value: i => i.safety_stock, num: true },
      { label: '현재고', value: i => i.stock, num: true, html: i => `<span class="${i.stock < i.safety_stock ? 'low' : ''}">${num(i.stock)}</span>` },
    ], i => `<button data-ledger="${i.id}">수불</button> `);
  },

  async partners() {
    crud('partners', await store.partners(), '거래처', [
      { key: 'name', label: '거래처명', required: true },
      { key: 'kind', label: '구분', options: KIND },
      { key: 'phone', label: '연락처' },
      { key: 'memo', label: '메모' },
    ], [
      { label: '거래처명', value: p => p.name },
      { label: '구분', value: p => KIND[p.kind] },
      { label: '연락처', value: p => p.phone },
      { label: '메모', value: p => p.memo },
    ]);
  },

  purchase: () => orderView('purchase'),
  sale: () => orderView('sale'),

  async ledger() {
    const [items, orders] = await Promise.all([store.items(), store.orders()]);
    if (!items.length) {
      main.innerHTML = '<div class="card">먼저 품목을 등록하세요.</div>';
      return;
    }
    const item = items.find(i => i.id === ledgerItem) || items[0];
    let balance = 0;
    const rows = [...orders].reverse().flatMap(o => o.erp_order_lines
      .filter(l => l.item_id === item.id)
      .map(l => {
        const inQty = o.type === 'purchase' ? l.qty : 0;
        const outQty = o.type === 'sale' ? l.qty : 0;
        balance += inQty - outQty;
        return { date: o.order_date, id: o.id, type: NAMES[o.type], partner: o.erp_partners.name, inQty, outQty, price: Number(l.price), balance };
      }));

    main.innerHTML = `<div class="card"><h2>품목 선택</h2>
      <div class="row"><label>품목<select id="item">${items.map(i =>
        `<option value="${i.id}" ${i === item ? 'selected' : ''}>${esc(i.code)} ${esc(i.name)}</option>`).join('')}</select></label>
      <b>현재고 ${num(item.stock)} ${esc(item.unit)}</b></div></div>`;
    main.querySelector('#item').onchange = guard(async e => {
      ledgerItem = Number(e.target.value);
      await render();
    });
    listCard({
      title: '수불 내역',
      dateKey: 'date',
      rows,
      columns: [
        { label: '일자', value: r => r.date },
        { label: '전표', value: r => String(r.id) },
        { label: '구분', value: r => r.type },
        { label: '거래처', value: r => r.partner },
        { label: '입고', value: r => r.inQty, num: true },
        { label: '출고', value: r => r.outQty, num: true },
        { label: '단가', value: r => r.price, num: true },
        { label: '잔량', value: r => r.balance, num: true },
      ],
    });
  },
};

// 품목·거래처 공통: 등록/수정 폼 + 목록
function crud(table, rows, title, fields, columns, extraActions = () => '') {
  const input = f => f.options
    ? `<select name="${f.key}">${Object.entries(f.options).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>`
    : `<input name="${f.key}" type="${f.type || 'text'}" value="${esc(f.value)}" ${f.type === 'number' ? 'min="0" step="1" required' : ''} ${f.required ? 'required' : ''}>`;

  main.innerHTML = `
    <div class="card"><h2 id="formTitle">${title} 등록</h2>
      <form class="row">
        ${fields.map(f => `<label>${f.label}${input(f)}</label>`).join('')}
        <button class="primary">저장</button>
        <button type="button" id="cancelEdit" hidden>수정 취소</button>
      </form>
    </div>`;
  const form = main.querySelector('form');
  let editId = null;

  const list = listCard({
    title: `${title} 목록`, rows, columns, pdf: table === 'items', pageSize: table === 'items' ? 20 : 0,
    actions: r => extraActions(r) + (isAdmin ? `<button data-edit="${r.id}">수정</button> <button data-del="${r.id}">삭제</button>` : ''),
  });

  form.onsubmit = guard(async e => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    for (const f of fields) {
      values[f.key] = f.type === 'number' ? Number(values[f.key]) : values[f.key].trim();
      if (f.required && values[f.key] === '') throw new Error(`${f.label}을(를) 입력하세요`);
    }
    await store.save(table, values, editId);
    toast('저장했습니다');
    await render();
  });
  main.querySelector('#cancelEdit').onclick = guard(render);

  // 검색하면 표를 다시 그리므로 카드에 한 번만 연결
  list.onclick = guard(async e => {
    const { edit, del, ledger } = e.target.dataset;
    if (ledger) {
      ledgerItem = Number(ledger);
      tab = 'ledger';
      await render();
    } else if (edit) {
      const row = rows.find(r => r.id === Number(edit));
      editId = row.id;
      fields.forEach(f => (form.elements[f.key].value = row[f.key] ?? ''));
      main.querySelector('#formTitle').textContent = `${title} 수정`;
      main.querySelector('#cancelEdit').hidden = false;
      form.scrollIntoView();
    } else if (del && confirm('삭제할까요?')) {
      await store.remove(table, Number(del));
      await render();
    }
  });
}

async function orderView(type) {
  const [items, partners, orders] = await Promise.all([store.items(), store.partners(), store.orders()]);
  const name = NAMES[type];
  const priceKey = type === 'sale' ? 'sell_price' : 'buy_price';
  const targets = partners.filter(p => canTrade(p, type));
  const mine = orders.filter(o => o.type === type);
  const lastPartner = mine.length ? mine.reduce((a, b) => (b.id > a.id ? b : a)).partner_id : null;

  main.innerHTML = `
    <div class="card"><h2>${name} 등록</h2>
      ${targets.length && items.length ? `
      <form>
        <div class="row">
          <label>거래처<select name="partner">${targets.map(p =>
            `<option value="${p.id}" ${p.id === lastPartner ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
          <label>일자<input name="date" type="date" value="${today()}" required></label>
        </div>
        <div id="lines"></div>
        <div class="row">
          <button type="button" id="addLine">+ 품목 추가</button>
          <b id="sum"></b>
          <button class="primary">${name} 확정</button>
        </div>
      </form>` : '<p>먼저 품목과 거래처를 등록하세요.</p>'}
    </div>`;

  const list = listCard({
    title: `${name} 내역`,
    dateKey: 'order_date',
    rows: mine,
    columns: [
      { label: '번호', value: o => String(o.id) },
      { label: '일자', value: o => o.order_date },
      { label: '거래처', value: o => o.erp_partners.name },
      { label: '품목', value: o => o.erp_order_lines.map(l => `${l.erp_items.name} ${l.qty}`).join(', ') },
      { label: '금액', value: total, num: true },
    ],
    actions: isAdmin ? o => `<button data-cancel="${o.id}">취소</button>` : undefined,
  });
  list.onclick = guard(async e => {
    const id = Number(e.target.dataset.cancel);
    if (!id || !confirm('이 전표를 취소(삭제)할까요?')) return;
    await store.cancelOrder(id);
    await render();
  });

  const form = main.querySelector('form');
  if (!form) return;
  const box = form.querySelector('#lines');
  const readLines = () => [...box.children].map(row => ({
    item_id: Number(row.querySelector('select').value),
    qty: Number(row.querySelector('[name=qty]').value),
    price: Number(row.querySelector('[name=price]').value),
  }));
  const updateSum = () => {
    form.querySelector('#sum').textContent = '합계 ' + won(readLines().reduce((s, l) => s + l.qty * l.price, 0));
  };
  const addLine = () => {
    // 아직 고르지 않은 품목을 자동 선택
    const used = readLines().map(l => l.item_id);
    const next = items.find(i => !used.includes(i.id)) || items[0];
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `
      <label>품목<select>${items.map(i =>
        `<option value="${i.id}" ${i === next ? 'selected' : ''}>${esc(i.name)} (재고 ${i.stock})</option>`).join('')}</select></label>
      <label>수량<input name="qty" type="number" min="1" step="1" value="1" required></label>
      <label>단가<input name="price" type="number" min="0" step="1" value="${next[priceKey]}" required></label>
      <button type="button">삭제</button>`;
    row.querySelector('select').onchange = e => {
      row.querySelector('[name=price]').value = items.find(i => i.id === Number(e.target.value))[priceKey];
      updateSum();
    };
    row.querySelector('button').onclick = () => {
      if (box.children.length > 1) row.remove();
      updateSum();
    };
    box.append(row);
    updateSum();
  };

  form.querySelector('#addLine').onclick = addLine;
  form.oninput = updateSum;
  form.onsubmit = guard(async e => {
    e.preventDefault();
    const button = form.querySelector('.primary');
    button.disabled = true; // 두 번 눌러 중복 등록되는 것 방지
    try {
      await store.createOrder(type, Number(form.elements.partner.value), form.elements.date.value, readLines());
    } finally {
      button.disabled = false;
    }
    toast(`${name} 전표를 등록했습니다`);
    await render();
  });
  addLine();
}

// ── 시작 ──────────────────────────────────────────
async function render() {
  nav.innerHTML = Object.entries(TABS).map(([k, t]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${t}</button>`).join('');
  await views[tab]();
}
nav.onclick = guard(async e => {
  if (!e.target.dataset.tab) return;
  tab = e.target.dataset.tab;
  xpWindows.reset(); // 메뉴를 누르면 닫은 창이 다시 열림
  await render();
});

// 로그인을 유지한 채 DB에서 다시 읽기 (브라우저 새로고침은 로그인이 풀림)
const refresh = document.getElementById('refresh');
refresh.onclick = guard(async () => {
  refresh.disabled = true;
  try {
    await render();
    refresh.textContent = '✔ 최신 상태';
    setTimeout(() => (refresh.textContent = '🔄 새로고침'), 1500);
  } finally {
    refresh.disabled = false;
  }
});

if (isDemo) {
  document.getElementById('demoTools').hidden = false;
  document.getElementById('seed').onclick = guard(async () => {
    if ((await store.items()).length && !confirm('지금 체험 데이터를 지우고 예시 데이터로 바꿀까요?')) return;
    store.seed();
    await render();
  });
  document.getElementById('reset').onclick = guard(async () => {
    if (!confirm('체험 데이터를 전부 지울까요?')) return;
    store.reset();
    await render();
  });
  guard(render)();
} else {
  startAuth(db, store.run);
}
