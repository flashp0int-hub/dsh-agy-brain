async function brainRequest(path, options = {}) {
  const init = {
    method: options.method || 'GET',
    credentials: 'same-origin',
    headers: {
      accept: 'application/json',
      ...(options.body ? { 'content-type': 'application/json' } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  }
  const res = await fetch(`${ROUTE_BASE}${path}`, init)
  let json = null
  try { json = await res.json() } catch {}
  if (!res.ok) {
    throw new Error(json?.message || json?.error || `请求失败（HTTP ${res.status}）`)
  }
  return json
}

function fetchStatus(sessionId) {
  const qs = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : ''
  return brainRequest(`/status${qs}`)
}

function postConfig(payload) {
  return brainRequest('/config', { method: 'POST', body: payload })
}

function postProbe(sessionId) {
  return brainRequest('/probe', { method: 'POST', body: { sessionId: sessionId || '' } })
}

function postAction(action, sessionId) {
  return brainRequest('/action', { method: 'POST', body: { action, sessionId: sessionId || '' } })
}

function postUpdateCheck() {
  return brainRequest('/update-check', { method: 'POST', body: {} })
}

function postUpdateApply() {
  return brainRequest('/update-apply', { method: 'POST', body: {} })
}
