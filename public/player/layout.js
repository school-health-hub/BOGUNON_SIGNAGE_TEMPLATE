function signageRenderLayout(frame, header, footer, release) {
  var layout = release && release.layout;
  var framed = Boolean(layout && layout.mode === 'framed');
  frame.classList.toggle('framed', framed);
  frame.classList.toggle('rose-frame', framed && layout.rose);
  var top = [];
  var bottom = [];
  if (framed) {
    if (layout.school) top.push(layout.school);
    if (layout.showDate) {
      var date = new Date(Date.now() + 9 * 60 * 60 * 1000);
      top.push(date.getUTCFullYear() + '년 ' + (date.getUTCMonth() + 1) + '월 ' + date.getUTCDate() + '일');
    }
    if (layout.showTitle && release.title) top.push(release.title);
    if (layout.footer) bottom.push(layout.footer);
    if (layout.notice) bottom.push(layout.notice);
  }
  header.textContent = top.join('\n');
  footer.textContent = bottom.join('\n');
  header.hidden = !top.length;
  footer.hidden = !bottom.length;
}
