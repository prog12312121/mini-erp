// 문장 입력의 오타 감지와 한글 금액 표기.

// 35000 -> "3만5천원", 1234567 -> "123만4천5백67원"
function koreanWon(value) {
  let n = Math.round(Number(value));
  if (!n) return '0원';
  let out = '';
  for (const [size, name] of [[100000000, '억'], [10000, '만'], [1000, '천'], [100, '백']]) {
    if (n >= size) {
      out += Math.floor(n / size) + name;
      n %= size;
    }
  }
  return out + (n || '') + '원';
}

// 자모 단위로 몇 글자가 다른지 계산 (볼팬/볼펜 = 1). 앞뒤 자모가 바뀐 것도 1로 셈
function jamoDistance(a, b) {
  const x = a.normalize('NFD'), y = b.normalize('NFD');
  const d = Array.from({ length: x.length + 1 }, (_, i) => [i, ...Array(y.length).fill(0)]);
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[x.length][y.length];
}

// 돌려주는 값: { text: 고친 문장, fixes: [{from, to}] }
// 후보가 둘 이상으로 갈리면 추측하지 않고 오류를 냅니다.
function fixTypos(input, items, partners) {
  const keywords = ['구매', '판매', '매입', '매출', '구입', '입고', '출고', '납품', '발주', '품목', '추가', '등록',
    '고객사', '공급사', '거래처', '안전재고', '단위', '단가'];
  const adding = /(추가|등록|추기|등럭|둥록)/.test(input);
  // 새로 등록할 때는 이름이 새 것이므로 명령어만 검사
  const names = adding ? [] : [...items, ...partners].map(x => x.name);
  const words = [...new Set([...names, ...keywords])];
  const skip = /^(오늘|어제|그제|그저께|총|합계|새|신규)$/;
  const fixes = [];

  const nearest = word => {
    let best = 99, found = [];
    for (const target of words) {
      const length = target.normalize('NFD').length;
      const limit = length >= 9 ? 2 : length >= 4 ? 1 : 0;
      const distance = jamoDistance(word, target);
      if (distance > limit || distance > best) continue;
      if (distance < best) found = [];
      best = distance;
      found.push(target);
    }
    return { distance: best, found };
  };

  // 원 오타: 300언, 5만웜
  let text = input.replace(/([\d만천])\s*(언|웜|윈|워ㄴ)(?=\s|,|에|$)/g, (all, head, unit) => {
    fixes.push({ from: unit, to: '원' });
    return head + '원';
  });

  text = text.split(/(\s+|,(?!\d))/).map(token => {
    if (!token.trim() || /^[\d,]/.test(token) || skip.test(token) || names.some(n => token.includes(n))) return token;
    const particle = /(에서|에게|한테|으로|에|을|를|은|는|로)$/.exec(token)?.[0] || '';
    // 조사를 뗀 형태와 그대로인 형태 중 더 가까운 쪽을 사용
    const forms = [[token, '']];
    if (particle && token.length > particle.length) forms.unshift([token.slice(0, -particle.length), particle]);
    if (forms.some(([word]) => words.includes(word))) return token;
    const matches = forms.map(([word, tail]) => ({ word, tail, ...nearest(word) })).filter(m => m.found.length);
    if (!matches.length) return token;
    const match = matches.reduce((a, b) => (b.distance < a.distance ? b : a));
    if (match.found.length > 1) throw new Error(`"${match.word}"은(는) ${match.found.join(', ')} 중 무엇인가요? 정확히 써 주세요`);
    fixes.push({ from: match.word, to: match.found[0] });
    return match.found[0] + match.tail;
  }).join('');

  return { text, fixes };
}
