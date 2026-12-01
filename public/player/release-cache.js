/* Prepare all images before replacing the visible playlist. */
function signageStorage(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch (error) { return null; }
}

function signageCacheName(device, version) {
  return 'bogunon-player-v2-' + device + '-' + version;
}

function pruneSignageCache(device, keep) {
  if (!window.caches) return Promise.resolve();
  var prefix = signageCacheName(device, '');
  return window.caches.keys().then(function (names) {
    return Promise.all(names.filter(function (name) {
      return name.indexOf(prefix) === 0 && name !== keep;
    }).map(function (name) { return window.caches.delete(name); }));
  }).catch(function () {});
}

function prepareSignageRelease(release, device, download, persist) {
  var idPattern = /^[a-f0-9-]{36}$/;
  if (!release || !idPattern.test(release.version) || !Array.isArray(release.mediaIds) ||
      !release.mediaIds.length || release.mediaIds.length > 20 ||
      !release.mediaIds.every(function (id) { return idPattern.test(id); }) ||
      !(release.intervalSeconds >= 2 && release.intervalSeconds <= 60) ||
      (release.durations && (!Array.isArray(release.durations) || release.durations.length !== release.mediaIds.length ||
        !release.durations.every(function (seconds) { return seconds >= 2 && seconds <= 60 && seconds % 1 === 0; })))) {
    return Promise.reject(new Error('Invalid release'));
  }
  var cacheName = signageCacheName(device, release.version);
  var urls = [];
  var total = 0;
  var storable = persist !== false && Boolean(window.caches);
  var cache = storable ? window.caches.open(cacheName).catch(function () { return null; }) : Promise.resolve(null);
  var last;
  try { last = JSON.parse(signageStorage('bogunon-release-v2')); } catch (error) {}
  var previous = storable && last && last.version !== release.version ?
    window.caches.open(signageCacheName(device, last.version)).catch(function () { return null; }) :
    Promise.resolve(null);

  function invalidImage(message) {
    var error = new Error(message);
    error.invalidImage = true;
    return error;
  }

  function decode(blob) {
    return new Promise(function (resolve, reject) {
      if (!blob.size || blob.size > 3 * 1024 * 1024 || total + blob.size > 32 * 1024 * 1024) {
        reject(invalidImage('Image exceeds cache budget'));
        return;
      }
      var src = URL.createObjectURL(blob);
      var image = new Image();
      var timeout = setTimeout(function () { finish(false); }, 8000);
      var done = false;
      function finish(ok) {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        if (ok) {
          urls.push(src);
          total += blob.size;
          resolve();
        } else {
          URL.revokeObjectURL(src);
          reject(invalidImage('Image could not be decoded'));
        }
      }
      image.onload = function () { finish(true); };
      image.onerror = function () { finish(false); };
      image.src = src;
    });
  }
  return cache.then(function (store) {
    storable = Boolean(store);
    return release.mediaIds.reduce(function (pending, id) {
      return pending.then(function () {
        var key = '/player/cache/' + id;
        function decodeAndSave(blob) {
          return decode(blob).then(function () {
            if (!store) return;
            return store.put(key, new Response(blob)).catch(function () { storable = false; });
          });
        }
        function network() {
          if (!download) throw new Error('Cached image unavailable');
          return download(id).then(decodeAndSave);
        }
        function reuse() {
          return previous.then(function (older) {
            if (!older) throw new Error('Cache miss');
            return older.match(key);
          }).then(function (response) {
            if (!response) throw new Error('Cache miss');
            return response.blob().then(decodeAndSave);
          }).catch(network);
        }
        if (!store) return network();
        return store.match(key).then(function (response) {
          if (!response) throw new Error('Cache miss');
          return response.blob().then(decode);
        }).catch(reuse);
      });
    }, Promise.resolve());
  }).then(function () {
    return { urls: urls, cacheName: storable ? cacheName : null };
  }).catch(function (error) {
    urls.forEach(function (url) { URL.revokeObjectURL(url); });
    throw error;
  });
}
