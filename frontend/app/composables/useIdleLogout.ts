/**
 * Signs staff out after the configured minutes without user activity (Settings, `idleTimeoutMinutes`; 0 = off).
 * Activity = the person's own input (mouse, keyboard, wheel, touch, page change) in any tab of this browser;
 * automatic list refreshes do not count. Two minutes before the end a warning is shown. While the person is active a
 * heartbeat (at most once a minute) moves the session's server-side activity forward; the server refuses to refresh an
 * idle session, so a sleeping laptop or a closed tab is signed out too.
 */
const ACTIVITY_KEY = 'shifoxona.lastActivity'
const WARN_MS = 2 * 60_000
const CHECK_MS = 1000
const HEARTBEAT_MS = 60_000
const WRITE_MS = 1000
const EVENTS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart'] as const

export function useIdleLogout() {
  const auth = useAuthStore()
  const settings = useSettingsStore()
  const config = useRuntimeConfig()
  const router = useRouter()
  const toast = useToast()
  const { t } = useI18n()
  const logout = useLogout()

  const warning = ref(false)
  const secondsLeft = ref(0)
  let lastLocal = Date.now()
  let lastWrite = 0
  let lastBeat = Date.now()
  let timer: ReturnType<typeof setInterval> | null = null
  let removeRouteHook: (() => void) | null = null
  let loggingOut = false

  const timeoutMs = (): number => {
    const raw = (settings.publicSettings as { idleTimeoutMinutes?: number }).idleTimeoutMinutes
    const minutes = raw === undefined ? 30 : Number(raw)
    return minutes > 0 ? minutes * 60_000 : 0
  }
  const readShared = (): number => {
    try {
      return Number(localStorage.getItem(ACTIVITY_KEY)) || 0
    } catch {
      return 0
    }
  }
  const lastActivity = (): number => Math.max(lastLocal, readShared())

  function mark() {
    const now = Date.now()
    lastLocal = now
    if (now - lastWrite >= WRITE_MS) {
      lastWrite = now
      try {
        localStorage.setItem(ACTIVITY_KEY, String(now))
      } catch {
        // storage unavailable: this tab still tracks its own activity
      }
    }
    if (warning.value) warning.value = false
  }

  async function heartbeat() {
    if (!auth.hasSession) return
    lastBeat = Date.now()
    try {
      await $fetch('/auth/activity', {
        baseURL: config.public.apiBase,
        method: 'POST',
        credentials: 'include',
        body: auth.legacyBody() ?? {},
      })
    } catch {
      // an ended session is handled by the next regular request (refresh fails -> login page)
    }
  }

  async function expire() {
    if (loggingOut) return
    loggingOut = true
    warning.value = false
    try {
      await logout()
      toast.add({ title: t('idle.loggedOut'), color: 'warning', icon: 'i-lucide-lock', duration: 15_000 })
    } finally {
      loggingOut = false
    }
  }

  function check() {
    const limit = timeoutMs()
    if (!limit || !auth.isAuthenticated) {
      warning.value = false
      return
    }
    const last = lastActivity()
    const idle = Date.now() - last
    if (idle >= limit) {
      void expire()
      return
    }
    if (idle >= limit - WARN_MS) {
      warning.value = true
      secondsLeft.value = Math.max(0, Math.ceil((limit - idle) / 1000))
    } else if (warning.value) {
      warning.value = false
    }
    if (last > lastBeat && Date.now() - lastBeat >= HEARTBEAT_MS) void heartbeat()
  }

  function onVisible() {
    if (document.visibilityState === 'visible') check()
  }

  onMounted(() => {
    const prev = readShared()
    const limit = timeoutMs()
    // Back after a long break (e.g. the next morning): the old session ends instead of silently continuing
    if (prev && limit && settings.loaded && Date.now() - prev >= limit) void expire()
    else mark()
    for (const e of EVENTS) window.addEventListener(e, mark, { passive: true, capture: true })
    document.addEventListener('visibilitychange', onVisible)
    removeRouteHook = router.afterEach(() => mark())
    timer = setInterval(check, CHECK_MS)
  })

  onBeforeUnmount(() => {
    for (const e of EVENTS) window.removeEventListener(e, mark, { capture: true })
    document.removeEventListener('visibilitychange', onVisible)
    removeRouteHook?.()
    if (timer) clearInterval(timer)
  })

  function stay() {
    mark()
    void heartbeat()
  }

  return { warning, secondsLeft, stay, logoutNow: expire }
}
