<script setup lang="ts">
import type { BalanceReport, BalanceRow, MonthlyBalanceReport } from '~/types/lab'
import { formatQty } from '~/utils/quantity'

/**
 * Kirim–chiqim–qoldiq per item, laid out like the labs' workbooks: yearly (by month) or monthly (by day), with sums
 * from the receipt prices, the use per analysis for a month, and the matching Excel exports.
 */
const { t } = useI18n()
const api = useApi()
const { isoDate } = useDate()
const { formatAmount } = useMoney()
const { store, departmentOptions } = useLookupOptions()

type View = 'in' | 'out' | 'sum' | 'services'
const today = isoDate()
const thisYear = Number(today.slice(0, 4))
const thisMonth = Number(today.slice(5, 7))
const period = ref<'year' | 'month'>('year')
const year = ref(thisYear)
const month = ref(thisMonth)
const departmentId = ref<string | undefined>()
const view = ref<View>('in')
const report = ref<BalanceReport | MonthlyBalanceReport | null>(null)
const loading = ref(false)
const exporting = ref(false)
const years = computed(() => Array.from({ length: 6 }, (_, i) => ({ value: thisYear - i, label: String(thisYear - i) })))
const monthOptions = computed(() =>
  Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: t(`labControl.balance.monthNames.${i}`) })).filter((m) => year.value < thisYear || m.value <= thisMonth),
)
const periodItems = computed(() => [
  { value: 'year', label: t('labControl.balance.yearly') },
  { value: 'month', label: t('labControl.balance.monthly') },
])
const viewItems = computed(() => [
  { value: 'in', label: t('labControl.balance.viewIn') },
  { value: 'out', label: t('labControl.balance.viewOut') },
  { value: 'sum', label: t('labControl.balance.viewSum') },
  ...(period.value === 'month' ? [{ value: 'services', label: t('labControl.balance.viewServices') }] : []),
])
const monthly = computed(() => (report.value && 'days' in report.value ? report.value : null))
/** column headers: month names for a year, day numbers for a month */
const columns = computed(() => (monthly.value ? Array.from({ length: monthly.value.days }, (_, i) => String(i + 1)) : Array.from({ length: 12 }, (_, i) => t(`labControl.balance.months.${i}`))))
const openingLabel = computed(() => (monthly.value ? t('labControl.balance.openingDay', { day: monthly.value.dateFrom }) : t('labControl.balance.opening', { year: year.value - 1 })))
const closingLabel = computed(() => (monthly.value ? t('labControl.balance.closingDay', { day: monthly.value.dateTo }) : t('labControl.balance.closing', { year: year.value })))

async function load() {
  loading.value = true
  try {
    const params = { year: year.value, departmentId: departmentId.value }
    report.value =
      period.value === 'month'
        ? await api.get<MonthlyBalanceReport>('/lab-control/reagents/balance/monthly', { ...params, month: month.value })
        : await api.get<BalanceReport>('/lab-control/reagents/balance', params)
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  void store.loadDepartments().catch(() => undefined)
  void load()
})
watch(year, () => {
  if (year.value === thisYear && month.value > thisMonth) month.value = thisMonth
})
watch(period, () => {
  if (period.value === 'year' && view.value === 'services') view.value = 'in'
})
watch([year, month, period, departmentId], load)

async function exportXlsx() {
  exporting.value = true
  try {
    const params = { year: year.value, departmentId: departmentId.value }
    if (period.value === 'month') {
      await api.download('/lab-control/reagents/balance/monthly/export', { ...params, month: month.value }, `ombor-oylik-${year.value}-${String(month.value).padStart(2, '0')}.xlsx`)
    } else {
      await api.download('/lab-control/reagents/balance/export', params, `ombor-qoldiq-${year.value}.xlsx`)
    }
  } finally {
    exporting.value = false
  }
}
const q = (n: number) => (n ? formatQty(n) : '—')
const money = (n: number | null) => (n === null ? '—' : formatAmount(n))
const diff = (r: BalanceRow) => r.inventoryDiff + r.otherAdjust
const total = (k: keyof BalanceRow['sums']) => (report.value?.rows ?? []).reduce((a, r) => a + (r.sums[k] ?? 0), 0)
const unpriced = computed(() => (report.value?.rows ?? []).filter((r) => r.price === null).length)
</script>

