export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuthStore()
  const isPublic = to.meta.public === true

  // The access token is kept in memory only: after a reload, get a new one from the refresh cookie first.
  if (!auth.accessToken && auth.hasSession) await auth.ensureSession()

  if (!auth.isAuthenticated) {
    if (isPublic) return
    return navigateTo({ path: '/login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : undefined })
  }

  if (to.path === '/login' || to.path === '/') return navigateTo(auth.homePath)

  if (auth.mustChangePassword && to.path !== '/change-password' && !isPublic) {
    return navigateTo('/change-password')
  }

  const setsUpTwoFactor = to.path === '/two-factor'
  if (auth.mustSetupTwoFactor && !auth.mustChangePassword && !setsUpTwoFactor && !isPublic) return navigateTo('/two-factor')
  // Not mandatory: the app is connected in the profile
  if (setsUpTwoFactor && !auth.mustSetupTwoFactor) return navigateTo(auth.homePath)
  // The branch decides what every page loads, so it is known before the first one opens
  if (!isPublic && !auth.mustChangePassword) await useBranchStore().ensure()

  if (!canAccessMeta(auth, to.meta) && to.path !== auth.homePath) return navigateTo(auth.homePath)
})
