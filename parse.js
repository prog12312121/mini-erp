// 한 문장을 해석해 "무엇을 추가할지"를 돌려줍니다. 외부 AI 없이 규칙으로 동작합니다.
// 애매하면 추측하지 않고 오류를 냅니다.
function parseSentence(input, items, partners) {
  let text = input.trim().replace(/(\d),(?=\d{3})/g, '$1');
  if (!text) throw new Error('문장을 입력하세요');
  const adding = /(추가|등록)/.test(text);
  const money = (n, unit) => Math.round(Number(n) * (unit === '만' ? 10000 : unit === '천' ? 1000 : 1));

  // 문장에서 패턴을 찾아 꺼내고 지움
  const take = re => {
    const m = re.exec(text);
    if (m) text = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
    return m;
  };
  const restName = () => text.split(/\s+/)
    .filter(w => w && !/^(을|를|로|으로|에|추가|등록|새|신규)$|^(추가|등록)(해|해줘|해주세요|함)$/.test(w))
    .join(' ').replace(/(을|를)$/, '').trim();

  // 1) 품목 등록: "품목 추가 지우개 구매 200원 판매 400원 안전재고 30 단위 개"
  if (adding && /품목/.test(text)) {
    take(/(새|신규)?\s*품목(을|를)?/);
    const safety = take(/안전\s*재고\s*(\d+)\s*(개)?/);
    const unit = take(/단위\s*([^\s]+)/);
    const price = label => {
      const m = take(new RegExp(label + '\\s*(?:단가|가격|가)?\\s*(\\d+(?:\\.\\d+)?)\\s*(만|천)?\\s*원?'));
      return m ? money(m[1], m[2]) : 0;
    };
    const buy = price('(?:구매|매입)');
    const sell = price('(?:판매|매출)');
    const name = restName();
    if (!name) throw new Error('품목명을 알 수 없습니다');
    if (items.some(i => i.name === name)) throw new Error(`이미 있는 품목입니다: ${name}`);
    return { kind: 'item', values: { name, unit: unit?.[1] || 'EA', buy_price: buy, sell_price: sell, safety_stock: Number(safety?.[1] || 0) } };
  }

  // 2) 거래처 등록: "공급사 추가 서울상사 02-123-4567"
  if (adding && /(거래처|고객사|공급사)/.test(text)) {
    const phone = take(/\d{2,4}-\d{3,4}(-\d{4})?/);
    const customer = take(/고객(사)?/);
    const supplier = take(/공급(사)?/);
    take(/거래처(를|을)?/);
    const name = restName();
    if (!name) throw new Error('거래처명을 알 수 없습니다');
    if (partners.some(p => p.name === name)) throw new Error(`이미 있는 거래처입니다: ${name}`);
    const kind = customer && !supplier ? 'customer' : supplier && !customer ? 'supplier' : 'both';
    return { kind: 'partner', values: { name, kind, phone: phone?.[0] || '', memo: '' } };
  }

  // 3) 전표: "업체명 물품 개수 가격, 물품 개수 가격"  예) "미래상사 노트 20 1500, 볼펜 10 500"
  //    앞에 날짜(어제, 12월 3일), 어디든 "구매/판매"를 덧붙일 수 있음. 가격은 1개당 단가
  let date = today();
  const ymd = (y, m, d) => {
    const value = new Date(y, m - 1, d);
    if (value.getMonth() !== m - 1) throw new Error('날짜를 확인하세요');
    return value.toLocaleDateString('sv-SE');
  };
  const iso = take(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  const md = iso ? null : take(/(\d{1,2})월\s*(\d{1,2})일/);
  const relative = take(/(그저께|그제|어제|오늘)/);
  if (iso) date = ymd(+iso[1], +iso[2], +iso[3]);
  else if (md) date = ymd(new Date().getFullYear(), +md[1], +md[2]);
  else if (relative && relative[1] !== '오늘') {
    const d = new Date();
    d.setDate(d.getDate() - (relative[1] === '어제' ? 1 : 2));
    date = d.toLocaleDateString('sv-SE');
  }

  const BUY = /^(구매|매입|구입|입고|발주|샀어|샀음|사옴)$/;
  const SELL = /^(판매|매출|출고|납품|팔았어|팔았음|팔림)$/;
  const UNIT = '개|권|박스|팩|EA|병|장|통|세트|롤|자루|봉|켤레|대|kg';
  const qtyForm = new RegExp(`^(-?\\d+(?:\\.\\d+)?)(${UNIT})?$`);
  // 500, 300원, 2만원, 2만5천원, 1.5만, 1억2000만원
  const readPrice = word => {
    const n = String.raw`(\d+(?:\.\d+)?)`;
    const m = new RegExp(`^(?:${n}억)?(?:${n}만)?(?:${n}천)?(?:${n}백)?${n}?원?에?$`).exec(word);
    if (!m || !m.slice(1).some(Boolean)) return null;
    return Math.round([1e8, 1e4, 1e3, 100, 1].reduce((sum, size, i) => sum + Number(m[i + 1] || 0) * size, 0));
  };
  const format = '"업체명 물품 개수 가격" 순서로 써 주세요 (예: 미래상사 볼펜 10 500)';

  let said = null;
  const segments = text.split(/[,\n]/).map(part => part.split(/\s+/).filter(word => {
    const type = BUY.test(word) ? 'purchase' : SELL.test(word) ? 'sale' : null;
    if (!word || !type) return !!word;
    if (said && said !== type) throw new Error('"구매"와 "판매"는 한 번에 하나만 쓸 수 있습니다');
    said = type;
    return false;
  })).filter(words => words.length);
  if (!segments.length) throw new Error(format);

  let partner = null;
  const lines = segments.map((words, index) => {
    const at = words.findIndex(w => qtyForm.test(w));
    if (at < 1) throw new Error(format);
    let name = words.slice(0, at);

    if (index === 0) {
      const joined = name.join(' ');
      const known = [...partners].sort((a, b) => b.name.length - a.name.length)
        .find(p => new RegExp(`^${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(에서|에게|한테|에)?( |$)`).test(joined));
      if (known) {
        partner = known;
        name = name.slice(known.name.split(' ').length);
      } else if (name.length > 1 && !items.some(i => i.name === joined || i.name === name[0])) {
        partner = { id: null, name: name[0].replace(/(에서|에게|한테|에)$/, ''), isNew: true };
        name = name.slice(1);
      }
    }
    name = name.join(' ');
    if (!name) throw new Error(format);

    const [, count, attached] = qtyForm.exec(words[at]);
    const qty = Number(count);
    if (!Number.isInteger(qty) || qty <= 0) throw new Error('개수는 1 이상의 정수여야 합니다');
    let rest = words.slice(at + 1);
    let unit = attached;
    if (!unit && new RegExp(`^(${UNIT})$`).test(rest[0] || '')) [unit, ...rest] = rest;
    const price = rest.length ? readPrice(rest[0]) : null;
    if (rest.length > 1 || (rest.length && price === null)) throw new Error(`"${name}" 뒤를 확인하세요. 품목이 여러 개면 쉼표로 나눠 주세요`);

    const item = items.find(i => i.name === name);
    return {
      item_id: item?.id ?? null, name, unit: item?.unit || unit || 'EA', qty,
      price, isNew: !item,
    };
  });

  const fresh = lines.find(l => l.isNew);
  const type = said
    || (partner?.kind === 'customer' ? 'sale' : partner?.kind === 'supplier' ? 'purchase' : null)
    || (fresh ? 'purchase' : null); // null이면 확인 창에서 고름
  if (type === 'sale' && fresh) throw new Error(`"${fresh.name}"은(는) 등록 안 된 품목이라 재고가 없습니다. 먼저 구매로 입력하세요`);
  if (partner?.kind && partner.kind !== 'both' && type && partner.kind !== (type === 'sale' ? 'customer' : 'supplier')) {
    throw new Error(`${partner.name}은(는) ${type === 'sale' ? '고객사' : '공급사'}가 아닙니다`);
  }
  if (!partner && !type) throw new Error('업체명을 쓰거나 "구매" 또는 "판매"를 붙여 주세요');

  return { kind: 'order', type, date, partner, lines };
}
