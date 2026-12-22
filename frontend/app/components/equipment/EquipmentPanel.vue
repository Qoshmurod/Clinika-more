<script setup lang="ts">
import type { DueLevel, EquipmentView } from '~/types/lab'

/** Device register with verification / service due dates (yellow = soon, red = overdue). */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const { formatDate } = useDate()

const due = ref<string | undefined>()
const items = ref<EquipmentView[]>([])
const summary = ref<{ total: number; soon: number; overdue: number; repair: number } | null>(null)
const loading = ref(false)
const canManage = computed(() => auth.can('EQUIPMENT_MANAGE'))
async function load() {
  loading.value = true
  try {
    const [list, sum] = await Promise.all([api.get<EquipmentView[]>('/equipment', { due: due.value, limit: 100 }), api.get<typeof summary.value>('/equipment/summary')])
    items.value = list
    summary.value = sum
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(due, load)
const formOpen = ref(false)
const logOpen = ref(false)
const target = ref<EquipmentView | null>(null)
function edit(x: EquipmentView | null) {
  target.value = x
  formOpen.value = true
}
function log(x: EquipmentView) {
  target.value = x
  logOpen.value = true
}
const dueClass = (l: DueLevel) => (l === 2 ? 'text-error font-semibold' : l === 1 ? 'text-warning font-semibold' : '')
const dueItems = computed(() => [
  { value: 'soon', label: t('equipment.due.soon') },
  { value: 'overdue', label: t('equipment.due.overdue') },
  { value: 'any', label: t('equipment.due.any') },
])
const statusColor = { ACTIVE: 'success', REPAIR: 'warning', DECOMMISSIONED: 'neutral' } as const
</script>

<template>
  <div class="space-y-4">
    <div class="grid gap-3 sm:grid-cols-4">
      <StatCard :label="t('equipment.summary.total')" :value="summary?.total ?? '—'" icon="i-lucide-microscope" :loading="!summary" />
      <button type="button" class="text-left" @click="due = due === 'soon' ? undefined : 'soon'">
        <StatCard :label="t('equipment.summary.soon')" :value="summary?.soon ?? '—'" icon="i-lucide-calendar-clock" color="warning" :loading="!summary" />
      </button>
      <button type="button" class="text-left" @click="due = due === 'overdue' ? undefined : 'overdue'">
        <StatCard :label="t('equipment.summary.overdue')" :value="summary?.overdue ?? '—'" icon="i-lucide-calendar-x" color="error" :loading="!summary" />
      </button>
      <StatCard :label="t('equipment.summary.repair')" :value="summary?.repair ?? '—'" icon="i-lucide-wrench" color="neutral" :loading="!summary" />
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <FilterSelect v-model="due" :items="dueItems" icon="i-lucide-calendar" />
      <div class="flex-1" />
      <UButton v-if="canManage" icon="i-lucide-plus" :label="t('equipment.create')" @click="edit(null)" />
    </div>
    <PageSection>
      <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-10" /></div>
      <EmptyState v-else-if="!items.length" icon="i-lucide-microscope" :title="t('equipment.empty')" compact />
      <div v-else class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="text-left text-xs text-muted">
            <tr>
              <th class="py-2 pr-3">{{ t('equipment.name') }}</th>
              <th class="py-2 pr-3">{{ t('equipment.nextVerificationOn') }}</th>
              <th class="py-2 pr-3">{{ t('equipment.nextServiceOn') }}</th>
              <th class="py-2 pr-3">{{ t('common.status') }}</th>
              <th class="py-2" />
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="x in items" :key="x.id">
              <td class="py-2 pr-3">
                <p class="font-medium text-highlighted">{{ x.name }}</p>
                <p class="text-xs text-muted">{{ [x.model, x.serialNumber && `SN ${x.serialNumber}`, x.inventoryNumber && `inv. ${x.inventoryNumber}`, x.department?.name].filter(Boolean).join(' · ') }}</p>
              </td>
              <td class="py-2 pr-3 tabular" :class="dueClass(x.verificationLevel)">{{ x.nextVerificationOn ? formatDate(x.nextVerificationOn) : '—' }}</td>
              <td class="py-2 pr-3 tabular" :class="dueClass(x.serviceLevel)">{{ x.nextServiceOn ? formatDate(x.nextServiceOn) : '—' }}</td>
              <td class="py-2 pr-3"><UBadge :color="statusColor[x.status]" variant="subtle" :label="t(`equipment.status.${x.status}`)" /></td>
              <td class="py-2 text-right">
                <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-history" :label="t('equipment.log')" @click="log(x)" />
                <UButton v-if="canManage" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="t('common.edit')" @click="edit(x)" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </PageSection>
    <EquipmentModal v-model:open="formOpen" :item="target" @saved="load" />
    <EquipmentLog v-model:open="logOpen" :item="target" @changed="load" />
  </div>
</template>
