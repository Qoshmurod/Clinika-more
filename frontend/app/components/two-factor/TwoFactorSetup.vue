<script setup lang="ts">
import type { TwoFactorEnabled, TwoFactorSetupData } from '~/types/api'

/** Password → QR code and first code → recovery codes. `connected`: an app is replaced, so its code is asked too. */
const props = defineProps<{ connected?: boolean }>()
const emit = defineEmits<{ done: [] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const realtime = useRealtimeStore()
const errorOf = useTwoFactorError()

const state = reactive({ password: '', currentCode: '', code: '' })
const setup = ref<TwoFactorSetupData | null>(null)
const recoveryCodes = ref<string[] | null>(null)
const loading = ref(false)
const errorText = ref('')
const showKey = ref(false)

async function run(work: () => Promise<void>) {
  errorText.value = ''
  loading.value = true
  try {
    await work()
  } catch (e) {
    errorText.value = errorOf(e)
    if ((e as { code?: string }).code === 'TWO_FACTOR_SETUP_EXPIRED') setup.value = null
  } finally {
    loading.value = false
  }
}

function start() {
  if (!state.password || (props.connected && !state.currentCode.trim())) {
    errorText.value = t('twoFactor.fillAll')
    return
  }
  void run(async () => {
    setup.value = await api.post<TwoFactorSetupData>(
      '/auth/two-factor/start',
      { password: state.password, ...(props.connected ? { code: state.currentCode.trim() } : {}) },
      { toastError: false },
    )
    Object.assign(state, { password: '', currentCode: '', code: '' })
  })
}

function enable() {
  if (state.code.replace(/\D/g, '').length !== 6) {
    errorText.value = t('twoFactor.codeRule')
    return
  }
  void run(async () => {
    const res = await api.post<TwoFactorEnabled>('/auth/two-factor/enable', { code: state.code }, { toastError: false })
    // Every earlier session has ended; this one goes on with the new tokens.
    auth.setSession(res.session)
    realtime.reconnect()
    setup.value = null
    recoveryCodes.value = res.recoveryCodes
  })
}
</script>

<template>
  <RecoveryCodes v-if="recoveryCodes" :codes="recoveryCodes" @done="emit('done')" />
  <form v-else-if="setup" class="space-y-4" novalidate @submit.prevent="enable">
    <ol class="list-decimal space-y-1 pl-5 text-sm text-muted">
      <li>{{ t('twoFactor.step1') }}</li>
      <li>{{ t('twoFactor.step2') }}</li>
      <li>{{ t('twoFactor.step3') }}</li>
    </ol>
    <!-- White in the dark theme too: phone cameras need the contrast -->
    <div class="mx-auto w-fit rounded-lg bg-white p-2 ring ring-default">
      <img :src="setup.qr" :alt="t('twoFactor.qrAlt')" width="208" height="208" class="size-52" />
    </div>
    <div class="text-center text-sm">
      <UButton color="neutral" variant="link" size="sm" :label="t('twoFactor.manual')" :aria-expanded="showKey" @click="showKey = !showKey" />
      <p v-if="showKey" class="mt-1 select-all break-words font-mono text-highlighted">{{ setup.key }}</p>
    </div>
    <UFormField :label="t('twoFactor.appCode')" name="code" required>
      <UInput v-model="state.code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" size="lg" autofocus placeholder="123456" icon="i-lucide-smartphone" class="w-full" />
    </UFormField>
    <UAlert v-if="errorText" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="errorText" />
    <UButton type="submit" size="lg" block class="justify-center" :loading="loading" :label="t('twoFactor.connect')" />
  </form>
  <form v-else class="space-y-4" novalidate @submit.prevent="start">
    <UFormField :label="t('auth.password')" name="password" required :help="t('twoFactor.passwordWhy')">
      <UInput v-model="state.password" type="password" autocomplete="current-password" class="w-full" />
    </UFormField>
    <UFormField v-if="props.connected" :label="t('twoFactor.currentCode')" name="currentCode" required>
      <UInput v-model="state.currentCode" autocomplete="one-time-code" maxlength="24" class="w-full" />
    </UFormField>
    <UAlert v-if="errorText" color="error" variant="subtle" icon="i-lucide-circle-alert" :title="errorText" />
    <UButton type="submit" block class="justify-center" :loading="loading" trailing-icon="i-lucide-arrow-right" :label="t('twoFactor.next')" />
  </form>
</template>
