const stages = ['requested', 'received', 'downloading', 'ready', 'started', 'playing'];

// Call inside a transaction after authenticating the device. Server supplies now.
export function acknowledge(dispatch, deviceId, version, stage, now) {
  if (dispatch.deviceId !== deviceId || dispatch.version !== version ||
      dispatch.stage === 'failed' || dispatch.stage === 'playing') return dispatch;
  const current = stages.indexOf(dispatch.stage);
  if (current < 0) return dispatch;
  if (stage === 'failed') return { ...dispatch, stage, failedAt: now };
  if (stages.indexOf(stage) !== current + 1) return dispatch;
  return {
    ...dispatch,
    stage,
    ...(stage === 'received' ? { receivedAt: now } : {}),
    ...(stage === 'playing' ? { firstFrameAt: now } : {}),
  };
}
