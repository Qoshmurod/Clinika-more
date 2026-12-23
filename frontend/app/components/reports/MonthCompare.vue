<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { CompareRow, MonthComparison } from '~/types/api'
import { ApiError } from '~/utils/api-error'

/** Reports tab: departments and doctors of a month against the previous month. */
const { t, locale } = useI18n()
const api = useApi()
const charts = useReportCharts()
const { format } = useMoney()
const { formatDate, isoDate } = useDate()

const thisMonth = isoDate().slice(0, 7)
const month = ref<string>(thisMonth)
const loading = ref(false)
const error = ref<ApiError | null>(null)
const data = ref<MonthComparison | null>(null)

async function load() {
  const m = String(month.value ?? '').trim()
  if (!/^\d{4}-\d{2}$/.test(m)) return
  loading.value = true
  error.value = null
  try {
    data.value = await api.get<MonthComparison>('/reports/month-compare', { month: m })
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  } finally {
    loading.value = false
  }
}
watch(month, () => void load())
onMounted(() => void load())

function shiftMonth(by: number) {
  if (!/^\d{4}-\d{2}$/.test(String(month.value ?? ''))) {
    month.value = thisMonth
    return
  }
  const [y = 0, m = 1] = String(month.value).split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  const next = d.toISOString().slice(0, 7)
  if (next <= thisMonth) month.value = next
}

