
import { isLocaleCode } from '~/utils/locales'

/**
 * Client bootstrap:
 *  - applies the runtime-configured default locale on first visit (no cookie yet)
 *  - loads public hospital settings (name, currency, timezone)
 *  - refreshes the stored user profile (on start and window focus) so role/permission changes apply immediately;
 *    a stale stored user (e.g. the pre-migration role 'ADMIN') is replaced by /auth/me
 */
export default defineNuxtPlugin({
  name: 'app-init',
  dependsOn: ['pinia'],
  async setup(nuxtApp) {
    const config = useRuntimeConfig()
    const i18n = nuxtApp.$i18n
    const hasLocaleCookie = document.cookie.split('; ').some((c) => c.startsWith('shifoxona_locale='))
    const preferred = config.public.defaultLocale
    if (!hasLocaleCookie && isLocaleCode(preferred) && i18n.locale.value !== preferred) {
      await i18n.setLocale(preferred)
    }

    const settings = useSettingsStore()
    const auth = useAuthStore()

    nuxtApp.hook('app:mounted', () => {
      void settings.loadPublic()
      const router = useRouter()
      const toast = useToast()
      /** Refreshes the profile + permissions and leaves a page the user can no longer open. */
      const sync = async () => {
        if (!auth.accessToken) return
        // stale storage (e.g. pre-migration role 'ADMIN') parked the user on the /profile fallback
        const wasStale = !!auth.user && !['SUPER_ADMIN', 'STAFF', 'DOCTOR', 'KIOSK'].includes(auth.user.role)
        await auth.reloadMe()
        const current = router.currentRoute.value
        if (!auth.isAuthenticated || current.meta.public || current.path === auth.homePath) return
        if (wasStale && current.path === '/profile') {
          await router.push(auth.homePath)
        } else if (!canAccessMeta(auth, current.meta)) {
          toast.add({ title: nuxtApp.$i18n.t('errors.FORBIDDEN'), color: 'error', icon: 'i-lucide-circle-alert' })
          await router.push(auth.homePath)
        }
      }
      void sync()
      let last = Date.now()
      window.addEventListener('focus', () => {
        if (Date.now() - last < 5000) return
        last = Date.now()
        void sync()
      })
    })
  },
})
