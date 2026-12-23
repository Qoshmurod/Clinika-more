<script setup lang="ts">
import type { FormError } from '@nuxt/ui'
import type { ContactPanel, SmsOverview, SystemSettings, TelegramBotStatus } from '~/types/api'
import { ApiError } from '~/utils/api-error'

definePageMeta({ superAdmin: true, titleKey: 'nav.settings' })

const { t } = useI18n()
const api = useApi()
const toast = useToast()
const settingsStore = useSettingsStore()
const voice = useVoiceAnnouncer()
const { formatDateTime } = useDate()

const EMPTY_CONTACT_PANEL: ContactPanel = { enabled: false, telegram: '', instagram: '', phone: '', text: '' }

const loading = ref(true)
const saving = ref(false)
const error = ref<ApiError | null>(null)
const form = ref<SystemSettings | null>(null)
const bot = ref<TelegramBotStatus | null>(null)
const sms = ref<SmsOverview | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    const s = await api.get<SystemSettings>('/settings')
    form.value = {
      ...s,
      workingHours: { ...s.workingHours },
      contactPanel: { ...EMPTY_CONTACT_PANEL, ...s.contactPanel },
      requisites: { ...s.requisites },
    }
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  } finally {
    loading.value = false
  }
}
onMounted(load)
// Secondary: the bot status line must never fail the page
onMounted(async () => {
  bot.value = await api.get<TelegramBotStatus>('/telegram-bot/status', undefined, { toastError: false }).catch(() => null)
  sms.value = await api.get<SmsOverview>('/sms/status', undefined, { toastError: false }).catch(() => null)
})

const TIMEZONES = ['Asia/Tashkent', 'Asia/Samarkand', 'Asia/Almaty', 'Asia/Bishkek', 'Asia/Dushanbe', 'Europe/Moscow', 'UTC']
const CURRENCIES = ['UZS', 'USD', 'RUB', 'KZT']
const langItems = computed(() => [
  { value: 'uz', label: "O'zbekcha" },
  { value: 'ru', label: 'Русский' },
  { value: 'en', label: 'English' },
  { value: 'tr', label: 'Türkçe' },
])

function validate(s: SystemSettings): FormError[] {
  const e: FormError[] = []
  if (!s.hospitalName.trim()) e.push({ name: 'hospitalName', message: t('validation.required') })
  if (s.workingHours.start >= s.workingHours.end) e.push({ name: 'workingHours', message: t('settings.hoursRule') })
  return e
}

async function save() {
  if (!form.value) return
  saving.value = true
  try {
    const saved = await api.patch<SystemSettings>('/settings', form.value)
    settingsStore.applyFull(saved)
    toast.add({ title: t('toast.settingsSaved'), color: 'success', icon: 'i-lucide-check' })
  } finally {
    saving.value = false
  }
}

async function testVoice() {
  if (!form.value) return
  await voice.enable()
  voice.announce({ ticketNumber: 'A19', roomNumber: '204', lang: form.value.announcementLanguage })
}
</script>