<template>
  <PageSection :title="t('labControl.balance.title')" :description="t('labControl.balance.hint')" icon="i-lucide-sheet">
    <template #actions>
      <UTabs v-model="period" :items="periodItems" :content="false" size="xs" />
      <USelectMenu v-model="year" :items="years" value-key="value" size="sm" class="w-24" />
      <USelectMenu v-if="period === 'month'" v-model="month" :items="monthOptions" value-key="value" size="sm" class="w-32" />
      <USelectMenu v-model="departmentId" :items="departmentOptions" value-key="value" size="sm" class="w-48" :placeholder="t('labControl.balance.allDepartments')" />
      <UButton v-if="departmentId" size="sm" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('common.clear')" @click="departmentId = undefined" />
      <UTabs v-model="view" :items="viewItems" :content="false" size="xs" />
      <UButton size="sm" icon="i-lucide-download" :loading="exporting" :label="t('labControl.balance.export')" @click="exportXlsx" />
    </template>
    <div v-if="loading && !report" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-8" /></div>

    <!-- use per analysis (monthly) -->
    <template v-else-if="view === 'services' && monthly">
      <EmptyState v-if="!monthly.services.length" icon="i-lucide-flask-conical" :title="t('labControl.staff.empty')" compact />
      <div v-else class="overflow-x-auto">
        <table class="w-full text-xs">
          <thead class="text-left text-muted">
            <tr>
              <th class="py-2 pr-3">{{ t('labControl.balance.serviceReagent') }}</th>
              <th class="py-2 pr-2 text-right">{{ t('labControl.staff.perTest') }}</th>
              <th class="py-2 pr-2 text-right">{{ t('labControl.balance.mediumLiters') }}</th>
              <th class="py-2 pr-2 text-right">{{ t('labControl.balance.powder') }}</th>
              <th class="py-2 pr-2 text-right">{{ t('labControl.balance.testsControls') }}</th>
              <th class="py-2 text-right">{{ t('labControl.staff.used') }}</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="svc in monthly.services" :key="svc.service.id">
              <tr class="border-t border-default">
                <td class="py-1.5 pr-3 font-semibold text-highlighted">{{ svc.service.name }}</td>
                <td colspan="3" />
                <td class="py-1.5 pr-2 text-right tabular font-semibold">{{ svc.tests }} + {{ svc.controls }}</td>
                <td />
              </tr>
              <tr v-for="r in svc.reagents" :key="r.reagent.id">
                <td class="py-1 pr-3 pl-4"><span v-if="r.stage > 1" class="text-muted">{{ r.stage }}) </span>{{ r.reagent.name }} <span class="text-muted">· {{ r.reagent.unit }}</span></td>
                <td class="py-1 pr-2 text-right tabular">{{ formatQty(r.perTest, 6) }}</td>
                <td class="py-1 pr-2 text-right tabular">{{ r.mediumLiters === null ? '—' : formatQty(r.mediumLiters, 6) }}</td>
                <td class="py-1 pr-2 text-right tabular">{{ r.powderGramsPerLiter === null ? '—' : formatQty(r.powderGramsPerLiter) }}</td>
                <td class="py-1 pr-2 text-right tabular text-muted">{{ r.tests }} + {{ svc.controls }}</td>
                <td class="py-1 text-right tabular font-semibold">{{ formatQty(r.used, 6) }}</td>
              </tr>
            </template>
          </tbody>
        </table>
        <p class="mt-2 text-xs text-muted">{{ t('labControl.balance.servicesHint') }}</p>
      </div>
    </template>

    <EmptyState v-else-if="!report?.rows.length" icon="i-lucide-sheet" :title="t('labControl.usage.empty')" compact />

    <!-- sums (quantity and money) -->
    <div v-else-if="view === 'sum'" class="overflow-x-auto">
      <table class="w-full text-xs">
        <thead class="text-left text-muted">
          <tr>
            <th rowspan="2" class="sticky left-0 bg-default py-2 pr-3">{{ t('labControl.reagent') }}</th>
            <th rowspan="2" class="py-2 pr-2 text-right">{{ t('labControl.balance.price') }}</th>
            <th colspan="2" class="py-1 pr-2 text-center">{{ openingLabel }}</th>
            <th colspan="2" class="py-1 pr-2 text-center">{{ t('labControl.balance.totalIn') }}</th>
            <th colspan="2" class="py-1 pr-2 text-center">{{ t('labControl.balance.totalOut') }}</th>
            <th rowspan="2" class="py-2 pr-2 text-right">{{ t('labControl.usage.countDiff') }}</th>
            <th colspan="2" class="py-1 text-center">{{ closingLabel }}</th>
          </tr>
          <tr>
            <template v-for="i in 4" :key="i">
              <th class="pb-2 pr-2 text-right">{{ t('labControl.balance.qty') }}</th>
              <th class="pb-2 pr-2 text-right">{{ t('labControl.balance.sum') }}</th>
            </template>
          </tr>
        </thead>
        <tbody class="divide-y divide-default">
          <tr v-for="r in report.rows" :key="r.reagent.id">
            <td class="sticky left-0 bg-default py-1.5 pr-3">
              <p class="font-medium text-highlighted">{{ r.reagent.name }}</p>
              <p class="text-muted">{{ r.reagent.unit }}</p>
            </td>
            <td class="py-1.5 pr-2 text-right tabular">{{ money(r.price) }}</td>
            <td class="py-1.5 pr-2 text-right tabular">{{ formatQty(r.opening) }}</td>
            <td class="py-1.5 pr-2 text-right tabular">{{ money(r.sums.opening) }}</td>
            <td class="py-1.5 pr-2 text-right tabular">{{ q(r.receivedTotal) }}</td>
            <td class="py-1.5 pr-2 text-right tabular">{{ money(r.sums.received) }}</td>
            <td class="py-1.5 pr-2 text-right tabular">{{ q(r.usedTotal) }}</td>
            <td class="py-1.5 pr-2 text-right tabular">{{ money(r.sums.used) }}</td>
            <td class="py-1.5 pr-2 text-right tabular" :class="{ 'font-semibold text-error': diff(r) < 0 }">{{ q(diff(r)) }}</td>
            <td class="py-1.5 pr-2 text-right tabular font-semibold">{{ formatQty(r.closing) }}</td>
            <td class="py-1.5 text-right tabular font-semibold">{{ money(r.sums.closing) }}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="border-t-2 border-default font-semibold">
            <td class="sticky left-0 bg-default py-2 pr-3">{{ t('labControl.balance.total') }}</td>
            <td />
            <td />
            <td class="py-2 pr-2 text-right tabular">{{ formatAmount(total('opening')) }}</td>
            <td />
            <td class="py-2 pr-2 text-right tabular">{{ formatAmount(total('received')) }}</td>
            <td />
            <td class="py-2 pr-2 text-right tabular">{{ formatAmount(total('used')) }}</td>
            <td />
            <td />
            <td class="py-2 text-right tabular">{{ formatAmount(total('closing')) }}</td>
          </tr>
        </tfoot>
      </table>
      <p class="mt-2 text-xs text-muted">{{ unpriced ? t('labControl.balance.unpriced', { n: unpriced }) : t('labControl.balance.priceHint') }}</p>
    </div>

    <!-- kirim / chiqim by month or by day -->
    <div v-else class="overflow-x-auto">
      <table class="w-full text-xs">
        <thead class="text-left text-muted">
          <tr>
            <th class="sticky left-0 bg-default py-2 pr-3">{{ t('labControl.reagent') }}</th>
            <th v-if="view === 'in'" class="py-2 pr-2 text-right">{{ openingLabel }}</th>
            <th v-for="m in columns" :key="m" class="py-2 pr-2 text-right">{{ m }}</th>
            <th class="py-2 pr-2 text-right">{{ view === 'in' ? t('labControl.balance.totalIn') : t('labControl.balance.totalOut') }}</th>
            <template v-if="view === 'in'">
              <th class="py-2 pr-2 text-right">{{ t('labControl.balance.out') }}</th>
              <th class="py-2 pr-2 text-right">{{ t('labControl.usage.countDiff') }}</th>
              <th class="py-2 text-right">{{ closingLabel }}</th>
            </template>
            <template v-else>
              <th class="py-2 pr-2 text-right">{{ t('labControl.usage.normUsed') }}</th>
              <th class="py-2 pr-2 text-right">{{ t('labControl.balance.testsControls') }}</th>
            </template>
          </tr>
        </thead>
        <tbody class="divide-y divide-default">
          <tr v-for="r in report.rows" :key="r.reagent.id" :class="{ 'bg-error/5': diff(r) < 0 }">
            <td class="sticky left-0 bg-default py-1.5 pr-3">
              <p class="font-medium text-highlighted">{{ r.reagent.name }}</p>
              <p class="text-muted">{{ r.reagent.unit }}<span v-if="r.reagent.department"> · {{ r.reagent.department }}</span></p>
            </td>
            <td v-if="view === 'in'" class="py-1.5 pr-2 text-right tabular">{{ formatQty(r.opening) }}</td>
            <td v-for="(v, i) in view === 'in' ? r.received : r.used" :key="i" class="py-1.5 pr-2 text-right tabular">{{ q(v) }}</td>
            <td class="py-1.5 pr-2 text-right tabular font-semibold">{{ q(view === 'in' ? r.receivedTotal : r.usedTotal) }}</td>
            <template v-if="view === 'in'">
              <td class="py-1.5 pr-2 text-right tabular">{{ q(r.usedTotal) }}</td>
              <td class="py-1.5 pr-2 text-right tabular" :class="{ 'font-semibold text-error': diff(r) < 0 }">{{ q(diff(r)) }}</td>
              <td class="py-1.5 text-right tabular font-semibold">{{ formatQty(r.closing) }}</td>
            </template>
            <template v-else>
              <td class="py-1.5 pr-2 text-right tabular">{{ q(r.normUsed) }}</td>
              <td class="py-1.5 pr-2 text-right tabular">{{ r.tests || r.controls ? `${r.tests} + ${r.controls}` : '—' }}</td>
            </template>
          </tr>
        </tbody>
      </table>
    </div>
  </PageSection>
</template>
