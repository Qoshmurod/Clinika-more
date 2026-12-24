<script setup lang="ts">
import type { StaffBotView } from '~/types/api'

/** Profile → Security: the person's own Telegram account in the staff bot. Hidden while the clinic has no such bot. */
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDateTime } = useDate()

const bot = ref<StaffBotView | null>(null)
const url = ref('')
const loading = ref(false)

async function load() {
  bot.value = await api.get<StaffBotView>('/staff-bot', undefined, { toastError: false }).catch(() => null)
  if (bot.value?.link) url.value = ''
}
onMounted(load)
// The account is connected in Telegram, so the page looks again when the person comes back to it
useEventListener(window, 'focus', () => {
  if (url.value) void load()
})

async function connect() {
  loading.value = true
  try {
    url.value = (await api.post<{ url: string }>('/staff-bot/link')).url
  } finally {
    loading.value = false
  }
}
async function disconnect() {
  const { confirmed } = await confirm({ title: t('staffBot.disconnectTitle'), confirmLabel: t('staffBot.disconnect'), color: 'error' })
  if (!confirmed) return
  await api.del('/staff-bot/link')
  toast.add({ title: t('staffBot.disconnected'), color: 'success' })
  await load()
}
</script>

<template>
  <UCard v-if="bot?.enabled" class="max-w-xl">
    <h3 class="mb-1 font-semibold text-highlighted">{{ t('staffBot.title') }}</h3>
    <p class="mb-5 text-sm text-muted">{{ t('staffBot.hint') }}</p>
    <div v-if="bot.link" class="flex flex-wrap items-center gap-3">
      <UIcon name="i-lucide-circle-check" class="size-5 shrink-0 text-success" />
      <span class="min-w-0 flex-1 text-sm">{{ t('staffBot.linked', { account: bot.link.username ? `@${bot.link.username}` : 'Telegram', date: formatDateTime(bot.link.linkedAt) }) }}</span>
      <UButton color="error" variant="soft" icon="i-lucide-unlink" :label="t('staffBot.disconnect')" @click="disconnect" />
    </div>
    <template v-else>
      <UButton v-if="!url" icon="i-lucide-send" :loading="loading" :disabled="!bot.running" :label="t('staffBot.connect')" @click="connect" />
      <div v-else class="space-y-3">
        <p class="text-sm">{{ t('staffBot.openHint') }}</p>
        <div class="flex flex-wrap gap-2">
          <UButton :to="url" target="_blank" rel="noopener" icon="i-lucide-send" :label="t('staffBot.open')" />
          <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" :label="t('staffBot.check')" @click="load" />
        </div>
      </div>
      <p v-if="!bot.running" class="mt-3 text-sm text-muted">{{ t('settings.telegramBotConnecting') }}</p>
    </template>
  </UCard>
</template>
