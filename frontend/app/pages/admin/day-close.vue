<script setup lang="ts">
import type { DayClosePayment, DayCloseLine, DayCloseView, PaymentMethod } from '~/types/api'
import { ApiError } from '~/utils/api-error'

definePageMeta({ permissions: ['DAY_CLOSE', 'DAY_REOPEN'], branchRequired: true, titleKey: 'nav.dayClose' })

const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { format } = useMoney()
const { formatDate, isoDate } = useDate()
const { departmentOptions, store: lookups } = useLookupOptions()

const date = ref(isoDate())
const filters = reactive<{ method?: PaymentMethod; departmentId?: string; contractId?: string }>({})
const view = ref<DayCloseView | null>(null)
const loading = ref(false)
const error = ref<ApiError | null>(null)
const closing = ref(false)
const downloading = ref(false)
/** Selected lines of an open day: lineKey → amount. */
const selection = ref<Record<string, number>>({})
/** Day net per method of every payment seen on this date — selected lines stay checkable while a filter hides them. */
const limits = ref<Record<string, DayClosePayment['dayByMethod']>>({})
const contractOptions = ref<{ value: string; label: string }[]>([])

async function load() {
  loading.value = true
  error.value = null
  try {
    view.value = await api.get<DayCloseView>('/day-close', { date: date.value, ...filters })
    limits.value = { ...limits.value, ...Object.fromEntries(view.value.payments.map((p) => [p.paymentId, p.dayByMethod])) }
    if (!filters.contractId) {
      const seen = new Map<string, string>()
      for (const p of view.value.payments) {
        if (p.contract) seen.set(p.contract.id, p.contract.organization ? `${p.contract.contractNumber} · ${p.contract.organization}` : p.contract.contractNumber)
      }
      contractOptions.value = [...seen].map(([value, label]) => ({ value, label }))
    }
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  void load()
  void lookups.loadDepartments().catch(() => undefined)
})
watch(date, () => {
  selection.value = {}
  limits.value = {}
  void load()
})
watch(filters, () => void load(), { deep: true })

const closure = computed(() => view.value?.closure ?? null)
const readonly = computed(() => !!closure.value)
const payments = computed(() => view.value?.payments ?? [])
/** A closed day shows its confirmed lines; an open day the current selection. */
const amounts = computed<Record<string, number>>(() =>
  closure.value
    ? Object.fromEntries((closure.value.items ?? []).map((i) => [lineKey(i.paymentId, i.method, i.paymentItemId), i.amount]))
    : selection.value,
)
const lines = computed<DayCloseLine[]>(() => Object.entries(amounts.value).map(([key, amount]) => ({ ...parseLineKey(key), amount })))
const totals = computed(() => {
  const byMethod: Partial<Record<PaymentMethod, number>> = {}
  for (const l of lines.value) byMethod[l.method] = roundMoney((byMethod[l.method] ?? 0) + l.amount)
  return { byMethod, total: roundMoney(lines.value.reduce((s, l) => s + l.amount, 0)) }
})
/** Same rule as the backend, per (payment, method): Σ within the signed day net (0…net, or net…0 for a refund day). */
const overLimit = computed(() => {
  const sums = new Map<string, number>()
  for (const l of lines.value) sums.set(`${l.paymentId}|${l.method}`, roundMoney((sums.get(`${l.paymentId}|${l.method}`) ?? 0) + l.amount))
  return [...sums].some(([key, sum]) => {
    const [paymentId = '', method = ''] = key.split('|')
    const dayByMethod = limits.value[paymentId]
    return !!dayByMethod && !withinDayNet(sum, dayByMethod[method as PaymentMethod] ?? 0)
  })
})
const isFuture = computed(() => date.value > isoDate())
const canClose = computed(() => auth.can('DAY_CLOSE') && !readonly.value && !isFuture.value && lines.value.length > 0 && !overLimit.value)

