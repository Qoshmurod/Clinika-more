<script setup lang="ts">
import type { WebsiteSettings } from '~/types/api'

/** Sozlamalar → Veb-sayt and Veb-sayt → Sozlamalar: website on/off, its address and the connection status. */
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const config = useRuntimeConfig()
const { formatDateTime } = useDate()

const loading = ref(true)
const saving = ref(false)
const form = reactive<WebsiteSettings>({ enabled: true, siteUrl: '', siteName: '', telegram: '', instagram: '', facebook: '', lastRequestAt: null })
const saved = ref('')
const payload = () => ({
  enabled: form.enabled,
  siteUrl: form.siteUrl.trim(),
  siteName: form.siteName.trim(),
  telegram: form.telegram.trim(),
  instagram: form.instagram.trim(),
  facebook: form.facebook.trim(),
})
const key = () => JSON.stringify(payload())
const dirty = computed(() => !loading.value && key() !== saved.value)
const urlError = computed(() => (form.siteUrl.trim() && !/^https?:\/\/\S+$/i.test(form.siteUrl.trim()) ? t('websiteSettings.urlRule') : undefined))

async function load() {
  loading.value = true
  try {
    Object.assign(form, await api.get<WebsiteSettings>('/website-admin/settings'))
    saved.value = key()
  } finally {
    loading.value = false
  }
}
onMounted(load)

async function save() {
  if (urlError.value) return
  saving.value = true
  try {
    Object.assign(form, await api.put<WebsiteSettings>('/website-admin/settings', payload()))
    saved.value = key()
    toast.add({ title: t('websiteSettings.saved'), color: 'success', icon: 'i-lucide-check' })
  } finally {
    saving.value = false
  }
}

/** The address the website uses to read news: this app's API, as seen from outside. */
const apiAddress = computed(() => {
  const base = String(config.public.apiBase ?? '')
  if (/^https?:\/\//.test(base)) return base.replace(/\/+$/, '')
  return import.meta.client ? `${window.location.origin}${base.startsWith('/') ? '' : '/'}${base}`.replace(/\/+$/, '') : base
})
const status = computed(() => {
  if (!form.enabled) return { color: 'neutral' as const, icon: 'i-lucide-power-off', text: t('websiteSettings.statusOff') }
  if (!form.lastRequestAt) return { color: 'warning' as const, icon: 'i-lucide-unplug', text: t('websiteSettings.statusWaiting') }
  return { color: 'success' as const, icon: 'i-lucide-plug-zap', text: t('websiteSettings.statusOk', { time: formatDateTime(form.lastRequestAt) }) }
})
async function copyApi() {
  try {
    await navigator.clipboard.writeText(apiAddress.value)
    toast.add({ title: t('websiteSettings.copied'), color: 'success', icon: 'i-lucide-check' })
  } catch {
    toast.add({ title: apiAddress.value, color: 'neutral', icon: 'i-lucide-link' })
  }
}
</script>

<template>
  <PageSection :title="t('websiteSettings.title')" :description="t('websiteSettings.subtitle')" icon="i-lucide-globe">
    <USkeleton v-if="loading" class="h-48 w-full rounded-lg" />
    <div v-else class="space-y-5">
      <div class="grid gap-6 md:grid-cols-2">
        <div class="space-y-4">
          <USwitch v-model="form.enabled" :label="t('websiteSettings.enabled')" :description="t('websiteSettings.enabledHint')" />
          <UFormField :label="t('websiteSettings.siteUrl')" :hint="t('websiteSettings.siteUrlHint')" :error="urlError">
            <UInput v-model="form.siteUrl" type="url" placeholder="https://klinika.uz" icon="i-lucide-link" :maxlength="200" class="w-full" />
          </UFormField>
          <UFormField label="Sayt nomi" hint="Bo'sh qolsa klinika nomi ishlatiladi">
            <UInput v-model="form.siteName" placeholder="Klinika nomi" icon="i-lucide-type" :maxlength="120" class="w-full" />
          </UFormField>
          <UFormField label="Sayt Telegram" hint="@foydalanuvchi yoki t.me havolasi">
            <UInput v-model="form.telegram" placeholder="@klinika" icon="i-lucide-send" :maxlength="200" class="w-full" />
          </UFormField>
          <UFormField label="Sayt Instagram" hint="@foydalanuvchi yoki instagram.com havolasi">
            <UInput v-model="form.instagram" placeholder="@klinika" icon="i-lucide-instagram" :maxlength="200" class="w-full" />
          </UFormField>
          <UFormField label="Sayt Facebook" hint="Sahifa nomi yoki facebook.com havolasi">
            <UInput v-model="form.facebook" placeholder="klinika" icon="i-lucide-facebook" :maxlength="200" class="w-full" />
          </UFormField>
          <div class="flex flex-wrap gap-2">
            <UButton type="button" :loading="saving" :disabled="!dirty || !!urlError" icon="i-lucide-save" :label="t('common.save')" @click="save" />
            <UButton
              v-if="saved && form.siteUrl.trim() && !urlError"
              :href="form.siteUrl.trim()"
              target="_blank"
              rel="noopener"
              color="neutral"
              variant="outline"
              icon="i-lucide-external-link"
              :label="t('websiteSettings.openSite')"
            />
          </div>
        </div>
        <div class="space-y-4">
          <UAlert :color="status.color" variant="subtle" :icon="status.icon" :title="t('websiteSettings.status')" :description="status.text" />
          <UFormField :label="t('websiteSettings.apiAddress')" :hint="t('websiteSettings.apiAddressHint')">
            <div class="flex gap-2">
              <UInput :model-value="apiAddress" readonly class="w-full font-mono" :ui="{ base: 'text-xs' }" />
              <UButton type="button" color="neutral" variant="outline" icon="i-lucide-copy" :aria-label="t('websiteSettings.copy')" @click="copyApi" />
            </div>
          </UFormField>
          <p class="text-xs text-muted">{{ t('websiteSettings.howTo') }}</p>
        </div>
      </div>
      <p class="flex items-start gap-2 rounded-lg bg-elevated px-3 py-2 text-xs text-muted">
        <UIcon name="i-lucide-shield-check" class="mt-0.5 size-4 shrink-0" />
        {{ t('websiteSettings.permissionsHint') }}
      </p>
    </div>
  </PageSection>
</template>
