// 로그인(supabase 모드): 아이디·비밀번호 → 코드 → 사용. 권한 검사는 DB가 합니다(schema_login.sql).
// 로그인 정보는 저장하지 않으므로 창을 닫거나 새로고침하면 다시 로그인해야 합니다.
function startAuth(db, run) {
  const logout = document.getElementById('logout');
  const refresh = document.getElementById('refresh');
  const card = (title, inner) => {
    nav.innerHTML = '';
    logout.hidden = refresh.hidden = true;
    main.innerHTML = `<div class="card login"><h2>${title}</h2>${inner}</div>`;
    return main.querySelector('form');
  };
  const note = text => (main.querySelector('[data-note]').textContent = text);
  // 처리 중에는 버튼을 막고, 오류는 화면에 표시
  const busy = (form, fn) => async e => {
    e?.preventDefault();
    const buttons = form.querySelectorAll('button');
    buttons.forEach(b => (b.disabled = true));
    try {
      await fn();
    } catch (error) {
      toast(error.message === 'Invalid login credentials' ? '아이디 또는 비밀번호가 다릅니다'
        : /already registered/i.test(error.message) ? '이미 사용 중인 아이디입니다' : error.message);
    } finally {
      buttons.forEach(b => (b.disabled = false));
    }
  };

  // Supabase 인증은 이메일 형식이 필요해서 아이디를 내부 주소로 바꿔 사용
  const toEmail = id => `${id.trim().toLowerCase()}@mini-erp.local`;
  const idField = `<label>아이디<input name="loginId" required minlength="4" maxlength="20" pattern="[A-Za-z0-9_]+"
    title="영문, 숫자, _ 4~20자" autocomplete="username" autocapitalize="none" spellcheck="false"></label>`;
  const passwordField = auto => `<label>비밀번호<input name="password" type="password" minlength="6" required autocomplete="${auto}"></label>`;
  const credentials = form => ({ email: toEmail(form.elements.loginId.value), password: form.elements.password.value });

  function showLogin(message = '') {
    const form = card('로그인', `<form>
      ${idField}${passwordField('current-password')}
      <button class="primary">로그인</button>
      <button type="button" data-signup>회원가입</button>
      </form>
      <p data-note role="status"></p>`);
    note(message);
    form.querySelector('[data-signup]').onclick = showSignup;
    form.onsubmit = busy(form, async () => {
      await run(db.auth.signInWithPassword(credentials(form)));
      const status = await run(db.rpc('erp_my_status'));
      showCode(status);
    });
  }

  function showSignup() {
    const form = card('회원가입', `<form>
      ${idField}${passwordField('new-password')}
      <label>이름<input name="displayName" required maxlength="30" autocomplete="name"></label>
      <button class="primary">가입하기</button>
      <button type="button" data-back>처음으로</button>
      </form>
      <p class="muted">아이디는 영문, 숫자, _ 로 4~20자, 비밀번호는 6자 이상입니다.</p>`);
    form.querySelector('[data-back]').onclick = () => showLogin();
    form.onsubmit = busy(form, async () => {
      const name = form.elements.displayName.value.trim();
      if (!name) throw new Error('이름을 입력하세요');
      const data = await run(db.auth.signUp({ ...credentials(form), options: { data: { name } } }));
      if (data.session) await db.auth.signOut();
      showLogin(data.session
        ? '가입되었습니다. 로그인하세요.'
        : '가입을 마칠 수 없습니다. 관리자에게 "Confirm email" 설정을 꺼 달라고 알려 주세요.');
    });
  }

  // ── 코드 입력 화면 (고치려면 여기. 코드 값 자체는 DB의 erp_temp_code) ──
  function showCode(status) {
    const form = card('코드 입력', `<p class="greeting">${esc(status.name || '회원')}님 반갑습니다.</p><form>
      <label>발급받은 코드를 입력해주세요<input name="code" required autocomplete="off" inputmode="numeric" maxlength="20"></label>
      <button class="primary">확인</button>
      <button type="button" data-back>처음으로</button>
      </form>
      <p data-note role="status"></p>`);
    form.querySelector('[data-back]').onclick = signOut;
    form.elements.code.focus();
    form.onsubmit = busy(form, async () => {
      const result = await run(db.rpc('erp_verify_code', { p_code: form.elements.code.value }));
      if (result !== 'ok') {
        note({
          wrong: '코드가 다릅니다. 5번 틀리면 10분 동안 잠깁니다.',
          locked: '여러 번 틀려서 잠겼습니다. 10분 뒤에 다시 시도하세요.',
          blocked: '차단된 계정입니다. 관리자에게 문의하세요.',
        }[result]);
        return;
      }
      logout.hidden = refresh.hidden = false;
      isAdmin = !!status.admin;
      if (status.admin && window.ERP_CONFIG.adminMenu !== false) TABS.users = '👤 회원 관리';
      await render();
    });
  }

  async function signOut() {
    try {
      await db.rpc('erp_logout');
      await db.auth.signOut();
    } finally {
      location.reload(); // 화면에 남은 데이터까지 지움
    }
  }

  // 관리자 화면: 회원 차단 / 해제
  views.users = async () => {
    const users = await run(db.rpc('erp_admin_list'));
    main.innerHTML = '';
    const list = listCard({
      title: '회원 관리',
      rows: users,
      columns: [
        { label: '아이디', value: u => u.login_id },
        { label: '이름', value: u => u.name },
        { label: '가입일', value: u => new Date(u.created_at).toLocaleDateString('sv-SE') },
        { label: '상태', value: u => (u.is_admin ? '관리자' : u.blocked ? '차단됨' : '사용 가능') },
      ],
      actions: u => (u.is_admin ? '' : u.blocked
        ? `<button data-approve="${u.user_id}">차단 해제</button>`
        : `<button data-revoke="${u.user_id}">차단</button>`),
    });
    list.onclick = guard(async e => {
      const { approve, revoke } = e.target.dataset;
      const user = users.find(u => u.user_id === (approve || revoke));
      if (!user) return;
      if (!confirm(`${user.name}(${user.login_id}) 님을 ${approve ? '차단 해제' : '차단'}할까요?`)) return;
      await run(db.rpc(approve ? 'erp_admin_approve' : 'erp_admin_revoke', { p_user: approve || revoke }));
      await render();
    });
  };

  logout.onclick = signOut;
  addEventListener('pageshow', e => e.persisted && location.reload()); // 뒤로가기로 돌아온 경우
  showLogin();
}
