'use strict';
(async function () {
  const status = document.getElementById('admin-status');
  const login = document.getElementById('sign-in');
  const switchAccount = document.getElementById('switch-account');
  const logout = document.getElementById('sign-out');
  const screen = document.getElementById('login-screen');
  const workspace = document.getElementById('workspace');
  const retry = document.getElementById('retry-login');
  const assets = document.currentScript.dataset;
  const sdkBase = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-';
  let manager;
  let revision = 0;

  function deadline(operation, message) {
    let timer;
    return Promise.race([operation, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), 10000);
    })]).finally(() => clearTimeout(timer));
  }

  function script(src) {
    return deadline(new Promise((resolve, reject) => {
      const node = document.createElement('script');
      node.src = src;
      node.onload = resolve;
      node.onerror = () => reject(new Error('Could not load sign-in script'));
      document.head.append(node);
    }), 'Script load timed out');
  }

  function failed(message) {
    status.textContent = message;
    retry.hidden = false;
  }
  retry.onclick = () => location.reload();
  const studio = script(assets.studio).then(() => true, () => false);

  try {
    const configPromise = deadline((async () => {
      const response = await fetch('/api/config', { cache: 'no-store' });
      if (!response.ok) throw new Error('Firebase initialization unavailable');
      const config = await response.json();
      if (!config.projectId) throw new Error('Firebase project is missing');
      return config;
    })(), 'Firebase config timed out');
    const sdk = script(sdkBase + 'app-compat.js').then(() => Promise.all([
      script(sdkBase + 'auth-compat.js'), script(sdkBase + 'firestore-compat.js'),
    ]));
    const [config] = await Promise.all([configPromise, sdk]);
    document.getElementById('setup-environment').textContent = 'STEP 1 설치 환경 확인 완료 · STEP 2 관리자 로그인 및 승인';
    firebase.initializeApp(config);
    const auth = firebase.auth();
    const db = firebase.firestore();

    login.onclick = async () => {
      login.disabled = true;
      try { await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); }
      catch { status.textContent = 'Google 로그인에 실패했습니다. 다시 시도해 주세요.'; }
      finally { login.disabled = false; }
    };
    logout.onclick = switchAccount.onclick = async () => {
      try { await auth.signOut(); }
      catch { status.textContent = '로그아웃하지 못했습니다. 다시 시도해 주세요.'; }
    };

    const authTimeout = setTimeout(() => failed('로그인 상태를 확인할 수 없습니다. 다시 시도해 주세요.'), 10000);
    auth.onAuthStateChanged(async (user) => {
      clearTimeout(authTimeout);
      const attempt = ++revision;
      workspace.hidden = true;
      screen.hidden = false;
      login.hidden = Boolean(user);
      login.disabled = false;
      logout.hidden = !user;
      switchAccount.hidden = !user;
      retry.hidden = true;
      status.textContent = user ? '관리자 권한을 확인하고 있습니다.' : '승인된 Google 계정으로 로그인하세요.';

      if (typeof window.signageManagement === 'function') {
        Promise.resolve().then(() => {
          if (attempt === revision) return window.signageManagement(null);
        }).catch(() => {});
      }
      if (!user) return;

      try {
        const entry = await deadline(db.collection('admins').doc(user.uid).get({ source: 'server' }),
          'Administrator lookup timed out');
        if (attempt !== revision) return;
        if (!entry.exists) {
          status.textContent = '승인된 관리자 계정이 아닙니다. 최초 설치 중이라면 Firebase 콘솔에서 이 계정을 승인하세요.';
          return;
        }
      } catch (error) {
        if (attempt === revision) failed(error?.code === 'permission-denied'
          ? '승인된 관리자 계정이 아닙니다. Firebase 콘솔에서 UID와 이메일을 승인하세요.'
          : '관리자 권한을 확인할 수 없습니다. 다시 시도해 주세요.');
        return;
      }

      try {
        manager ||= studio.then((loaded) => {
          if (!loaded) throw new Error('Admin studio unavailable');
          return script(assets.api).then(() => script(assets.management));
        });
        await manager;
        if (attempt !== revision) return;
        if (typeof window.signageView !== 'function' || typeof window.signageManagement !== 'function') {
          throw new Error('Admin workspace unavailable');
        }
        const profile = user.displayName || user.email || '승인 관리자';
        document.getElementById('account-profile').textContent = profile;
        document.getElementById('header-profile').textContent = profile;
        workspace.hidden = false;
        screen.hidden = true;
        await window.signageManagement(user);
      } catch {
        if (attempt !== revision) return;
        workspace.hidden = true;
        screen.hidden = false;
        failed('로그인은 완료됐지만 관리 화면을 열 수 없습니다. 다시 시도해 주세요.');
      }
    }, () => {
      clearTimeout(authTimeout);
      failed('로그인 상태를 확인할 수 없습니다. 다시 시도해 주세요.');
    });
  } catch {
    failed('로그인을 준비할 수 없습니다. 다시 시도해 주세요.');
  }
}());
