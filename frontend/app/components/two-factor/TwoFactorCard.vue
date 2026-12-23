<script setup lang="ts">
import type { TwoFactorStatus } from '~/types/api'
import { ApiError } from '~/utils/api-error'

/** Profile → Security: the person's own authenticator app. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const errorOf = useTwoFactorError()
const { formatDateTime } = useDate()

const status = ref<TwoFactorStatus | null>(null)
const error = ref<ApiError | null>(null)
const setupOpen = ref(false)
/** Which action waits for the password and a code. */
const action = ref<'codes' | 'disable' | null>(null)
const confirmState = reactive({ password: '', code: '' })
const confirmError = ref('')
const loading = ref(false)
const newCodes = ref<string[] | null>(null)

async function load() {
  error.value = null
  try {
    status.value = await api.get<TwoFactorStatus>('/auth/two-factor')
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  }
}
onMounted(load)

const actionOpen = computed({
  get: () => !!action.value,
  set: (v: boolean) => {
    if (!v) closeAction()
  },
})
function ask(what: 'codes' | 'disable') {
  Object.assign(confirmState, { password: '', code: '' })
  confirmError.value = ''
  newCodes.value = null
  action.value = what
}
function closeAction() {
  action.value = null
  newCodes.value = null
  void load()
}

async function submit() {
  if (!confirmState.password || !confirmState.code.trim()) {
    confirmError.value = t('twoFactor.fillAll')
    return
  }
  confirmError.value = ''
  loading.value = true
  const body = { password: confirmState.password, code: confirmState.code.trim() }
  try {
    if (action.value === 'disable') {
      await api.post('/auth/two-factor/disable', body, { toastError: false })
      toast.add({ title: t('twoFactor.disabledToast'), color: 'success', icon: 'i-lucide-check' })
      closeAction()
      void auth.reloadMe()
    } else {
      newCodes.value = (await api.post<{ recoveryCodes: string[] }>('/auth/two-factor/recovery-codes', body, { toastError: false })).recoveryCodes
    }
  } catch (e) {
    confirmError.value = errorOf(e)
  } finally {
    loading.value = false
  }
}

function setupDone() {
  setupOpen.value = false
  toast.add({ title: t('twoFactor.enabledToast'), color: 'success', icon: 'i-lucide-check' })
}
// Also when the window is closed before the last step: the app may be connected already.
watch(setupOpen, (v) => {
  if (!v) void load()
})
</script>

<template>
  <UCard v-if="error || !status || status.available" class="max-w-xl">
    <div class="mb-1 flex items-center gap-2">
      <h3 class="font-semibold text-highlighted">{{ t('twoFactor.title') }}</h3>
      <UBadge v-if="status" :color="status.enabled ? 'success' : 'neutral'" variant="subtle" size="sm" :label="status.enabled ? t('twoFactor.on') : t('twoFactor.off')" />
    </div>
    <p class="mb-5 text-sm text-muted">{{ t('twoFactor.subtitle') }}</p>
    <ErrorState v-if="error" :error="error" @retry="load" />
    <USkeleton v-else-if="!status" class="h-20" />
    <div v-else-if="status.enabled" class="space-y-4">
      <div class="divide-y divide-default">
        <InfoRow :label="t('twoFactor.since')" :value="formatDateTime(status.enabledAt)" icon="i-lucide-smartphone" />
        <InfoRow :label="t('twoFactor.codesLeft')" :value="String(status.recoveryCodesLeft)" icon="i-lucide-life-buoy" />
      </div>
      <UAlert v-if="status.recoveryCodesLeft <= 3" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :title="t('twoFactor.codesLow')" />
      <div class="flex flex-wrap gap-2">
        <UButton color="neutral" variant="outline" icon="i-lucide-smartphone" :label="t('twoFactor.replace')" @click="setupOpen = true" />
        <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" :label="t('twoFactor.newCodes')" @click="ask('codes')" />
        <UButton v-if="!status.required" color="error" variant="ghost" icon="i-lucide-shield-off" :label="t('twoFactor.disable')" @click="ask('disable')" />
      </div>
      <p v-if="status.required" class="text-xs text-muted">{{ t('twoFactor.mandatory') }}</p>
    </div>
    <UButton v-else icon="i-lucide-shield-check" :label="t('twoFactor.connectApp')" @click="setupOpen = true" />

    <UModal v-model:open="setupOpen" :title="status?.enabled ? t('twoFactor.replace') : t('twoFactor.connectApp')" :dismissible="false">
      <template #body><TwoFactorSetup :connected="status?.enabled" @done="setupDone" /></template>
    </UModal>
    <UModal v-model:open="actionOpen" :title="action === 'disable' ? t('twoFactor.disable') : t('twoFactor.newCodes')" :dismissible="false">
      <template #body>
        <RecoveryCodes v-if="newCodes" :codes="newCodes" @done="closeAction" />
        <form v-else class="space-y-4" novalidate @submit.prevent="submit">
          <p class="text-sm text-muted">{{ action === 'disable' ? t('twoFactor.disableHint') : t('twoFactor.newCodesHint') }}</p>
          <UFormField :label="t('auth.password')" name="password" required>
            <UInput v-model="confirmState.password" type="password" autocomplete="current-password" class="w-full" />
          </UFormField>
          <UFormField :label="t('twoFactor.currentCode')" name="code" required>
            <UInput v-model="confirmState.code" autocomplete="one-time-code" maxlength="24" class="w-full" />
          </UFormField>
          <UAlert v-if="confirmError" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="confirmError" />
          <div class="flex justify-end gap-2">
            <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="closeAction" />
            <UButton type="submit" :color="action === 'disable' ? 'error' : 'primary'" :loading="loading" :label="action === 'disable' ? t('twoFactor.disable') : t('twoFactor.newCodes')" />
          </div>
        </form>
      </template>
    </UModal>
  </UCard>
</template>