const range = (r: { dateFrom: string; dateTo: string }) => `${formatDate(r.dateFrom)} – ${formatDate(r.dateTo)}`
const monthName = (m: string) => {
  // Browsers ship no Uzbek month names and print "2026 M12"
  if (locale.value.startsWith('uz')) return `${t(`labControl.balance.months.${Number(m.slice(5, 7)) - 1}`)} ${m.slice(0, 4)}`
  try {
    return new Intl.DateTimeFormat(locale.value, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`))
  } catch {
    return m
  }
}
// same number format as ChangeBadge (decimal comma outside English)
const pct = (c: number | null) =>
  c === null
    ? '—'
    : `${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c).toLocaleString(locale.value === 'en' ? 'en-US' : 'ru-RU', { maximumFractionDigits: 1 })}%`

const totals = computed(() => data.value?.totals)
const prevHint = (prev: string, change: number | null) => t('reports.compare.prevHint', { value: prev, change: pct(change) })

const depOption = computed(() =>
  charts.compareBar(
    (data.value?.departments ?? []).map((d) => ({ name: d.name, current: d.current.amount, previous: d.previous.amount })),
    data.value ? monthName(data.value.month) : '',
    data.value ? monthName(data.value.previousMonth) : '',
  ),
)

const columns = (nameHeader: string, patientsHeader: string): TableColumn<CompareRow>[] => [
  { accessorKey: 'name', header: nameHeader },
  { id: 'amount', header: t('reports.compare.amountNow') },
  { id: 'amountPrev', header: t('reports.compare.amountPrev') },
  { id: 'amountChange', header: t('reports.compare.change') },
  { id: 'services', header: t('reports.servicesCount') },
  { id: 'patients', header: patientsHeader },
]
const depColumns = computed(() => columns(t('departments.name'), t('reports.patients')))
const docColumns = computed(() => columns(t('queues.doctor'), t('reports.patientsServed')))
</script>

<template>
  <div class="space-y-6">
    <UCard :ui="{ body: 'p-4' }">
      <div class="flex flex-wrap items-end gap-3">
        <UFormField :label="t('reports.compare.month')">
          <UFieldGroup>
            <UButton color="neutral" variant="outline" icon="i-lucide-chevron-left" :aria-label="t('reports.compare.prevMonth')" @click="shiftMonth(-1)" />
            <UInput v-model="month" type="month" :max="thisMonth" />
            <UButton color="neutral" variant="outline" icon="i-lucide-chevron-right" :aria-label="t('reports.compare.nextMonth')" :disabled="month >= thisMonth" @click="shiftMonth(1)" />
          </UFieldGroup>
        </UFormField>
        <p v-if="data" class="pb-2 text-sm text-muted">
          {{ t('reports.compare.windows', { current: range(data.current), previous: range(data.previous) }) }}
        </p>
      </div>
      <UAlert
        v-if="data?.partial"
        class="mt-3"
        color="info"
        variant="subtle"
        icon="i-lucide-info"
        :description="t('reports.compare.partial', { day: Number(data.current.dateTo.slice(8, 10)) })"
      />
    </UCard>

    <ErrorState v-if="error" :error="error" @retry="load" />

    <template v-else>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          :label="t('reports.totalRevenue')"
          :value="format(totals?.current.amount ?? 0)"
          icon="i-lucide-wallet"
          color="success"
          :hint="totals ? prevHint(format(totals.previous.amount), totals.amountChange) : undefined"
          :loading="loading"
        />
        <StatCard
          :label="t('reports.servicesCount')"
          :value="totals?.current.servicesCount ?? 0"
          icon="i-lucide-clipboard-check"
          :hint="totals ? prevHint(String(totals.previous.servicesCount), totals.servicesChange) : undefined"
          :loading="loading"
        />
        <StatCard
          :label="t('reports.patients')"
          :value="totals?.current.patients ?? 0"
          icon="i-lucide-users"
          color="info"
          :hint="totals ? prevHint(String(totals.previous.patients), totals.patientsChange) : undefined"
          :loading="loading"
        />
      </div>

      <ChartCard :title="t('reports.compare.departmentsChart')" :option="depOption" :loading="loading" :empty="!data?.departments.length" height="380px" />

      <PageSection :title="t('reports.tabs.departments')">
        <DataTable :data="data?.departments ?? []" :columns="depColumns" :loading="loading" :paginate="false">
          <template #amount-cell="{ row }"><MoneyText :value="row.original.current.amount" class="font-medium" /></template>
          <template #amountPrev-cell="{ row }"><MoneyText :value="row.original.previous.amount" class="text-muted" /></template>
          <template #amountChange-cell="{ row }"><ChangeBadge :change="row.original.amountChange" :current="row.original.current.amount" /></template>
          <template #services-cell="{ row }">
            <span class="tabular">{{ row.original.current.servicesCount }}</span>
            <span class="text-xs text-dimmed tabular"> / {{ row.original.previous.servicesCount }}</span>
          </template>
          <template #patients-cell="{ row }">
            <span class="tabular">{{ row.original.current.patients }}</span>
            <span class="text-xs text-dimmed tabular"> / {{ row.original.previous.patients }}</span>
          </template>
        </DataTable>
      </PageSection>

      <PageSection :title="t('reports.tabs.doctors')">
        <DataTable :data="data?.doctors ?? []" :columns="docColumns" :loading="loading" :paginate="false">
          <template #name-cell="{ row }">
            <div class="min-w-0">
              <p class="truncate font-medium text-highlighted">{{ row.original.name }}</p>
              <p v-if="row.original.specialty" class="truncate text-xs text-muted">{{ row.original.specialty }}</p>
            </div>
          </template>
          <template #amount-cell="{ row }"><MoneyText :value="row.original.current.amount" class="font-medium" /></template>
          <template #amountPrev-cell="{ row }"><MoneyText :value="row.original.previous.amount" class="text-muted" /></template>
          <template #amountChange-cell="{ row }"><ChangeBadge :change="row.original.amountChange" :current="row.original.current.amount" /></template>
          <template #services-cell="{ row }">
            <span class="tabular">{{ row.original.current.servicesCount }}</span>
            <span class="text-xs text-dimmed tabular"> / {{ row.original.previous.servicesCount }}</span>
          </template>
          <template #patients-cell="{ row }">
            <span class="tabular">{{ row.original.current.patients }}</span>
            <span class="text-xs text-dimmed tabular"> / {{ row.original.previous.patients }}</span>
          </template>
        </DataTable>
      </PageSection>

      <p class="text-xs text-dimmed">{{ t('reports.compare.note') }}</p>
    </template>
  </div>
</template>
