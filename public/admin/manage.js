'use strict';
(function () {
  const byId = (id) => document.getElementById(id);
  const list = byId('broadcast-images');
  const target = byId('broadcast-target');
  const fileInput = byId('broadcast-files');
  const send = byId('send-broadcast');
  const status = byId('management-status');
  const editor = byId('device-editor');
  let user;
  let origin;
  let images = [];
  let devices = [];
  let moving;
  let busy = false;
  let mode = 'newsletter';
  let settings;
  let setupStep;
  const settingsForm = byId('school-settings');
  let previewKey;
  let previewUrl;
  let timer;
  const modes = { newsletter: '보건소식지', external: '외부 웹페이지', promotion: '안내·홍보' };
  const stages = {
    requested: '송출 요청', received: '장치 수신', downloading: '이미지 수신 중',
    ready: '재생 준비 완료', started: '재생 시작', playing: '브라우저 재생 확인', failed: '수신 실패',
  };

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }

  async function request(path, body, binary) {
    const token = await user.getIdToken();
    return signageRequest(origin, '/admin' + path, token, body, binary);
  }

  function notify(error) { status.textContent = error.message || '요청을 완료할 수 없습니다.'; }

  const setupLabels = {
    3: ['학교 이름 및 로고 설정', '학교 이름을 입력하세요. 로고는 선택 사항입니다.', '다음'],
    4: ['전자게시판 이름 및 화면 방향 설정', '게시판 이름과 새 장치의 기본 방향을 선택하세요.', '저장하고 계속'],
    5: ['사이니지 장치 연결', '플레이어에서 표시된 6자리 코드를 이 화면에 입력하세요.', '장치 관리 열기'],
    6: ['첫 이미지 업로드 및 송출', '보건소식지 이미지를 선택해 송출하세요. 플레이어에 표시된 뒤 완료 단계로 이동합니다.', '첫 송출 상태 확인'],
    7: ['설정 완료', '첫 보건소식지가 재생됐습니다. 설정을 마치고 대시보드로 이동하세요.', '설정 완료 및 대시보드 이동'],
  };

  function firstPlayback() {
    return devices.find((device) => device.active && device.board?.baseline &&
      device.playing?.version === device.board.baseline.version);
  }

  function setup(step, view) {
    setupStep = step;
    byId('setup-wizard').hidden = !step;
    byId('setup-school-fields').hidden = step === 4;
    byId('setup-board-fields').hidden = step === 3;
    byId('save-school-settings').hidden = step === 3 || step === 4;
    if (step) {
      byId('setup-progress').textContent = 'STEP ' + step + ' / 7';
      const [title, instruction, action] = setupLabels[step];
      byId('setup-title').textContent = title;
      byId('setup-instruction').textContent = instruction;
      byId('setup-action').textContent = action;
    }
    if (view) window.signageView(view, false);
  }

  byId('setup-action').onclick = async () => {
    const action = byId('setup-action');
    action.disabled = true;
    try {
      if (setupStep === 3) {
        if (settingsForm.elements.schoolName.reportValidity()) setup(4, 'settings');
      } else if (setupStep === 4) {
        settingsForm.requestSubmit();
      } else if (setupStep === 5) {
        window.signageView('devices');
      } else if (setupStep === 6) {
        await refreshDevices();
        if (setupStep === 6) status.textContent = '아직 첫 재생이 확인되지 않았습니다. 송출 장치 화면을 확인하세요.';
      } else if (setupStep === 7) {
        const device = firstPlayback();
        if (!device) throw new Error('첫 송출 상태를 다시 확인하세요.');
        const account = user;
        await request('/finish-setup', { deviceId: device.id });
        if (user !== account) return;
        settings.setupComplete = true;
        status.textContent = '';
        setup(null, 'home');
      }
    } catch (error) { notify(error); }
    finally { action.disabled = false; }
  };

  function move(from, to) {
    if (busy || from === to || from < 0 || to < 0 || to >= images.length) return;
    images.splice(to, 0, ...images.splice(from, 1));
    renderImages();
  }

  function renderImages() {
    list.replaceChildren();
    images.forEach((image, index) => {
      const row = element('li');
      row.draggable = !busy;
      row.addEventListener('dragstart', (event) => {
        moving = index;
        event.dataTransfer.setData('text/plain', String(index));
      });
      row.addEventListener('dragend', () => { moving = undefined; });
      row.addEventListener('dragover', (event) => { if (moving !== undefined) event.preventDefault(); });
      row.addEventListener('drop', (event) => {
        event.preventDefault();
        if (moving !== undefined) move(moving, index);
        moving = undefined;
      });
      const preview = element('img');
      preview.src = image.url;
      preview.alt = '';
      preview.width = 72;
      preview.height = 72;
      preview.style.objectFit = 'contain';
      const time = element('input');
      Object.assign(time, { type: 'number', min: 2, max: 60, step: 1, value: image.seconds, required: true, disabled: busy });
      time.setAttribute('aria-label', image.file.name + ' 재생 시간');
      time.addEventListener('input', () => { image.seconds = Number(time.value); });
      const seconds = element('label', '재생 시간(초) ');
      seconds.append(time);
      row.append(preview, element('span', image.file.name), seconds);
      for (const [label, action] of [
        ['위로', () => move(index, index - 1)],
        ['아래로', () => move(index, index + 1)],
        ['제거', () => { URL.revokeObjectURL(image.url); images.splice(index, 1); renderImages(); }],
      ]) {
        const button = element('button', label);
        button.type = 'button';
        button.disabled = busy;
        button.onclick = action;
        row.append(button);
      }
      list.append(row);
    });
    fileInput.disabled = busy;
    target.disabled = busy;
    send.disabled = busy || !target.value || (mode === 'external' ? !settings?.externalUrl || !byId('exam-privacy').checked : !images.length);
  }

  function selectMode(selected) {
    if (busy) return;
    mode = selected;
    byId('mode-title').textContent = modes[mode];
    byId('external-unconfigured').hidden = Boolean(settings?.externalUrl);
    byId('image-fields').hidden = mode === 'external';
    byId('exam-fields').hidden = mode !== 'external';
    byId('schedule-fields').hidden = mode === 'newsletter';
    document.querySelectorAll('[data-mode]').forEach((button) =>
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode)));
    renderImages();
  }
  document.querySelectorAll('[data-mode]').forEach((button) => {
    button.onclick = () => selectMode(button.dataset.mode);
  });
  byId('exam-privacy').onchange = renderImages;
  selectMode(mode);

  fileInput.onchange = () => {
    const files = Array.from(fileInput.files);
    if (files.some((file) => !['image/png', 'image/jpeg'].includes(file.type)) || files.length + images.length > 20) {
      status.textContent = 'PNG 또는 JPG 이미지를 최대 20장 선택할 수 있습니다.';
    } else {
      status.textContent = '';
      for (const file of files) images.push({ file, url: URL.createObjectURL(file), seconds: 5 });
      renderImages();
    }
    fileInput.value = '';
  };
  target.onchange = renderImages;

  async function encode(image, budget) {
    const picture = new Image();
    picture.src = image.url;
    await picture.decode();
    if (image.file.size <= budget && picture.naturalWidth * picture.naturalHeight <= 6000000) {
      return dataUrl(image.file);
    }
    const canvas = element('canvas');
    const context = canvas.getContext('2d');
    for (const edge of [1920, 1440, 1080, 720, 480]) {
      const scale = Math.min(1, edge / Math.max(picture.naturalWidth, picture.naturalHeight));
      canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
      if (blob && blob.size <= budget) return dataUrl(blob);
    }
    throw new Error('이미지를 송출 용량으로 줄일 수 없습니다.');
  }

  function dataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ mimeType: file.type, data: reader.result.split(',')[1] });
      reader.onerror = () => reject(new Error('이미지를 읽을 수 없습니다.'));
      reader.readAsDataURL(file);
    });
  }

  byId('broadcast-form').onsubmit = async (event) => {
    event.preventDefault();
    const deviceId = target.value;
    const account = user;
    if (busy || !deviceId || (mode === 'external' ? !settings?.externalUrl || !byId('exam-privacy').checked : !images.length)) return;
    busy = true;
    renderImages();
    status.textContent = '이미지를 준비하고 있습니다.';
    try {
      const start = mode === 'newsletter' ? '' : byId('broadcast-start').value;
      const end = mode === 'newsletter' ? '' : byId('broadcast-end').value;
      const dates = { ...(start ? { startAt: Date.parse(start + '+09:00') } : {}),
        ...(end ? { endAt: Date.parse(end + '+09:00') } : {}) };
      if (start && !end) throw new Error('예약 송출의 종료 시간을 지정하세요.');
      const budget = Math.min(768 * 1024, Math.floor(3 * 1024 * 1024 / images.length));
      const frames = [];
      for (const image of (mode === 'external' ? [] : images)) frames.push({ ...await encode(image, budget), seconds: image.seconds });
      if (user !== account) throw new Error('로그인 세션이 변경되었습니다.');
      await request('/broadcast', { deviceId, mode, images: frames, ...dates, privacyConfirmed: byId('exam-privacy').checked });
      status.textContent = start && dates.startAt > Date.now() ? '예약 송출을 등록했습니다.' : '장치에 송출을 요청했습니다.';
      await refreshDevices();
    } catch (error) { notify(error); }
    finally { busy = false; renderImages(); }
  };

  byId('return-broadcast').onclick = async () => {
    if (!target.value || busy) return;
    try {
      await request('/broadcast', { deviceId: target.value, mode: 'return' });
      status.textContent = '보건소식지 복귀를 요청했습니다.';
      await refreshDevices();
    } catch (error) { notify(error); }
  };

  const clock = new Intl.DateTimeFormat('ko-KR', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Seoul',
  });

  async function showPreview(device) {
    const key = device?.current?.version;
    if (previewKey === key) return;
    previewKey = key;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const panel = byId('board-preview');
    panel.replaceChildren();
    if (!key) return;
    if (device.current.mode === 'external') {
      if (device.current.url) framePreview(panel, device.current.url, device.current.title || modes.external);
      return;
    }
    try {
      const image = await request('/screen?device=' + encodeURIComponent(device.id), undefined, true);
      if (previewKey !== key) return;
      previewUrl = URL.createObjectURL(image);
      const preview = element('img');
      preview.alt = '현재 송출 첫 이미지';
      preview.src = previewUrl;
      panel.append(preview);
    } catch { if (previewKey === key) previewKey = undefined; }
  }

  async function refreshDevices() {
    const current = user;
    const result = await request('/devices');
    if (user !== current) return;
    devices = result;
    if (setupStep === 5 && devices.some((device) => device.active)) setup(6, 'content');
    if (setupStep === 6 && firstPlayback()) setup(7);
    if (setupStep === 7 && !firstPlayback()) setup(6);
    const selection = target.value;
    target.replaceChildren(new Option('장치 선택', ''));
    byId('devices').replaceChildren();
    byId('broadcast-status').replaceChildren();
    byId('broadcast-schedule').replaceChildren();
    for (const device of devices) {
      if (device.active) target.add(new Option(device.name + (device.online ? ' · 온라인' : ' · 오프라인'), device.id));
      const state = [device.active ? (device.online ? '온라인' : '오프라인') : '해제됨',
        device.current ? modes[device.current.mode] : '',
        device.playing?.version === device.current?.version ? stages[device.stage] : ''].filter(Boolean).join(' · ');
      const schedule = device.board?.alternate;
      if (device.active && schedule?.endAt > Date.now()) {
        byId('broadcast-schedule').append(element('li', device.name + ' · ' + modes[schedule.mode] + ' · ' +
          clock.format(schedule.startAt) + ' ~ ' + clock.format(schedule.endAt)));
      }
      const row = element('li');
      row.append(element('strong', device.name), element('span', state));
      if (device.active) {
        const history = element('button', '송출 이력');
        history.onclick = async () => {
          try {
            const entries = await request('/history?device=' + encodeURIComponent(device.id));
            byId('dispatch-history').replaceChildren(...entries.map((entry) => element('li',
              (stages[entry.stage] || entry.stage) + ' · ' + new Date(entry.requestedAt).toLocaleString('ko-KR'))));
          } catch (error) { notify(error); }
        };
        const revoke = element('button', '등록 해제');
        revoke.onclick = async () => {
          if (!window.confirm(device.name + ' 장치 등록을 해제할까요?')) return;
          try { await request('/revoke', { deviceId: device.id }); await refreshDevices(); }
          catch (error) { notify(error); }
        };
        row.append(history, revoke);
      } else {
        const remove = element('button', '삭제');
        remove.onclick = async () => {
          if (!window.confirm(device.name + ' 장치와 송출 이력을 삭제할까요?')) return;
          try {
            await request('/delete-device', { deviceId: device.id });
            byId('dispatch-history').replaceChildren();
            await refreshDevices();
          } catch (error) { notify(error); }
        };
        row.append(remove);
      }
      byId('devices').append(row);
      if (device.active) byId('broadcast-status').append(element('li', device.name + ' · ' + state));
    }
    if (devices.some((device) => device.active && device.id === selection)) target.value = selection;
    else if (target.options.length === 2) target.selectedIndex = 1;
    if (!byId('broadcast-schedule').children.length) byId('broadcast-schedule').append(element('li', '예약 없음'));
    showPreview(devices.find((device) => device.id === target.value && device.active) || devices.find((device) => device.active));
    byId('header-device').textContent = devices.filter((device) => device.online).length + '대 온라인';
    send.disabled = busy || !target.value || (mode === 'external' ? !settings?.externalUrl || !byId('exam-privacy').checked : !images.length);
  }

  byId('refresh-devices').onclick = () => refreshDevices().catch(notify);
  editor.onsubmit = async (event) => {
    event.preventDefault();
    const data = new FormData(editor);
    const button = editor.querySelector('button');
    button.disabled = true;
    try {
      await request('/connect', { code: String(data.get('code')).trim(),
        name: data.get('deviceName'), location: data.get('location'),
        model: data.get('model'), orientation: data.get('orientation') });
      editor.elements.code.value = '';
      byId('device-code').textContent = '장치를 연결했습니다. 사이니지 화면이 자동으로 전환됩니다.';
      await refreshDevices();
    } catch (error) {
      byId('device-code').textContent = error.status === 404 ? '코드가 만료됐거나 이미 사용됐습니다. 화면에 표시된 코드를 확인하세요.'
        : error.status === 429 ? '연결 시도 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.' : error.message;
    } finally { button.disabled = false; }
  };

  function framePreview(panel, address, title) {
    const url = signageExternalPage(address);
    if (!url) {
      throw new Error('다른 사이트의 공개 HTTPS 주소를 입력하세요.');
    }
    const frame = element('iframe');
    frame.title = title;
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.referrerPolicy = 'no-referrer';
    frame.src = url.href;
    panel.replaceChildren(frame);
  }

  function applySettings(value) {
    settings = value;
    modes.external = value.externalName;
    byId('external-card-name').textContent = value.externalName;
    byId('school-label').textContent = value.schoolName || '학교 전자게시판';
    byId('board-label').textContent = value.boardName;
    byId('external-check-link').hidden = !value.externalUrl;
    if (value.externalUrl) byId('external-check-link').href = value.externalUrl;
    for (const key of ['schoolName', 'boardName', 'orientation', 'externalName', 'externalUrl']) {
      settingsForm.elements[key].value = value[key];
    }
    editor.elements.orientation.value = value.orientation;
    if (value.logo) {
      const logo = element('img');
      logo.src = value.logo;
      logo.alt = '';
      byId('school-logo').replaceChildren(logo);
    } else if (byId('school-logo').querySelector('img')) {
      byId('school-logo').textContent = 'B';
    }
    selectMode(mode);
  }

  byId('try-external').onclick = () => {
    try { framePreview(byId('external-test'), settingsForm.elements.externalUrl.value, '외부 페이지 미리보기'); }
    catch (error) { notify(error); }
  };

  settingsForm.onsubmit = async (event) => {
    event.preventDefault();
    if (setupStep === 3) { setup(4, 'settings'); return; }
    const fields = settingsForm.elements;
    try {
      const file = fields.logo.files[0];
      let logo = fields.removeLogo.checked ? '' : settings?.logo || '';
      if (file) {
        if (file.size > 95000 || !['image/png', 'image/jpeg'].includes(file.type)) {
          throw new Error('95 KB 이하 PNG 또는 JPG 로고를 선택하세요.');
        }
        const encoded = await dataUrl(file);
        logo = 'data:' + encoded.mimeType + ';base64,' + encoded.data;
      }
      const value = Object.fromEntries(['schoolName', 'boardName', 'orientation', 'externalName', 'externalUrl']
        .map((key) => [key, fields[key].value]));
      applySettings(await request('/settings', { ...value, logo }));
      fields.logo.value = '';
      fields.removeLogo.checked = false;
      status.textContent = '학교 설정을 저장했습니다.';
      if (setupStep === 4) {
        setup(5, 'devices');
        await refreshDevices();
      }
    } catch (error) { notify(error); }
  };

  window.signageManagement = async (account) => {
    user = account;
    clearInterval(timer);
    byId('management').hidden = true;
    if (!account) {
      images.forEach((image) => URL.revokeObjectURL(image.url));
      images = [];
      showPreview();
      setup(null);
      list.replaceChildren();
      status.textContent = '';
      return;
    }
    try {
      const configured = await signageApiOrigin();
      if (user !== account) return;
      if (!configured) throw new Error('운영 송출 API 연결이 필요합니다.');
      origin = configured;
      byId('management').hidden = false;
      byId('runtime-status').textContent = '운영 송출 API 연결됨';
      const school = await request('/settings');
      if (user !== account) return;
      applySettings(school);
      if (school.setupComplete) setup(null, 'home');
      else if (school.schoolName) setup(5, 'devices');
      else setup(3, 'settings');
      await refreshDevices();
      if (user === account) timer = setInterval(() => refreshDevices().catch(() => {}), 15000);
    } catch (error) { if (user === account) notify(error); }
  };
}());
