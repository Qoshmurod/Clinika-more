<script setup lang="ts" generic="T extends { clinic: { name: string; logo: string | null; stamp: string | null } }">
import { ApiError } from '~/utils/api-error'

/** Public page behind a document's QR code: valid, not found or a network error, and the few details the slot shows. */
const props = defineProps<{ load: (code: string) => Promise<T>; validTitle: string; validHint: (clinic: string) => string; notFoundTitle: string; notFoundHint: string; privacy: string }>()
type State = 'loading' | 'valid' | 'notFound' | 'error'

const { t } = useI18n()
const route = useRoute()
const settings = useSettingsStore()
const { formatDateTime } = useDate()
const data = shallowRef<T | null>(null)
const state = ref<State>('loading')
const checkedAt = ref(new Date())

async function check() {
  state.value = 'loading'
  data.value = null
  try {
    data.value = await props.load(encodeURIComponent(String(route.params.code)))
    state.value = 'valid'
  } catch (e) {
    state.value = e instanceof ApiError && e.statusCode === 404 ? 'notFound' : 'error'
  } finally {
    checkedAt.value = new Date()
  }
}
onMounted(check)
const clinicName = computed(() => data.value?.clinic.name ?? settings.hospitalName)
const clinicLogo = computed(() => data.value?.clinic.logo ?? settings.publicSettings.logo)
const view = computed(() => {
  if (state.value === 'valid') return { icon: 'i-lucide-badge-check', tone: 'bg-success/15 text-success', title: props.validTitle, hint: props.validHint(clinicName.value) }
  if (state.value === 'notFound') return { icon: 'i-lucide-circle-x', tone: 'bg-error/15 text-error', title: props.notFoundTitle, hint: props.notFoundHint }
  return { icon: 'i-lucide-cloud-off', tone: 'bg-error/15 text-error', title: t('verify.error'), hint: t('verify.errorHint') }
})
</script>

<template>
  <div class="flex min-h-dvh flex-col items-center bg-muted/40 px-4 py-6 sm:py-12">
    <div class="w-full max-w-md">
      <div class="mb-4 flex items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-2">
          <img v-if="clinicLogo" :src="clinicLogo" alt="" class="size-9 rounded-lg object-contain">
          <UIcon v-else name="i-lucide-hospital" class="size-8 text-primary" />
          <span class="truncate font-semibold text-highlighted">{{ clinicName }}</span>
        </div>
        <LocaleSwitcher />
      </div>
      <UCard :ui="{ body: 'p-6' }">
        <div v-if="state === 'loading'" class="space-y-4" aria-busy="true">
          <USkeleton class="mx-auto size-20 rounded-full" />
          <USkeleton class="mx-auto h-6 w-48" />
          <USkeleton v-for="i in 3" :key="i" class="h-5" />
        </div>
        <template v-else>
          <div class="flex flex-col items-center text-center" role="status">
            <div class="grid size-20 place-items-center rounded-full" :class="view.tone"><UIcon :name="view.icon" class="size-11" /></div>
            <h1 class="mt-4 text-xl font-bold text-highlighted">{{ view.title }}</h1>
            <p class="mt-1 text-sm text-muted">{{ view.hint }}</p>
          </div>
          <div v-if="data" class="mt-6 divide-y divide-default">
            <slot :data="data" />
          </div>
          <div v-if="data?.clinic.stamp" class="mt-6 flex justify-center">
            <img :src="data.clinic.stamp" :alt="t('verify.stamp')" class="size-28 object-contain opacity-90">
          </div>
          <p v-if="data" class="mt-4 text-center text-xs text-muted">{{ props.privacy }}</p>
          <UButton v-if="state === 'error'" class="mt-6" block color="neutral" variant="outline" icon="i-lucide-refresh-cw" :label="t('common.retry')" @click="check" />
          <p class="mt-6 text-center text-xs text-dimmed">{{ t('verify.checkedAt', { time: formatDateTime(checkedAt) }) }}</p>
        </template>
      </UCard>
    </div>
  </div>
</template>
