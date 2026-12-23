<script setup lang="ts">
import type { OnlineLink, OnlinePaymentView } from '~/types/api'

/** Payme / Click for one payment: QR codes for the amount left, the running attempt and past ones. Hidden while no provider is on. */
const props = defineProps<{ paymentId: string }>()
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const realtime = useRealtime()
const { confirm } = useConfirm()
const { formatDateTime } = useDate()

const view = ref<OnlinePaymentView | null>(null)
const links = ref<OnlineLink[]>([])
const busy = ref(false)

const visible = computed(() => !!view.value && (view.value.transactions.length > 0 || (view.value.providers.length > 0 && view.value.blocked === null)))
const pending = computed(() => (view.value?.blocked === 'PENDING' ? view.value.transactions.find((x) => x.state === 1) : undefined))
const canCharge = computed(() => auth.can('PAYMENTS_CREATE'))
const hasClickMoney = computed(() => !!view.value?.transactions.some((x) => x.provider === 'CLICK' && x.state === 2))

const STATE_COLOR = { 1: 'warning', 2: 'success', [-1]: 'neutral', [-2]: 'info' } as const
const stateLabel = (state: OnlinePaymentView['transactions'][number]['state']) =>
  ({ 1: t('payments.online.state.created'), 2: t('payments.online.state.paid'), [-1]: t('payments.online.state.cancelled'), [-2]: t('payments.online.state.refunded') })[state]
const providerLabel = (p: OnlineLink['provider']) => (p === 'PAYME' ? 'Payme' : 'Click')

async function load() {
  // Not shown to staff who see only a part of the payment (the API answers 403): the panel simply stays hidden
  view.value = await api.get<OnlinePaymentView>(`/payments/${props.paymentId}/online`).catch(() => null)
  if (view.value?.blocked) links.value = []
}
watch(
  () => props.paymentId,
  () => {
    links.value = []
    void load()
  },
  { immediate: true },
)
realtime.on('payment:updated', (e) => {
  if (e.id !== props.paymentId) return
  void load()
  emit('changed')
})

async function showLinks() {
  busy.value = true
  try {
    links.value = await api.post<OnlineLink[]>(`/payments/${props.paymentId}/online/links`)
  } catch {
    await load()
  } finally {
    busy.value = false
  }
}

async function release() {
  if (!pending.value) return
  const r = await confirm({
    title: t('payments.online.releaseTitle'),
    description: t('payments.online.releaseDescription'),
    confirmLabel: t('payments.online.release'),
    color: 'warning',
    icon: 'i-lucide-unlock',
  })
  if (!r.confirmed) return
  busy.value = true
  try {
    view.value = await api.post<OnlinePaymentView>(`/payments/${props.paymentId}/online/${pending.value.id}/release`)
  } catch {
    await load()
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="visible && view" class="no-print space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h4 class="text-sm font-semibold text-highlighted">{{ t('payments.online.title') }}</h4>
      <UBadge v-if="view.test" color="warning" variant="subtle" :label="t('payments.online.test')" />
    </div>

    <template v-if="view.providers.length && view.blocked === null && canCharge">
      <UButton v-if="!links.length" color="primary" variant="soft" icon="i-lucide-qr-code" :loading="busy" :label="t('payments.online.showQr')" @click="showLinks" />
      <template v-else>
        <p class="text-sm text-muted">{{ t('payments.online.scan', { amount: useMoney().format(view.amount) }) }}</p>
        <div class="flex flex-wrap gap-4">
          <a v-for="link in links" :key="link.provider" :href="link.url" target="_blank" rel="noopener noreferrer" class="rounded-lg border border-default p-3 text-center">
            <img :src="link.qr" :alt="providerLabel(link.provider)" class="size-44 rounded bg-white" />
            <span class="mt-2 block font-semibold">{{ providerLabel(link.provider) }}</span>
          </a>
        </div>
      </template>
    </template>

    <UAlert v-if="pending" color="warning" variant="subtle" icon="i-lucide-hourglass" :title="t('payments.online.pending', { provider: providerLabel(pending.provider) })">
      <template v-if="canCharge" #actions>
        <UButton color="warning" variant="outline" size="sm" icon="i-lucide-unlock" :loading="busy" :label="t('payments.online.release')" @click="release" />
      </template>
    </UAlert>
    <UAlert v-if="hasClickMoney" color="info" variant="subtle" icon="i-lucide-info" :title="t('payments.online.clickRefundHint')" />

    <ul v-if="view.transactions.length" class="space-y-2">
      <li v-for="x in view.transactions" :key="x.id" class="flex items-center justify-between gap-3 rounded-lg border border-default px-3 py-2 text-sm">
        <div class="min-w-0">
          <p class="font-medium">{{ providerLabel(x.provider) }}<span v-if="x.isTest" class="text-warning"> · {{ t('payments.online.test') }}</span></p>
          <p class="truncate text-xs text-muted">{{ formatDateTime(x.cancelledAt ?? x.performedAt ?? x.createdAt) }} · {{ x.externalId }}</p>
          <template v-for="f in x.fiscal" :key="f.type">
            <a v-if="f.url" :href="f.url" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-xs text-primary hover:underline">
              <UIcon name="i-lucide-receipt-text" class="size-3.5" />{{ f.type === 'CANCEL' ? t('payments.online.fiscalRefund') : t('payments.online.fiscal') }}
            </a>
            <p v-else class="text-xs text-warning">{{ t('payments.online.fiscalFailed', { message: f.message ?? f.statusCode ?? '—' }) }}</p>
          </template>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <MoneyText :value="x.amount" />
          <UBadge :color="STATE_COLOR[x.state]" variant="subtle" :label="stateLabel(x.state)" />
        </div>
      </li>
    </ul>
  </div>
</template>