// ───────────── Selection ─────────────
const keysOf = (p: DayClosePayment) => Object.keys(selection.value).filter((k) => k.startsWith(`${p.paymentId}|`))
const without = (keys: string[]) => Object.fromEntries(Object.entries(selection.value).filter(([k]) => !keys.includes(k)))

function togglePayment(p: DayClosePayment, method: PaymentMethod) {
  const key = lineKey(p.paymentId, method)
  if (selection.value[key] !== undefined) {
    selection.value = without([key])
    return
  }
  // payment lines replace this payment's service lines
  const itemKeys = keysOf(p).filter((k) => !k.endsWith('|'))
  selection.value = { ...without(itemKeys), [key]: p.dayByMethod[method] ?? 0 }
}

function toggleItem(p: DayClosePayment, paymentItemId: string) {
  const method = itemMethodOf(p)
  if (!method) return
  const key = lineKey(p.paymentId, method, paymentItemId)
  if (selection.value[key] !== undefined) {
    selection.value = without([key])
    return
  }
  const paymentKeys = keysOf(p).filter((k) => k.endsWith('|'))
  const rest = without(paymentKeys)
  const used = Object.entries(rest)
    .filter(([k]) => k.startsWith(`${p.paymentId}|${method}|`))
    .reduce((s, [, v]) => s + v, 0)
  const item = p.items.find((i) => i.paymentItemId === paymentItemId)
  const remaining = Math.max(0, roundMoney((p.dayByMethod[method] ?? 0) - used))
  selection.value = { ...rest, [key]: Math.min(item?.amount ?? 0, remaining) }
}

/** Keeps the sign of the day net: a negative-net (refund) line takes 0…net, any other line 0 and up (over → red). */
function setAmount(key: string, value: number) {
  const { paymentId, method } = parseLineKey(key)
  const net = limits.value[paymentId]?.[method] ?? 0
  selection.value = { ...selection.value, [key]: roundMoney(net < 0 ? Math.min(0, value) : Math.max(0, value)) }
}

function selectAll() {
  const next: Record<string, number> = { ...selection.value }
  for (const p of payments.value) {
    if (keysOf(p).length) continue
    for (const m of methodsOf(p)) next[lineKey(p.paymentId, m)] = p.dayByMethod[m] ?? 0
  }
  selection.value = next
}

// ───────────── Actions ─────────────
async function download() {
  downloading.value = true
  try {
    // a closed day is printed from its stored lines on the server
    await api.download('/day-close/export', undefined, `kun-${date.value}.xlsx`, { date: date.value, items: closure.value ? [] : lines.value })
  } finally {
    downloading.value = false
  }
}

async function closeDay() {
  const r = await confirm({
    title: t('dayClose.confirmTitle', { date: formatDate(date.value) }),
    description: t('dayClose.confirmDescription', { total: format(totals.value.total), n: lines.value.length }),
    confirmLabel: t('dayClose.close'),
    icon: 'i-lucide-lock',
    inputLabel: t('dayClose.note'),
  })
  if (!r.confirmed) return
  closing.value = true
  try {
    await api.post('/day-close', { date: date.value, items: lines.value, note: r.value || undefined })
    toast.add({ title: t('dayClose.closedToast', { date: formatDate(date.value) }), color: 'success', icon: 'i-lucide-lock' })
    selection.value = {}
    await load()
  } finally {
    closing.value = false
  }
}

async function reopen() {
  const r = await confirm({
    title: t('dayClose.reopenTitle', { date: formatDate(date.value) }),
    description: t('dayClose.reopenDescription'),
    confirmLabel: t('dayClose.reopen'),
    color: 'warning',
    icon: 'i-lucide-lock-open',
  })
  if (!r.confirmed) return
  await api.del(`/day-close/${date.value}`)
  toast.add({ title: t('dayClose.reopenedToast'), color: 'success', icon: 'i-lucide-lock-open' })
  await load()
}

const closedAfterCount = computed(() => payments.value.filter((p) => p.closedAfter).length)
</script>

