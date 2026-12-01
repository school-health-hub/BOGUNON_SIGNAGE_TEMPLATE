function signageExternalPage(address) {
  var url;
  try { url = new URL(address); } catch (error) { return null; }
  var host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' || url.origin === location.origin || url.username || url.password ||
      url.port || host.indexOf('.') < 0 || host.charAt(0) === '[' || /^[\d.]+$/.test(host) ||
      /\.(localhost|local|internal|lan|test|invalid)$/.test(host)) return null;
  return url;
}

function signageApiOrigin() {
  return Promise.resolve(location.origin);
}

function signageRequest(origin, path, token, data, binary) {
  var options = { headers: {}, credentials: 'omit', cache: 'no-store' };
  if (token) options.headers.Authorization = 'Bearer ' + token;
  if (data !== undefined) {
    options.method = 'POST';
    if (typeof FormData !== 'undefined' && data instanceof FormData) {
      options.body = data;
    } else {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(data);
    }
  }
  var controller = typeof AbortController === 'function' ? new AbortController() : null;
  if (controller) options.signal = controller.signal;
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () {
      if (controller) controller.abort();
      reject(new Error('서버 응답 시간이 초과되었습니다.'));
    }, 20000);
    fetch(origin + '/api' + path, options).then(function (response) {
      if (!response.ok) {
        var error = new Error('요청에 실패했습니다. (' + response.status + ')');
        error.status = response.status;
        throw error;
      }
      if (!binary) return response.json();
      if (!/^image\/(jpeg|png|webp)$/i.test(response.headers.get('Content-Type') || '')) {
        var invalid = new Error('지원하지 않는 이미지입니다.');
        invalid.invalidImage = true;
        throw invalid;
      }
      return response.blob();
    }).then(function (value) {
      clearTimeout(timer);
      resolve(value);
    }, function (error) {
      clearTimeout(timer);
      reject(error);
    });
  });
}
