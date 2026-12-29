const PKG_ID = 'dsh-agy-brain'
const CONFIG_ID = 'agy-brain-config'
const ROUTE_BASE = '/api/agy-brain'
const TAB_ID = 'dsh-agy-brain/live'
const TAB_KIND = 'dsh-agy-brain/live'
const TAB_RETRY_MS = 300
const TAB_MAX_RETRIES = 100
const EFFORT_OPTIONS = [
  { value: '', label: '跟随模型默认' },
  { value: 'low', label: '轻快（Low）' },
  { value: 'medium', label: '均衡（Medium）' },
  { value: 'high', label: '深度（High）' },
  { value: 'xhigh', label: '超深（XHigh）' },
  { value: 'max', label: '极致（Max）' },
]
