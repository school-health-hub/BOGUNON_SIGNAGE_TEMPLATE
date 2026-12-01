(function () {
  'use strict';
  var list = document.getElementById('results');
  function result(id, value) {
    var item = document.getElementById(id);
    if (!item) { item = document.createElement('li'); item.id = id; list.appendChild(item); }
    item.textContent = value;
  }
  function geometry() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    document.getElementById('geometry').textContent = '화면 ' + screen.width + '×' + screen.height +
      ' / 표시 영역 ' + w + '×' + h + ' / ' + (h >= w ? '세로' : '가로') +
      ' / DPR ' + (window.devicePixelRatio || 1) +
      ' / 확대 ' + (window.visualViewport ? window.visualViewport.scale : '수동 확인');
  }
  geometry();
  window.addEventListener('resize', geometry);
  document.getElementById('ua').textContent = navigator.userAgent;
  result('js', 'JavaScript · 실행 성공');
  document.getElementById('full').onclick = function () {
    var root = document.documentElement;
    var request = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!request) { result('fullscreen', '전체 화면 API 미지원 · 기기 메뉴 확인'); return; }
    try {
      var pending = request.call(root);
      if (pending && pending.catch) pending.catch(function () { result('fullscreen', '전체 화면 요청 실패'); });
    } catch (error) { result('fullscreen', '전체 화면 요청 실패'); }
  };
  function fullscreen() {
    result('fullscreen', document.fullscreenElement || document.webkitFullscreenElement ?
      '전체 화면 · 진입 확인' : '전체 화면 · 해제');
  }
  document.addEventListener('fullscreenchange', fullscreen);
  document.addEventListener('webkitfullscreenchange', fullscreen);
  function probe(format) {
    var image = new Image();
    var id = 'format-' + format;
    var timer = setTimeout(function () { result(id, format + ' · 응답 시간 초과'); }, 8000);
    image.onload = function () { clearTimeout(timer); result(id, format + ' · 디코딩 성공'); };
    image.onerror = function () { clearTimeout(timer); result(id, format + ' · 로드 또는 디코딩 실패'); };
    image.src = '/fixtures/card.' + format;
  }
  ['jpg', 'png', 'webp'].forEach(probe);
  try {
    var storage = window.localStorage;
    var key = 'bogunon-q-probe';
    storage.setItem(key, 'ok');
    var read = storage.getItem(key);
    storage.removeItem(key);
    result('ls', 'LocalStorage · ' + (read === 'ok' ? '쓰기/읽기 성공' : '읽기 실패'));
  } catch (error) { result('ls', 'LocalStorage · 접근 또는 쓰기 실패'); }
  if (!window.indexedDB) result('idb', 'IndexedDB · API 미지원');
  else {
    result('idb', 'IndexedDB · API 있음 / 실행 대기');
    var idbTimer = setTimeout(function () { result('idb', 'IndexedDB · 실행 시간 초과'); }, 10000);
    function idbResult(value) { clearTimeout(idbTimer); result('idb', 'IndexedDB · ' + value); }
    try {
      var open = window.indexedDB.open('bogunon-q', 1);
      open.onupgradeneeded = function () { open.result.createObjectStore('probe'); };
      open.onerror = function () { idbResult('열기 실패'); };
      open.onsuccess = function () {
        var db = open.result;
        var tx = db.transaction('probe', 'readwrite');
        var store = tx.objectStore('probe');
        store.put('ok', 'sample');
        var query = store.get('sample');
        store.delete('sample');
        tx.oncomplete = function () { db.close(); idbResult(query.result === 'ok' ? '쓰기/읽기 성공' : '값 불일치'); };
        tx.onabort = function () { db.close(); idbResult('실행 실패'); };
      };
    } catch (error) { idbResult('실행 실패'); }
  }
  if (!window.caches || !window.fetch) result('cache', 'CacheStorage 이미지 · 필요한 API 미지원');
  else {
    result('cache', 'CacheStorage · API 있음 / 이미지 실행 대기');
    var path = '/fixtures/card.png';
    var cacheTimer = setTimeout(function () { result('cache', 'CacheStorage 이미지 · 실행 시간 초과'); }, 12000);
    window.caches.open('bogunon-q-v1').then(function (cache) {
      return cache.match(path).then(function (hit) {
        if (hit) return hit.blob();
        return fetch(path).then(function (response) {
          if (!response.ok) throw new Error('image unavailable');
          return cache.put(path, response).then(function () { return cache.match(path); });
        }).then(function (stored) { return stored.blob(); });
      });
    }).then(function (blob) {
      var objectUrl = window.URL.createObjectURL(blob);
      var cached = new Image();
      cached.onload = cached.onerror = function (event) {
        clearTimeout(cacheTimer);
        window.URL.revokeObjectURL(objectUrl);
        result('cache', 'CacheStorage 이미지 · ' + (event.type === 'load' ? '저장본 디코딩 성공' : '디코딩 실패'));
      };
      cached.src = objectUrl;
    }).catch(function () { clearTimeout(cacheTimer); result('cache', 'CacheStorage 이미지 · 실행 실패'); });
  }
  var successes = 0;
  var interrupted = false;
  function poll() {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/q/ping.json?t=' + Date.now(), true);
    xhr.timeout = 4000;
    xhr.onloadend = function () {
      var ok = xhr.status === 200 && /"ok"\s*:\s*true/.test(xhr.responseText);
      if (ok) successes += 1;
      else interrupted = true;
      result('poll', (location.protocol === 'https:' ? 'HTTPS' : 'HTTP') + ' REST polling · ' +
        (ok ? '성공 ' + successes + '회' : '연결 실패 / 재시도 예정'));
      if (ok && interrupted) result('recovery', '연결 복구 · 확인');
      setTimeout(poll, 5000);
    };
    xhr.send();
  }
  result('recovery', '연결 복구 · 단절 시험 대기');
  poll();
  startSlides(['/fixtures/card.jpg', '/fixtures/card.png'], 3000, function (count, ok) {
    document.getElementById('slide-count').textContent = (ok ? '표시 ' + count + '회' : '실패 / 재시도') +
      (count >= 2 ? ' · 자동 전환 확인' : '');
  });
}());