<template>
  <AppPage :title="t('nav.dayClose')" :description="t('dayClose.subtitle')">
    <template #actions>
      <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" :loading="loading" :label="t('common.refresh')" @click="load()" />
    </template>

    <div class="grid gap-6 xl:grid-cols-[1fr_300px]">
      <div class="min-w-0 space-y-4">
        <UCard :ui="{ body: 'p-4' }">
          <div class="flex flex-wrap items-end gap-3">
            <UFormField :label="t('common.date')">
              <UInput v-model="date" type="date" :max="isoDate()" />
            </UFormField>
            <UFormField :label="t('services.department')">
              <FilterSelect v-model="filters.departmentId" :items="departmentOptions" icon="i-lucide-building-2" />
            </UFormField>
            <UFormField :label="t('payments.contractNumber')">
              <FilterSelect v-model="filters.contractId" :items="contractOptions" icon="i-lucide-file-signature" />
            </UFormField>
            <UButton
              v-if="!readonly && payments.length"
              color="neutral"
              variant="soft"
              icon="i-lucide-list-checks"
              class="ml-auto"
              :label="t('dayClose.selectAll')"
              @click="selectAll"
            />
            <UButton v-if="!readonly && lines.length" color="neutral" variant="ghost" icon="i-lucide-x" :label="t('dayClose.clearSelection')" @click="selection = {}" />
          </div>
        </UCard>

        <UAlert
          v-if="closure"
          color="success"
          variant="subtle"
          icon="i-lucide-lock"
          :title="t('dayClose.closedBanner', { date: formatDate(closure.date) })"
          :description="t('dayClose.closedBannerHint')"
        />
        <UAlert v-if="closure && closedAfterCount" color="warning" variant="subtle" icon="i-lucide-clock-alert" :title="t('dayClose.closedAfterBanner', { n: closedAfterCount })" />

        <ErrorState v-if="error" :error="error" @retry="load()" />
        <div v-else-if="loading && !view" class="space-y-2">
          <USkeleton v-for="i in 6" :key="i" class="h-16" />
        </div>
        <EmptyState v-else-if="!payments.length" :title="t('dayClose.empty')" icon="i-lucide-calendar-x" />
        <div v-else class="space-y-2">
          <DayClosePaymentRow
            v-for="p in payments"
            :key="p.paymentId"
            :payment="p"
            :amounts="amounts"
            :readonly="readonly"
            @toggle-payment="(m) => togglePayment(p, m)"
            @toggle-item="(id) => toggleItem(p, id)"
            @amount="setAmount"
          />
        </div>

        <DayCloseSummary
          :by-method="closure ? closure.byMethod : totals.byMethod"
          :total="closure ? closure.total : totals.total"
          :lines="lines.length"
          :closure="closure"
          :can-close="canClose"
          :can-reopen="auth.can('DAY_REOPEN')"
          :closing="closing"
          :downloading="downloading"
          @download="download"
          @close="closeDay"
          @reopen="reopen"
        />
        <p v-if="overLimit && !readonly" class="text-sm text-error">{{ t('dayClose.overLimitHint') }}</p>
      </div>

      <PageSection :title="t('dayClose.recent')" icon="i-lucide-calendar-check">
        <EmptyState v-if="!view?.recent.length" :title="t('dayClose.noRecent')" icon="i-lucide-calendar" compact />
        <ul v-else class="divide-y divide-default">
          <li v-for="c in view.recent" :key="c.id">
            <button
              type="button"
              class="flex w-full items-center justify-between gap-2 px-1 py-2 text-left text-sm hover:bg-elevated/50"
              :class="c.date === date ? 'font-semibold text-primary' : ''"
              @click="date = c.date"
            >
              <span>
                <span class="block">{{ formatDate(c.date) }}</span>
                <span class="block text-xs text-muted">{{ personName(c.closedBy) }} · {{ t('dayClose.paymentsCount', { n: c.paymentsCount }) }}</span>
              </span>
              <MoneyText :value="c.total" />
            </button>
          </li>
        </ul>
      </PageSection>
    </div>
  </AppPage>
</template>
