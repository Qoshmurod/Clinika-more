<script setup lang="ts">
import type { StaffUsageReport, StaffUsageRow } from '~/types/lab'
import { formatQty } from '~/utils/quantity'

/** Per staff member: analyses and control runs per service × current norm, like the staff sheets of the workbooks. */
const { t } = useI18n()
const api = useApi()
const { isoDate, startOfMonth } = useDate()
const { store, departmentOptions } = useLookupOptions()

const range = reactive({ dateFrom: startOfMonth(), dateTo: isoDate() })
const departmentId = ref<string | undefined>()
const report = ref<StaffUsageReport | null>(null)
const loading = ref(false)
const exporting = ref(false)
const openRows = ref(new Set<string>())

async function load() {
  loading.value = true
  try {
    report.value = await api.get<StaffUsageReport>('/lab-control/reagents/staff-usage', { ...range, departmentId: departmentId.value })
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  void store.loadDepartments().catch(() => undefined)
  void load()
})
watch([range, departmentId], load)

async function exportXlsx() {
  exporting.value = true
  try {
    await api.download('/lab-control/reagents/staff-usage/export', { ...range, departmentId: departmentId.value }, `xodim-sarf-${range.dateFrom}_${range.dateTo}.xlsx`)
  } finally {
    exporting.value = false
  }
}
const key = (p: StaffUsageRow) => p.user?.id ?? 'none'
const name = (p: StaffUsageRow) => (p.user ? `${p.user.lastName} ${p.user.firstName}` : t('labControl.staff.unassigned'))
function toggle(p: StaffUsageRow) {
  const k = key(p)
  if (openRows.value.has(k)) openRows.value.delete(k)
  else openRows.value.add(k)
}
</script>

<template>
  <PageSection :title="t('labControl.staff.title')" :description="t('labControl.staff.hint')" icon="i-lucide-users">
    <template #actions>
      <UInput v-model="range.dateFrom" type="date" size="sm" />
      <UInput v-model="range.dateTo" type="date" size="sm" />
      <USelectMenu v-model="departmentId" :items="departmentOptions" value-key="value" size="sm" class="w-48" :placeholder="t('labControl.balance.allDepartments')" />
      <UButton v-if="departmentId" size="sm" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('common.clear')" @click="departmentId = undefined" />
      <UButton size="sm" icon="i-lucide-download" :loading="exporting" :label="t('labControl.balance.export')" @click="exportXlsx" />
    </template>
    <div v-if="loading && !report" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-8" /></div>
    <EmptyState v-else-if="!report?.staff.length" icon="i-lucide-users" :title="t('labControl.staff.empty')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="p in report.staff" :key="key(p)" class="py-2">
        <button type="button" class="flex w-full items-center justify-between gap-3 text-left" :aria-expanded="openRows.has(key(p))" @click="toggle(p)">
          <span class="flex items-center gap-2">
            <UIcon :name="openRows.has(key(p)) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="text-muted" />
            <span class="font-medium" :class="p.user ? 'text-highlighted' : 'text-muted italic'">{{ name(p) }}</span>
          </span>
          <span class="text-sm text-muted tabular">
            {{ t('labControl.usage.tests', { n: p.tests }) }}<span v-if="p.controls"> + {{ t('labControl.usage.controls', { n: p.controls }) }}</span>
          </span>
        </button>
        <div v-if="openRows.has(key(p))" class="mt-2 grid gap-4 pl-6 lg:grid-cols-[2fr_1fr]">
          <div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead class="text-left text-muted">
                <tr>
                  <th class="py-1 pr-2">{{ t('labControl.staff.service') }}</th>
                  <th class="py-1 pr-2">{{ t('labControl.reagent') }}</th>
                  <th class="py-1 pr-2 text-right">{{ t('labControl.staff.perTest') }}</th>
                  <th class="py-1 pr-2 text-right">{{ t('labControl.staff.count') }}</th>
                  <th class="py-1 text-right">{{ t('labControl.staff.used') }}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <template v-for="s in p.services" :key="s.service.id">
                  <tr v-if="!s.reagents.length">
                    <td class="py-1 pr-2">{{ s.service.name }}</td>
                    <td class="py-1 pr-2 text-muted">—</td>
                    <td />
                    <td class="py-1 pr-2 text-right tabular">{{ s.tests }}<span v-if="s.controls"> + {{ s.controls }}</span></td>
                    <td />
                  </tr>
                  <tr v-for="(r, i) in s.reagents" :key="r.reagent.id">
                    <td class="py-1 pr-2">{{ i === 0 ? s.service.name : '' }}</td>
                    <td class="py-1 pr-2"><span v-if="r.stage > 1" class="text-muted">{{ r.stage }}) </span>{{ r.reagent.name }}</td>
                    <td class="py-1 pr-2 text-right tabular">{{ r.perTest }} {{ r.reagent.unit }}</td>
                    <td class="py-1 pr-2 text-right tabular">{{ r.tests }}<span v-if="s.controls"> + {{ s.controls }}</span></td>
                    <td class="py-1 text-right tabular font-semibold">{{ formatQty(r.used, 6) }}</td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
          <div>
            <p class="mb-1 text-xs font-semibold text-muted">{{ t('labControl.staff.totals') }}</p>
            <ul class="space-y-0.5 text-xs">
              <li v-for="tt in p.totals" :key="tt.reagent.id" class="flex justify-between gap-2">
                <span>{{ tt.reagent.name }}</span><span class="tabular font-semibold">{{ formatQty(tt.used, 6) }} {{ tt.reagent.unit }}</span>
              </li>
            </ul>
          </div>
        </div>
      </li>
    </ul>
    <p class="mt-3 text-xs text-muted">{{ t('labControl.staff.footnote') }}</p>
  </PageSection>
</template>
