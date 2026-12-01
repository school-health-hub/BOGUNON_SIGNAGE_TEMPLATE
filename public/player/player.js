(function () {
  var label = document.getElementById('slide-count');
  var slide = document.getElementById('slide');
  var exam = document.getElementById('exam-display');
  var layout = document.getElementById('display-layout');
  var header = document.getElementById('display-header');
  var footer = document.getElementById('display-footer');
  var pairing = document.getElementById('device-registration');
  var connectionCode = document.getElementById('connection-code');
  var pairingStatus = document.getElementById('pairing-status');
  var pairingTimer;
  var codeTimer;
  var pairKey = 'bogunon-pairing-v1';
  var tokenKey = 'bogunon-device-v2';
  var originKey = 'bogunon-api-origin-v2';
  var releaseKey = 'bogunon-release-v2';
  var token = signageStorage(tokenKey);
  var origin;
  var active;
  var timer;
  var delay = 15000;
  var pendingStage;
  var frame = window.requestAnimationFrame || function (callback) { setTimeout(callback, 100); };

  function display(release, prepared) {
    var previous = active;
    clearTimeout(timer);
    exam.hidden = true;
    exam.removeAttribute('src');
    layout.hidden = false;
    active = { version: release.version, urls: prepared.urls };
    var index = 0;
    function rotate() {
      signageRenderLayout(layout, header, footer, release);
      slide.src = prepared.urls[index];
      var seconds = release.durations ? release.durations[index] : release.intervalSeconds;
      index = (index + 1) % prepared.urls.length;
      timer = setTimeout(rotate, seconds * 1000);
    }
    rotate();
    label.textContent = '';
    if (previous) previous.urls.forEach(function (url) { URL.revokeObjectURL(url); });
    if (prepared.cacheName) {
      signageStorage(releaseKey, JSON.stringify(release));
      pruneSignageCache(token.split('.')[0], prepared.cacheName);
    }
  }

  function request(path, data, binary) {
    return signageRequest(origin, '/player' + path, token, data, binary);
  }

  function ack(version, stage) { return request('/ack', { version: version, stage: stage }); }
  var order = ['requested', 'received', 'downloading', 'ready', 'started', 'playing'];

  function advance(release, stage) {
    if (order.indexOf(release.stage) >= order.indexOf(stage)) return Promise.resolve();
    return ack(release.version, stage).then(function (response) {
      if (response.stage !== stage) throw new Error('Unexpected acknowledgment state');
      release.stage = stage;
    });
  }

  function firstFrame() {
    return new Promise(function (resolve) { frame.call(window, function () { frame.call(window, resolve); }); });
  }

  function showExam(release) {
    return advance(release, 'received').then(function () {
      return advance(release, 'downloading');
    }).then(function () {
      return new Promise(function (resolve, reject) {
        var timeout = setTimeout(function () {
          exam.onload = null;
          exam.removeAttribute('src');
          reject(new Error('Exam display did not load'));
        }, 12000);
        exam.onload = function () {
          clearTimeout(timeout);
          exam.onload = null;
          resolve();
        };
        var url = signageExternalPage(release.url);
        if (!url) {
          clearTimeout(timeout);
          exam.onload = null;
          reject(new Error('Unsupported web page URL'));
          return;
        }
        exam.src = url.href;
      });
    }).then(function () {
      return advance(release, 'ready');
    }).then(function () {
      clearTimeout(timer);
      if (active) active.urls.forEach(function (url) { URL.revokeObjectURL(url); });
      active = { version: release.version, urls: [], exam: true };
      layout.hidden = true;
      exam.hidden = false;
      pendingStage = release;
      return firstFrame().then(confirmActive);
    });
  }

  function install(release) {
    if (release.mode === 'external') return showExam(release);
    if (release.stage === 'failed') {
      if (!active) label.textContent = '송출에 실패했습니다. 관리자에게 다시 송출을 요청하세요.';
      return Promise.resolve();
    }
    return advance(release, 'received').then(function () {
      return advance(release, 'downloading');
    }).then(function () {
      return prepareSignageRelease(release, token.split('.')[0], function (id) {
        return request('/media/' + id + '?v=' + encodeURIComponent(release.version), undefined, true);
      }, !release.mode).catch(function (error) {
        if (!active) label.textContent = '이미지를 준비할 수 없습니다.';
        if (error.invalidImage || error.status === 400) {
          return ack(release.version, 'failed').then(function () { throw error; });
        }
        throw error;
      });
    }).then(function (prepared) {
      return advance(release, 'ready').catch(function (error) {
        prepared.urls.forEach(function (url) { URL.revokeObjectURL(url); });
        throw error;
      }).then(function () {
        pendingStage = release;
        display(release, prepared);
      });
    }).then(firstFrame).then(confirmActive);
  }

  function confirmActive() {
    if (!pendingStage) return Promise.resolve();
    var release = pendingStage;
    return advance(release, 'started').then(function () {
      return advance(release, 'playing');
    }).then(function () { pendingStage = null; });
  }

  function reset() {
    pruneSignageCache(token.split('.')[0], null);
    clearTimeout(timer);
    if (active) active.urls.forEach(function (url) { URL.revokeObjectURL(url); });
    slide.removeAttribute('src');
    exam.hidden = true;
    exam.removeAttribute('src');
    layout.hidden = false;
    signageRenderLayout(layout, header, footer, null);
    document.body.classList.remove('landscape');
    active = null;
    pendingStage = null;
    token = null;
    signageStorage(tokenKey, null);
    signageStorage(releaseKey, null);
    label.textContent = '';
    startPairing();
  }

  function poll() {
    var version = active && !pendingStage ? active.version : '';
    request('/release?version=' + encodeURIComponent(version || '')).then(function (result) {
      document.body.classList.toggle('landscape', result.orientation === 'landscape');
      if (active && result.version === active.version) {
        if (pendingStage && result.release) {
          pendingStage.stage = result.release.stage;
          return firstFrame().then(confirmActive);
        }
        return;
      }
      if (result.release) {
        result.release.orientation = result.orientation;
        return install(result.release);
      }
      if (!result.version && active && active.exam) {
        active = null;
        exam.hidden = true;
        exam.removeAttribute('src');
        layout.hidden = false;
        slide.removeAttribute('src');
      }
      if (!active) label.textContent = '등록 완료. 관리자 송출을 기다리고 있습니다.';
    }).then(function () {
      delay = 15000;
    }).catch(function (error) {
      if (error.status === 401) { reset(); return; }
      if (!active && !label.textContent) label.textContent = '연결을 복구하는 중입니다.';
      delay = Math.min(delay * 2, 60000);
    }).then(function () { if (token) setTimeout(poll, delay); });
  }

  function diagnostic() {
    var match = /[?&]seconds=(\d+)(?:&|$)/.exec(location.search);
    var seconds = match ? Math.max(2, Math.min(60, Number(match[1]))) : 5;
    startSlides(['/fixtures/card.jpg', '/fixtures/card.png'], seconds * 1000, function (count, ok) {
      label.textContent = count || ok ? '' : '시험 이미지를 불러올 수 없습니다. 다시 시도합니다.';
    });
  }

  function createPairKey() {
    var saved = signageStorage(pairKey);
    if (/^[A-Za-z0-9_-]{43}$/.test(saved || '')) return saved;
    var bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    var value = '';
    for (var i = 0; i < bytes.length; i++) value += String.fromCharCode(bytes[i]);
    var key = btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    signageStorage(pairKey, key);
    return key;
  }

  function startPairing() {
    pairing.hidden = false;
    label.textContent = '';
    var key;
    try { key = createPairKey(); }
    catch (error) {
      pairingStatus.textContent = '이 브라우저에서 보안 연결 코드를 만들 수 없습니다.';
      return;
    }
    clearTimeout(pairingTimer);
    function check() {
      var wait = 6000;
      request('/pair', { key: key }).then(function (result) {
        clearTimeout(codeTimer);
        if (result.token) {
          token = result.token;
          signageStorage(tokenKey, token);
          signageStorage(pairKey, null);
          pairing.hidden = true;
          connectionCode.textContent = '';
          poll();
          return;
        }
        connectionCode.textContent = result.code;
        pairingStatus.textContent = '보건실 관리자 화면에 이 코드를 입력하세요.';
        codeTimer = setTimeout(function () {
          connectionCode.textContent = '';
          pairingStatus.textContent = '새 연결 코드를 준비하고 있습니다.';
        }, result.expiresInMs);
        wait = Math.min(wait, result.expiresInMs + 100);
      }).catch(function (error) {
        wait = error.status === 429 ? 15000 : 8000;
        pairingStatus.textContent = '연결 상태를 다시 확인하고 있습니다.';
      }).then(function () { if (!token) pairingTimer = setTimeout(check, wait); });
    }
    check();
  }

  if (/[?&]demo=1(?:&|$)/.test(location.search) || typeof fetch !== 'function') {
    diagnostic();
    return;
  }
  signageApiOrigin().catch(function () {
    var previous = signageStorage(originKey);
    return token && /^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/i.test(previous) ? previous : null;
  }).then(function (configured) {
    if (!configured) { diagnostic(); return; }
    origin = configured;
    var previousOrigin = signageStorage(originKey);
    signageStorage(originKey, origin);
    if (token && previousOrigin && previousOrigin !== origin) { reset(); return; }
    if (!token) { startPairing(); return; }
    label.textContent = '장치 연결을 확인하고 있습니다.';
    var saved;
    try { saved = JSON.parse(signageStorage(releaseKey)); } catch (error) {}
    if (!saved) { poll(); return; }
    prepareSignageRelease(saved, token.split('.')[0]).then(function (prepared) {
      // Retry acknowledgments after a reload if the server has not recorded them.
      document.body.classList.toggle('landscape', saved.orientation === 'landscape');
      pendingStage = saved;
      display(saved, prepared);
    }).catch(function () {}).then(poll);
  }).catch(function () { if (token) label.textContent = '서비스 설정을 읽을 수 없습니다.'; else diagnostic(); });
}());
