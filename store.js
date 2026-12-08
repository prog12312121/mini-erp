// 데이터 계층. 화면(app.js)은 아래 함수만 사용하므로 저장 방식을 바꿔 끼울 수 있습니다.
//   items() partners() orders() save(table, values, id) remove(table, id)
//   createOrder(type, partnerId, date, lines) cancelOrder(id)

const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD (현지 시간)

// ── 체험 모드: 이 브라우저(localStorage)에만 저장 ──────────────
function demoStore() {
  const KEY = 'erp_demo';
  const empty = () => ({ seq: 0, items: [], partners: [], orders: [] });
  const load = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || empty(); } catch { return empty(); }
  };
  const write = data => localStorage.setItem(KEY, JSON.stringify(data));

  const stockOf = (data, itemId) => data.orders.reduce((sum, o) => sum + o.lines
    .filter(l => l.item_id === itemId)
    .reduce((s, l) => s + (o.type === 'purchase' ? l.qty : -l.qty), 0), 0);
  const names = (data, ids) => data.items.filter(i => ids.includes(i.id)).map(i => i.name).join(', ');

  function addOrder(data, type, partnerId, date, lines) {
    if (!lines.length) throw new Error('품목이 없습니다');
    if (lines.some(l => !(Number.isInteger(l.qty) && l.qty > 0) || !(l.price >= 0))) throw new Error('수량과 단가를 확인하세요');
    data.orders.push({ id: ++data.seq, type, partner_id: partnerId, order_date: date, lines });
    const short = lines.map(l => l.item_id).filter(id => stockOf(data, id) < 0);
    if (short.length) throw new Error('재고 부족: ' + names(data, short));
  }

  return {
    async items() {
      const data = load();
      return data.items.map(i => ({ ...i, stock: stockOf(data, i.id) })).sort((a, b) => a.code.localeCompare(b.code));
    },
    async partners() {
      return load().partners.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    },
    async orders() {
      const data = load();
      const find = (list, id) => list.find(x => x.id === id);
      return data.orders.map(o => ({
        ...o,
        erp_partners: { name: find(data.partners, o.partner_id).name },
        erp_order_lines: o.lines.map(l => ({ ...l, erp_items: { name: find(data.items, l.item_id).name } })),
      })).sort((a, b) => b.order_date.localeCompare(a.order_date) || b.id - a.id);
    },
    async save(table, values, id) {
      const data = load();
      const list = data[table];
      if (table === 'items' && list.some(x => x.code === values.code && x.id !== id)) throw new Error('이미 있는 품목코드입니다');
      if (id) Object.assign(list.find(x => x.id === id), values);
      else list.push({ ...values, id: ++data.seq });
      write(data);
    },
    async remove(table, id) {
      const data = load();
      const used = data.orders.some(o => table === 'partners' ? o.partner_id === id : o.lines.some(l => l.item_id === id));
      if (used) throw new Error('전표에서 사용 중이라 삭제할 수 없습니다');
      data[table] = data[table].filter(x => x.id !== id);
      write(data);
    },
    async createOrder(type, partnerId, date, lines) {
      const data = load();
      addOrder(data, type, partnerId, date, lines); // 예외가 나면 저장하지 않음
      write(data);
    },
    async cancelOrder(id) {
      const data = load();
      const order = data.orders.find(o => o.id === id);
      if (!order) return;
      data.orders = data.orders.filter(o => o !== order);
      const short = order.lines.map(l => l.item_id).filter(i => stockOf(data, i) < 0);
      if (short.length) throw new Error('취소 불가, 이미 판매된 재고: ' + names(data, short));
      write(data);
    },
    reset() {
      write(empty());
    },
    seed() {
      const data = empty();
      const add = (list, v) => (list.push({ ...v, id: ++data.seq }), data.seq);
      const supplierA = add(data.partners, { name: '한빛문구유통', kind: 'supplier', phone: '02-000-1000', memo: '필기구' });
      const supplierB = add(data.partners, { name: '대성지업', kind: 'supplier', phone: '031-000-2000', memo: '용지' });
      const customers = ['새솔초등학교', '미래상사'].map(name => add(data.partners, { name, kind: 'customer', phone: '', memo: '' }));
      const items = [
        ['볼펜', 'EA', 300, 500, 100, supplierA],
        ['노트', '권', 900, 1500, 50, supplierA],
        ['A4용지', '박스', 18000, 25000, 20, supplierB],
        ['파일철', 'EA', 600, 1000, 40, supplierA],
        ['포스트잇', '팩', 1200, 2000, 30, supplierA],
      ].map(([name, unit, buy, sell, safety, supplier], n) => ({
        buy, sell, safety, supplier,
        id: add(data.items, { code: 'P00' + (n + 1), name, unit, buy_price: buy, sell_price: sell, safety_stock: safety }),
      }));

      const now = new Date();
      for (let back = 5; back >= 0; back--) {
        // 이번 달은 오늘 이후 날짜가 생기지 않게 함
        const day = d => new Date(now.getFullYear(), now.getMonth() - back, back ? d : Math.min(d, now.getDate())).toLocaleDateString('sv-SE');
        items.forEach((it, n) => {
          const bought = it.safety + 20 + ((back * 7 + n * 11) % 30);
          addOrder(data, 'purchase', it.supplier, day(2), [{ item_id: it.id, qty: bought, price: it.buy }]);
          // 이번 달에는 일부 품목을 많이 팔아 발주 추천이 보이게 함
          const sold = back === 0 && n % 2 === 0
            ? stockOf(data, it.id) - Math.floor(it.safety / 2)
            : Math.round(bought * 0.8);
          addOrder(data, 'sale', customers[(back + n) % 2], day(12 + n), [{ item_id: it.id, qty: sold, price: it.sell }]);
        });
      }
      write(data);
    },
  };
}

// ── Supabase 모드: 로그인 기능을 붙일 때 사용 ─────────────────
function supabaseStore(db) {
  const run = async query => {
    const { data, error } = await query;
    if (!error) return data;
    if (error.code === '23503') throw new Error('전표에서 사용 중이라 삭제할 수 없습니다');
    if (error.code === '23505') throw new Error('이미 있는 품목코드입니다');
    throw new Error(error.message);
  };
  return {
    run,
    items: () => run(db.from('erp_stock').select('*').order('code')),
    partners: () => run(db.from('erp_partners').select('*').order('name')),
    orders: () => run(db.from('erp_orders')
      .select('*, erp_partners(name), erp_order_lines(item_id, qty, price, erp_items(name))')
      .order('order_date', { ascending: false }).order('id', { ascending: false })),
    save: (table, values, id) => run(id
      ? db.from('erp_' + table).update(values).eq('id', id)
      : db.from('erp_' + table).insert(values)),
    remove: (table, id) => run(db.from('erp_' + table).delete().eq('id', id)),
    createOrder: (type, partnerId, date, lines) => run(db.rpc('erp_create_order',
      { p_type: type, p_partner_id: partnerId, p_date: date, p_lines: lines })),
    cancelOrder: id => run(db.rpc('erp_cancel_order', { p_id: id })),
  };
}