<template>
  <AppPage :title="t('nav.settings')" :description="t('settings.subtitle')">
    <ErrorState v-if="error" :error="error" @retry="load" />
    <div v-else-if="loading || !form" class="grid gap-6 lg:grid-cols-2">
      <USkeleton v-for="i in 4" :key="i" class="h-64 rounded-xl" />
    </div>
    <UForm v-else :state="form" :validate="validate" class="space-y-6" @submit="save">
      <div class="grid gap-6 lg:grid-cols-2">
        <PageSection :title="t('settings.hospital')" icon="i-lucide-hospital">
          <div class="space-y-4">
            <UFormField :label="t('settings.logo')">
              <AvatarUpload v-model="form.logo" square />
            </UFormField>
            <UFormField :label="t('settings.hospitalName')" name="hospitalName" required>
              <UInput v-model="form.hospitalName" class="w-full" />
            </UFormField>
            <UFormField :label="t('person.phone')" name="phone">
              <UInput v-model="form.phone" type="tel" icon="i-lucide-phone" class="w-full" />
            </UFormField>
            <UFormField :label="t('person.address')" name="address">
              <UTextarea v-model="form.address" :rows="2" class="w-full" />
            </UFormField>
          </div>
        </PageSection>

        <PageSection :title="t('settings.receipt')" icon="i-lucide-receipt">
          <div class="space-y-4">
            <UFormField :label="t('settings.receiptHeader')" name="receiptHeader" :hint="t('settings.receiptHeaderHint')">
              <UTextarea v-model="form.receiptHeader" :rows="3" class="w-full" />
            </UFormField>
            <UFormField :label="t('settings.receiptFooter')" name="receiptFooter">
              <UTextarea v-model="form.receiptFooter" :rows="3" class="w-full" />
            </UFormField>
          </div>
        </PageSection>

        <PageSection :title="t('settings.regional')" icon="i-lucide-globe">
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField :label="t('settings.currency')" name="currency">
              <USelect v-model="form.currency" :items="CURRENCIES" class="w-full" />
            </UFormField>
            <UFormField :label="t('settings.timezone')" name="timezone">
              <USelect v-model="form.timezone" :items="TIMEZONES" class="w-full" />
            </UFormField>
            <UFormField :label="t('settings.workingHours')" name="workingHours" class="sm:col-span-2">
              <div class="flex items-center gap-2">
                <UInput v-model="form.workingHours.start" type="time" :aria-label="t('doctor.start')" />
                <span class="text-muted">—</span>
                <UInput v-model="form.workingHours.end" type="time" :aria-label="t('doctor.end')" />
              </div>
            </UFormField>
            <UFormField :label="t('idle.setting')" name="idleTimeoutMinutes" :hint="t('idle.settingHint')" class="sm:col-span-2">
              <UInputNumber v-model="form.idleTimeoutMinutes" :min="0" :max="1440" :step="5" :step-snapping="false" class="w-full sm:w-48" />
            </UFormField>
            <UFormField :label="t('receiptValidity.setting')" name="receiptValidityDays" :hint="t('receiptValidity.settingHint')" class="sm:col-span-2">
              <UInputNumber v-model="form.receiptValidityDays" :min="0" :max="365" :step="1" :step-snapping="false" class="w-full sm:w-48" />
            </UFormField>
          </div>
        </PageSection>

        <PageSection :title="t('settings.queue')" icon="i-lucide-megaphone">
          <div class="space-y-4">
            <USwitch v-model="form.voiceAnnouncements" :label="t('settings.voiceAnnouncements')" :description="t('settings.voiceHint')" />
            <UFormField :label="t('settings.announcementLanguage')" name="announcementLanguage">
              <USelect v-model="form.announcementLanguage" :items="langItems" class="w-full sm:w-60" />
            </UFormField>
            <div class="flex flex-wrap gap-2">
              <UButton color="neutral" variant="outline" icon="i-lucide-volume-2" :label="t('settings.testVoice')" @click="testVoice" />
              <UButton to="/admin/departments" color="neutral" variant="outline" icon="i-lucide-hash" :label="t('settings.queuePrefixes')" />
            </div>
            <p class="text-xs text-muted">{{ t('settings.prefixHint') }}</p>
          </div>
        </PageSection>

        <PageSection :title="t('settings.telegramBot')" icon="i-lucide-bot">
          <div class="space-y-4">
            <div v-if="bot" class="flex items-center gap-2 text-sm">
              <UIcon
                :name="bot.running ? 'i-lucide-circle-check' : bot.enabled ? 'i-lucide-loader' : 'i-lucide-circle-off'"
                :class="bot.running ? 'text-success' : 'text-muted'"
                class="size-4 shrink-0"
              />
              <a v-if="bot.running && bot.username" :href="`https://t.me/${bot.username}`" target="_blank" rel="noopener" class="font-medium text-highlighted hover:text-primary">
                {{ t('settings.telegramBotRunning', { username: `@${bot.username}` }) }}
              </a>
              <span v-else class="text-muted">{{ bot.enabled ? t('settings.telegramBotConnecting') : t('settings.telegramBotOff') }}</span>
            </div>
            <USwitch v-model="form.telegramSearchEnabled" :label="t('settings.telegramSearch')" :description="t('settings.telegramSearchHint')" />
            <UButton to="/admin/departments" color="neutral" variant="outline" icon="i-lucide-flask-conical" :label="t('departments.issuesResults')" />
          </div>
        </PageSection>
        <PageSection :title="t('settings.contracts')" icon="i-lucide-file-signature" class="lg:col-span-2">
          <div class="grid gap-4 md:grid-cols-[220px_1fr]">
            <UFormField :label="t('settings.stamp')" :hint="t('settings.stampHint')">
              <AvatarUpload v-model="form.stamp" square />
            </UFormField>
            <UFormField :label="t('settings.contractTerms')" name="contractTerms" :hint="t('settings.contractTermsHint')">
              <UTextarea v-model="form.contractTerms" :rows="8" :maxlength="10000" autoresize class="w-full" />
            </UFormField>
          </div>
        </PageSection>
        <PageSection :title="t('contactPanel.title')" icon="i-lucide-contact" class="lg:col-span-2">
          <div class="space-y-4">
            <USwitch v-model="form.contactPanel.enabled" :label="t('contactPanel.enabled')" :description="t('contactPanel.hint')" />
            <div class="grid gap-4 md:grid-cols-2">
              <UFormField :label="t('contactPanel.telegram')" name="contactPanel.telegram" :hint="t('contactPanel.telegramHint')">
                <UInput v-model="form.contactPanel.telegram" :maxlength="120" icon="i-lucide-send" class="w-full" />
              </UFormField>
              <UFormField :label="t('contactPanel.instagram')" name="contactPanel.instagram" :hint="t('contactPanel.instagramHint')">
                <UInput v-model="form.contactPanel.instagram" :maxlength="120" icon="i-lucide-instagram" class="w-full" />
              </UFormField>
              <UFormField :label="t('contactPanel.phone')" name="contactPanel.phone">
                <UInput v-model="form.contactPanel.phone" type="tel" :maxlength="120" icon="i-lucide-phone" class="w-full" />
              </UFormField>
              <UFormField :label="t('contactPanel.text')" name="contactPanel.text">
                <UInput v-model="form.contactPanel.text" :maxlength="120" class="w-full" />
              </UFormField>
            </div>
            <UFormField :label="t('contactPanel.preview')">
              <div class="overflow-hidden rounded-lg border border-default">
                <ContactPanel :panel="form.contactPanel" preview />
                <p v-if="!form.contactPanel.text.trim() && !form.contactPanel.telegram.trim() && !form.contactPanel.instagram.trim() && !form.contactPanel.phone.trim()" class="px-4 py-1 text-center text-xs text-muted">
                  {{ t('contactPanel.previewEmpty') }}
                </p>
              </div>
            </UFormField>
          </div>
        </PageSection>
        <PageSection :title="t('sms.title')" :description="t('sms.subtitle')" icon="i-lucide-message-square-text" class="lg:col-span-2">
          <div class="space-y-4">
            <div v-if="sms" class="flex flex-wrap items-center gap-2 text-sm">
              <UBadge :color="sms.state === 'ON' ? 'success' : sms.state === 'TEST' ? 'warning' : 'neutral'" variant="subtle" :label="sms.state === 'ON' ? t('sms.on') : sms.state === 'TEST' ? t('sms.test') : t('sms.off')" />
              <span v-if="sms.state !== 'OFF'" class="text-muted">{{ t('sms.week', { sent: sms.sent, delivered: sms.delivered, failed: sms.failed, queued: sms.queued }) }}</span>
            </div>
            <p v-if="sms?.lastError" class="text-xs text-error">{{ formatDateTime(sms.lastError.at) }}: {{ sms.lastError.error }}</p>
            <div class="grid gap-4 sm:grid-cols-2">
              <div class="space-y-3">
                <USwitch v-model="form.smsResultReady" :label="t('sms.result')" :description="t('sms.resultHint')" />
                <UFormField :label="t('sms.text')" :help="t('sms.resultVars')">
                  <UTextarea v-model="form.smsResultText" :rows="3" :maxlength="300" :disabled="!form.smsResultReady" class="w-full" />
                </UFormField>
              </div>
              <div class="space-y-3">
                <USwitch v-model="form.smsAppointmentReminder" :label="t('sms.reminder')" :description="t('sms.reminderHint')" />
                <UFormField :label="t('sms.text')" :help="t('sms.reminderVars')">
                  <UTextarea v-model="form.smsReminderText" :rows="3" :maxlength="300" :disabled="!form.smsAppointmentReminder" class="w-full" />
                </UFormField>
              </div>
            </div>
          </div>
        </PageSection>
        <PageSection :title="t('labSettings.title')" icon="i-lucide-shield-check" class="lg:col-span-2">
          <div class="grid gap-4 sm:grid-cols-2">
            <USwitch v-model="form.resultsRequirePayment" :label="t('labSettings.resultsRequirePayment')" :description="t('labSettings.resultsRequirePaymentHint')" />
            <USwitch v-model="form.suspiciousActionAlerts" :label="t('labSettings.suspiciousActionAlerts')" :description="t('labSettings.suspiciousActionAlertsHint')" />
            <USwitch v-model="form.criticalResultTelegram" :label="t('labSettings.criticalResultTelegram')" :description="t('labSettings.criticalResultTelegramHint')" />
            <USwitch v-model="form.disposalNeedsConfirmation" :label="t('labSettings.disposalNeedsConfirmation')" :description="t('labSettings.disposalNeedsConfirmationHint')" />
            <USwitch v-model="form.reagentTwoPersonControl" :label="t('labSettings.reagentTwoPersonControl')" :description="t('labSettings.reagentTwoPersonControlHint')" />
            <USwitch v-model="form.labUploadsNeedApproval" :label="t('labSettings.labUploadsNeedApproval')" :description="t('labSettings.labUploadsNeedApprovalHint')" />
            <USwitch v-model="form.feedbackEnabled" :label="t('labSettings.feedbackEnabled')" :description="t('labSettings.feedbackEnabledHint')" />
            <UFormField :label="t('labSettings.analyzerGapTolerance')" :hint="t('labSettings.analyzerGapToleranceHint')">
              <UInputNumber v-model="form.analyzerGapTolerance" :min="0" :max="1000" class="w-full sm:w-48" />
            </UFormField>
            <UFormField :label="t('labSettings.inventoryGapAlertPercent')" :hint="t('labSettings.inventoryGapAlertPercentHint')">
              <UInputNumber v-model="form.inventoryGapAlertPercent" :min="0" :max="100" :step="0.5" class="w-full sm:w-48" />
            </UFormField>
            <UFormField :label="t('labSettings.labAccreditation')" :hint="t('labSettings.labAccreditationHint')">
              <UInput v-model="form.labAccreditation" :maxlength="200" class="w-full" />
            </UFormField>
            <UFormField :label="t('labSettings.equipmentAlertDays')">
              <UInputNumber v-model="form.equipmentAlertDays" :min="1" :max="180" class="w-full sm:w-48" />
            </UFormField>
          </div>
        </PageSection>
        <PageSection :title="t('labSettings.requisites')" :description="t('labSettings.requisitesHint')" icon="i-lucide-landmark" class="lg:col-span-2">
          <div class="grid gap-3 sm:grid-cols-3">
            <UFormField :label="t('labSettings.legalName')" class="sm:col-span-2"><UInput v-model="form.requisites.legalName" :placeholder="form.hospitalName" class="w-full" /></UFormField>
            <UFormField :label="t('contractDocs.taxId')"><UInput v-model="form.requisites.taxId" class="w-full" /></UFormField>
            <UFormField :label="t('contractDocs.bankName')"><UInput v-model="form.requisites.bankName" class="w-full" /></UFormField>
            <UFormField :label="t('contractDocs.bankAccount')"><UInput v-model="form.requisites.bankAccount" class="w-full" /></UFormField>
            <UFormField :label="t('contractDocs.bankMfo')"><UInput v-model="form.requisites.bankMfo" class="w-full" /></UFormField>
            <UFormField :label="t('labSettings.oked')"><UInput v-model="form.requisites.oked" class="w-full" /></UFormField>
            <UFormField :label="t('contractDocs.directorName')"><UInput v-model="form.requisites.directorName" class="w-full" /></UFormField>
            <UFormField :label="t('contractDocs.accountantName')"><UInput v-model="form.requisites.accountantName" class="w-full" /></UFormField>
            <UFormField :label="t('labSettings.vatPercent')" :hint="t('labSettings.vatHint')"><UInputNumber v-model="form.requisites.vatPercent" :min="0" :max="30" class="w-full" /></UFormField>
          </div>
        </PageSection>
        <TwoFactorPolicyPanel class="lg:col-span-2" />
        <WebsiteSettingsPanel id="website" class="lg:col-span-2" />
      </div>
      <div class="sticky bottom-0 -mx-4 flex justify-end border-t border-default bg-default/90 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <UButton type="submit" size="lg" :loading="saving" icon="i-lucide-save" :label="t('common.save')" />
      </div>
    </UForm>
  </AppPage>
</template>
