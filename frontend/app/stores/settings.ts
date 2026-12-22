import { defineStore } from 'pinia'
import type { ContactPanel, PublicSettings, SystemSettings } from '~/types/api'

const DEFAULTS: PublicSettings = {
  hospitalName: 'Shifoxona',
  logo: null,
  phone: '',
  address: '',
  currency: 'UZS',
  timezone: 'Asia/Tashkent',
  voiceAnnouncements: true,
  announcementLanguage: 'uz',
}

export const useSettingsStore = defineStore('settings', () => {
  const publicSettings = ref<PublicSettings>({ ...DEFAULTS })
  const full = ref<SystemSettings | null>(null)
  const loaded = ref(false)
  /** Contact strip for staff pages; comes with the authenticated `GET /settings`. */
  const contactPanel = ref<ContactPanel | null>(null)

  const hospitalName = computed(() => publicSettings.value.hospitalName || DEFAULTS.hospitalName)
  const currency = computed(() => publicSettings.value.currency || DEFAULTS.currency)
  const timezone = computed(() => publicSettings.value.timezone || DEFAULTS.timezone)

  async function loadPublic(force = false) {
    if (loaded.value && !force) return
    const api = useApi()
    try {
      publicSettings.value = { ...DEFAULTS, ...(await api.get<PublicSettings>('/settings/public', undefined, { public: true })) }
      loaded.value = true
    } catch {
      // backend unreachable — keep defaults, the page shows its own error state
    }
  }

  async function loadContactPanel() {
    try {
      const s = await useApi().get<SystemSettings>('/settings')
      contactPanel.value = s.contactPanel ?? null
    } catch {
      // the strip is optional — never block a page because of it
    }
  }

  function applyFull(s: SystemSettings) {
    full.value = s
    contactPanel.value = s.contactPanel ?? null
    publicSettings.value = {
      hospitalName: s.hospitalName,
      logo: s.logo,
      phone: s.phone,
      address: s.address,
      currency: s.currency,
      timezone: s.timezone,
      voiceAnnouncements: s.voiceAnnouncements,
      announcementLanguage: s.announcementLanguage,
      ...({ idleTimeoutMinutes: (s as { idleTimeoutMinutes?: number }).idleTimeoutMinutes } as object),
    }
  }

  return { publicSettings, full, loaded, hospitalName, currency, timezone, loadPublic, loadContactPanel, applyFull, contactPanel }
})
