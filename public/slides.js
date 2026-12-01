function startSlides(paths, interval, report) {
  var image = document.getElementById('slide');
  var index = 0;
  var displayed = 0;
  function next() {
    var candidate = new Image();
    var timeout = setTimeout(function () { finish(false); }, 8000);
    var done = false;
    function finish(ok) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      if (ok) { image.src = candidate.src; displayed += 1; }
      report(displayed, ok);
      setTimeout(next, interval);
    }
    candidate.onload = function () { finish(true); };
    candidate.onerror = function () { finish(false); };
    candidate.src = paths[index];
    index = (index + 1) % paths.length;
  }
  next();
}
