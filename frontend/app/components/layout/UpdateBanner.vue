<script setup lang="ts">
import type { UpdateState } from '~/types/api'

/** Yellow "new version" strip for holders of SYSTEM_UPDATE (spec §10.4). Polls the update agent's status every 5 minutes. */
const { t } = useI18n()
const api = useApi()
const toast = useToast()

const state = ref<UpdateState | null>(null)
const showChanges = ref(false)
const sending = ref(false)

async function load() {
  try {
    state.value = await api.get<UpdateState>('/system/update')
  } catch {
    // status is optional — keep the last known state
  }
}

async function updateNow() {
  sending.value = true
  try {
    state.value = await api.post<UpdateState>('/system/update')
    toast.add({ title: t('systemUpdate.requestedToast'), color: 'success', icon: 'i-lucide-check' })
  } catch {
    await load() // the API toasts the error; refresh in case the state changed (e.g. NO_UPDATE)
  } finally {
    sending.value = false
  }
}

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  load()
  timer = setInterval(load, 5 * 60 * 1000)
})
onBeforeUnmount(() => clearInterval(timer))

const failedDetail = computed(() => state.value?.lastUpdate?.replace(/^\S+\s+/, '') ?? '')
</script>

<template>
  <div v-if="state?.supported" class="shrink-0">
    <div
      v-if="state.lastFailed"
      role="alert"
      class="flex flex-wrap items-center justify-center gap-2 bg-error/15 px-4 py-1.5 text-sm text-error"
    >
      <UIcon name="i-lucide-triangle-alert" class="size-4" />
      <span>{{ t('systemUpdate.failed', { detail: failedDetail }) }}</span>
    </div>
    <div
      v-if="state.available"
      role="status"
      class="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-warning/20 px-4 py-1.5 text-sm text-warning-800 dark:text-warning-200"
    >
      <UIcon name="i-lucide-download" class="size-4" />
      <span v-if="state.requested" class="font-medium">{{ t('systemUpdate.requested') }}</span>
      <template v-else>
        <span class="font-medium">{{ t('systemUpdate.available', { count: state.count, time: state.updateTime }) }}</span>
        <UButton size="xs" color="neutral" variant="outline" :label="t('systemUpdate.changes')" @click="showChanges = true" />
        <UButton size="xs" color="warning" icon="i-lucide-refresh-cw" :loading="sending" :label="t('systemUpdate.updateNow')" @click="updateNow" />
      </template>
    </div>
    <UModal v-model:open="showChanges" :title="t('systemUpdate.changesTitle')">
      <template #body>
        <ul v-if="state.commits.length" class="space-y-1.5 text-sm">
          <li v-for="c in state.commits" :key="c.hash" class="flex gap-2">
            <code class="shrink-0 text-muted">{{ c.hash }}</code><span>{{ c.subject }}</span>
          </li>
        </ul>
        <p v-else class="text-sm text-muted">{{ t('systemUpdate.noCommits') }}</p>
      </template>
    </UModal>
  </div>
</template>
