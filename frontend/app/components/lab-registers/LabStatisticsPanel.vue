<script setup lang="ts">
import type { LabStatistics, StatisticsCell, StatisticsSection } from '~/types/registers'

/** Approved results of a year by month, with positive (or not conforming) ones. */
const { t } = useI18n()
const api = useApi()
const { isoDate } = useDate()

const SECTIONS: StatisticsSection[] = ['TESTS', 'ORGANISMS', 'SITE_SAMPLES', 'SITE_TESTS']
const thisYear = Number(isoDate().slice(0, 4))
const years = Array.from({ length: 5 }, (_, i) => ({ value: thisYear - i, label: String(thisYear - i) }))
const year = ref(thisYear)
const data = ref<LabStatistics | null>(null)
let request = 0
async function load() {
  const current = ++request
  const res = await api.get<LabStatistics>('/lab-journals/statistics', { year: year.value })
  if (current === request) data.value = res
}
onMounted(load)
watch(year, load)
const sections = computed(() => SECTIONS.map((key) => ({ key, rows: data.value?.rows.filter((r) => r.section === key) ?? [] })).filter((s) => s.rows.length))

const exporting = ref(false)
async function exportXlsx() {
  exporting.value = true
  try {
    await api.download('/lab-journals/statistics/export', { year: year.value }, `laboratoriya-hisobot-${year.value}.xlsx`)
  } finally {
    exporting.value = false
  }
}
const text = (c: StatisticsCell) => (c.count ? String(c.count) : '')
</script>

<template>
  <PageSection :title="t('registers.tabs.statistics')" :description="t('registers.statistics.hint')" icon="i-lucide-chart-column">
    <template #actions>
      <USelect v-model="year" :items="years" size="sm" class="w-24" />
      <UButton size="sm" icon="i-lucide-download" :loading="exporting" label="Excel" @click="exportXlsx" />
    </template>
    <div v-if="!data" class="space-y-2"><USkeleton v-for="i in 5" :key="i" class="h-8" /></div>
    <EmptyState v-else-if="!sections.length" icon="i-lucide-chart-column" :title="t('registers.statistics.empty')" compact />
    <div v-else class="space-y-6">
      <section v-for="s in sections" :key="s.key">
        <h3 class="mb-1 text-sm font-semibold">{{ t(`registers.statistics.section.${s.key}`) }}</h3>
        <div class="overflow-x-auto">
          <table class="w-full text-xs">
            <thead class="text-muted">
              <tr>
                <th class="py-1.5 pr-3 text-left font-medium">{{ t('registers.statistics.name') }}</th>
                <th v-for="m in 12" :key="m" class="px-1.5 text-right font-medium">{{ t(`labControl.balance.months.${m - 1}`) }}</th>
                <th class="pl-2 text-right font-medium">{{ t('common.total') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-default">
              <tr v-for="r in s.rows" :key="r.name">
                <td class="py-1.5 pr-3">{{ s.key === 'SITE_SAMPLES' ? t(`laboratory.acts.kinds.${r.name}`) : r.name }}</td>
                <td v-for="(c, i) in [...r.months, r.total]" :key="i" class="tabular px-1.5 text-right whitespace-nowrap" :class="{ 'font-semibold': i === 12 }">
                  {{ text(c) }}<span v-if="c.positive" class="text-error"> / {{ c.positive }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <p class="text-xs text-muted">{{ t('registers.statistics.legend') }}</p>
    </div>
  </PageSection>
</template>
