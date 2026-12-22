export function useLogout() {
  const api = useApi()
  const auth = useAuthStore()
  const realtime = useRealtimeStore()
  const router = useRouter()

  return async function logout() {
    try {
      // The backend reads the refresh cookie and clears it
      await api.post('/auth/logout', auth.legacyBody() ?? {}, { toastError: false })
    } catch {
      // token may already be expired — local session is cleared regardless
    }
    auth.clearSession()
    realtime.disconnect()
    await router.push('/login')
  }
}
