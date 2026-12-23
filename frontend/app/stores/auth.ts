import { defineStore } from 'pinia'
import type { ApiSuccess, AuthResponse, PermissionCode, Role, User } from '~/types/api'
import { homePathFor, STORAGE_KEYS } from '~/utils/constants'

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // storage unavailable (private mode) — session stays in memory only
  }
}

function readUser(): User | null {
  const raw = readStorage(STORAGE_KEYS.user)
  if (!raw) return null
  try {
    return JSON.parse(raw) as User
  } catch {
    return null
  }
}

export const useAuthStore = defineStore('auth', () => {
  const config = useRuntimeConfig()
  // The access token lives in memory only (never in localStorage, where any injected script could read it).
  // After a reload the page gets a new one from the httpOnly refresh cookie (see ensureSession).
  const accessToken = ref<string | null>(null)
  writeStorage(STORAGE_KEYS.accessToken, null) // drop a token an older version stored
  // The refresh token is an httpOnly cookie the page cannot read. A token an older version kept in localStorage is
  // sent once (the backend then moves it into the cookie) and removed.
  let legacyRefreshToken = readStorage(STORAGE_KEYS.refreshToken)
  const user = ref<User | null>(readUser())
  let refreshPromise: Promise<boolean> | null = null

  /** A session may exist: a refresh is worth trying (the cookie itself is invisible to scripts). */
  const hasSession = computed(() => !!user.value)

  const isAuthenticated = computed(() => !!accessToken.value && !!user.value)
  const role = computed<Role | null>(() => user.value?.role ?? null)
  const homePath = computed(() => homePathFor(user.value))
  const isSuperAdmin = computed(() => role.value === 'SUPER_ADMIN')
  /** Head office accounts belong to no branch: they choose one and manage what all branches share. */
  const isHeadOffice = computed(() => !!user.value && !user.value.branchId)
  const permissions = computed<PermissionCode[]>(() => user.value?.permissions ?? [])
  const grantable = computed<PermissionCode[]>(() => user.value?.grantable ?? [])
  const fullName = computed(() => (user.value ? `${user.value.lastName} ${user.value.firstName}`.trim() : ''))
  const mustChangePassword = computed(() => user.value?.mustChangePassword === true)
  const mustSetupTwoFactor = computed(() => user.value?.mustSetupTwoFactor === true)

  function hasRole(...roles: Role[]) {
    return !!role.value && roles.includes(role.value)
  }

  /** Any-of check; super admin passes everything. */
  function can(...codes: PermissionCode[]) {
    if (isSuperAdmin.value) return true
    return codes.some((c) => permissions.value.includes(c))
  }

  /** `can` for catalogs and settings shared by all branches: only the head office changes those. */
  function canShared(...codes: PermissionCode[]) {
    return isHeadOffice.value && can(...codes)
  }

  function canGrant(code: PermissionCode) {
    return isSuperAdmin.value || grantable.value.includes(code)
  }

  function setUser(u: User | null) {
    user.value = u
    writeStorage(STORAGE_KEYS.user, u ? JSON.stringify(u) : null)
  }

  function dropLegacyRefreshToken() {
    legacyRefreshToken = null
    writeStorage(STORAGE_KEYS.refreshToken, null)
  }

  /** The legacy localStorage token, for the one request that moves it into the cookie (undefined when there is none). */
  function legacyBody(): { refreshToken: string } | undefined {
    return legacyRefreshToken ? { refreshToken: legacyRefreshToken } : undefined
  }

  function setSession(res: AuthResponse) {
    accessToken.value = res.accessToken
    dropLegacyRefreshToken()
    setUser(res.user)
  }

  function clearSession() {
    accessToken.value = null
    dropLegacyRefreshToken()
    setUser(null)
  }

  /**
   * Rotates the refresh cookie. Single-flight within the tab, and serialized across tabs (Web Locks): all tabs share
   * one cookie, and two tabs sending the same token at once would look like token theft and end every session.
   * A tab that waited sends the cookie the previous tab just rotated, so each tab gets its own access token.
   */
  function refresh(): Promise<boolean> {
    if (!hasSession.value) return Promise.resolve(false)
    if (refreshPromise) return refreshPromise
    const run = async (): Promise<boolean> => {
      try {
        const res = await $fetch<{ success: true; data: AuthResponse }>('/auth/refresh', {
          baseURL: config.public.apiBase,
          method: 'POST',
          credentials: 'include',
          body: legacyBody() ?? {},
        })
        setSession(res.data)
        return true
      } catch {
        clearSession()
        return false
      }
    }
    const locks = import.meta.client ? navigator.locks : undefined
    const pending: Promise<boolean> = (locks ? locks.request('shifoxona.auth.refresh', run).then((ok) => ok) : run()).finally(() => {
      refreshPromise = null
    })
    refreshPromise = pending
    return pending
  }

  /** On page load: a stored user but no token in memory yet means "refresh from the cookie" before routing. */
  async function ensureSession(): Promise<boolean> {
    if (accessToken.value) return true
    if (!hasSession.value) return false
    return refresh()
  }

  let reloadPromise: Promise<void> | null = null
  /** Re-reads /auth/me so permission changes apply without re-login. Single-flight, errors ignored. */
  function reloadMe(): Promise<void> {
    if (!accessToken.value) return Promise.resolve()
    if (reloadPromise) return reloadPromise
    reloadPromise = $fetch<ApiSuccess<User>>('/auth/me', {
      baseURL: config.public.apiBase,
      headers: { Authorization: `Bearer ${accessToken.value}` },
    })
      .then((res) => setUser(res.data))
      .catch(() => {
        // 401 is handled by the next regular request (refresh / redirect)
      })
      .finally(() => {
        reloadPromise = null
      })
    return reloadPromise
  }

  // Keep tabs in sync (logout / token rotation in another tab)
  if (import.meta.client) {
    window.addEventListener('storage', (e) => {
      if (e.key !== STORAGE_KEYS.user) return
      user.value = readUser()
      // Logged out in another tab: drop this tab's in-memory token too.
      if (!user.value) accessToken.value = null
    })
  }

  return {
    accessToken,
    hasSession,
    legacyBody,
    user,
    isAuthenticated,
    role,
    homePath,
    fullName,
    mustChangePassword,
    mustSetupTwoFactor,
    isSuperAdmin,
    isHeadOffice,
    permissions,
    grantable,
    hasRole,
    can,
    canShared,
    canGrant,
    reloadMe,
    setUser,
    setSession,
    clearSession,
    refresh,
    ensureSession,
  }
})
