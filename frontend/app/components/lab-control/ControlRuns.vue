<script setup lang="ts">
import type { ControlRunView, ReagentNormView } from '~/types/lab'
import { formatQty } from '~/utils/quantity'

/**
 * Control runs (nazorat): kit controls, calibrators and QC samples use reagent like patient tests, so the daily norm
 * deduction counts them. Only services with norms can take control runs. A run for a past, already deducted day is
 * deducted at once and reported to the security chat.
 */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { isoDate, startOfMonth, formatDateTime } = useDate()

const canEnter = computed(() => auth.can('CONTROL_RUNS_ENTER'))
const range = reactive({ dateFrom: startOfMonth(), dateTo: isoDate() })
const list = ref<ControlRunView[]>([])
const norms = ref<ReagentNormView[]>([])
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    const [runs, n] = await Promise.all([api.get<ControlRunView[]>('/lab-control/control-runs', { ...range, limit: 100 }), norms.value.length ? Promise.resolve(norms.value) : api.get<ReagentNormView[]>('/lab-control/norms')])
    list.value = runs
    norms.value = n
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(range, load)

/** Services that have norms: a control run of any other service would change nothing. */
const serviceItems = computed(() => {
  const map = new Map<string, string>()
  for (const n of norms.value) map.set(n.service.id, `${n.service.name} (${n.service.code})`)
  return [...map.entries()].map(([value, label]) => ({ value, label }))
})
const normsOf = (serviceId?: string) => norms.value.filter((n) => n.service.id === serviceId)

const form = reactive<{ day: string; serviceId?: string; runs: string; note: string }>({ day: isoDate(), serviceId: undefined, runs: '', note: '' })
const saving = ref(false)
const isPast = computed(() => form.day < isoDate())
async function save() {
  const runs = Number(form.runs)
  if (!form.serviceId || !Number.isInteger(runs) || runs < 1) {
    toast.add({ title: t('labControl.controls.fillIn'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    const res = await api.post<ControlRunView>('/lab-control/control-runs', { day: form.day, serviceId: form.serviceId, runs, note: form.note.trim() || null })
    toast.add({
      title: t('labControl.controls.saved'),
      description: res.lateExtra != null ? t('labControl.controls.lateDeducted') : undefined,
      color: res.lateExtra != null ? 'warning' : 'success',
      icon: 'i-lucide-check',
    })
    Object.assign(form, { runs: '', note: '' })
    await load()
  } finally {
    saving.value = false
  }
}

const cancelOpen = ref(false)
const cancelling = ref<ControlRunView | null>(null)
const cancelReason = ref('')
function openCancel(c: ControlRunView) {
  cancelling.value = c
  cancelReason.value = ''
  cancelOpen.value = true
}
async function cancel() {
  if (!cancelling.value) return
  if (cancelReason.value.trim().length < 3) {
    toast.add({ title: t('labControl.controls.reasonRequired'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    await api.post(`/lab-control/control-runs/${cancelling.value.id}/cancel`, { reason: cancelReason.value.trim() })
    cancelOpen.value = false
    await load()
  } finally {
    saving.value = false
  }
}
const mine = (c: ControlRunView) => c.createdBy?.id === auth.user?.id || auth.isSuperAdmin
const userName = (u: { firstName: string; lastName: string } | null) => (u ? `${u.lastName} ${u.firstName}` : '—')
const total = computed(() => list.value.filter((c) => !c.cancelledAt).reduce((s, c) => s + c.runs, 0))
</script>

<template>
  <div class="space-y-4">
    <PageSection v-if="canEnter" :title="t('labControl.controls.enter')" :description="t('labControl.controls.hint')" icon="i-lucide-test-tubes">
      <EmptyState v-if="!serviceItems.length && !loading" icon="i-lucide-ruler" :title="t('labControl.controls.noNorms')" compact />
      <div v-else class="grid gap-3 sm:grid-cols-[10rem_1fr_8rem]">
        <UFormField :label="t('labControl.counts.day')" required><UInput v-model="form.day" type="date" :max="isoDate()" class="w-full" /></UFormField>
        <UFormField :label="t('labControl.norms.service')" required><USelectMenu v-model="form.serviceId" :items="serviceItems" value-key="value" class="w-full" /></UFormField>
        <UFormField :label="t('labControl.controls.runs')" required><UInput v-model="form.runs" type="number" min="1" max="10000" step="1" class="w-full" /></UFormField>
        <UFormField :label="t('labControl.note')" class="sm:col-span-3"><UInput v-model="form.note" maxlength="500" class="w-full" /></UFormField>
        <p v-if="form.serviceId" class="text-xs text-muted sm:col-span-3">
          {{ t('labControl.controls.uses') }}: {{ normsOf(form.serviceId).map((n) => `${n.reagent.name} ${formatQty(n.amount)} ${n.reagent.unit}`).join(' · ') }}
        </p>
        <UAlert v-if="isPast" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :description="t('labControl.controls.pastWarning')" class="sm:col-span-3" />
        <div class="flex justify-end sm:col-span-3">
          <UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="save" />
        </div>
      </div>
    </PageSection>

    <PageSection :title="t('labControl.controls.history')" :description="t('labControl.controls.total', { n: total })" icon="i-lucide-list">
      <template #actions>
        <UInput v-model="range.dateFrom" type="date" size="sm" />
        <UInput v-model="range.dateTo" type="date" size="sm" />
      </template>
      <div v-if="loading && !list.length" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-8" /></div>
      <EmptyState v-else-if="!list.length" icon="i-lucide-test-tubes" :title="t('labControl.controls.empty')" compact />
      <ul v-else class="divide-y divide-default">
        <li v-for="c in list" :key="c.id" class="flex flex-wrap items-start justify-between gap-3 py-2" :class="{ 'opacity-60': c.cancelledAt }">
          <div class="min-w-0">
            <p class="font-medium text-highlighted">
              {{ c.day }} · {{ c.service.name }}: <span class="tabular">{{ c.runs }}</span>
              <UBadge v-if="c.cancelledAt" color="neutral" variant="subtle" class="ml-2" :label="t('labControl.controls.cancelled')" />
            </p>
            <p v-if="c.note" class="text-sm">{{ c.note }}</p>
            <p class="text-xs text-muted">{{ t('labControl.writeoff.requestedBy', { name: userName(c.createdBy), at: formatDateTime(c.createdAt) }) }}</p>
            <p v-if="c.cancelledAt" class="text-xs text-muted">{{ t('labControl.controls.cancelledBy', { name: userName(c.cancelledBy), at: formatDateTime(c.cancelledAt) }) }}: {{ c.cancelReason }}</p>
          </div>
          <UButton v-if="!c.cancelledAt && canEnter && mine(c) && c.day === isoDate()" size="xs" color="neutral" variant="ghost" icon="i-lucide-undo-2" :label="t('labControl.inventory.cancel')" @click="openCancel(c)" />
        </li>
      </ul>
    </PageSection>

    <UModal v-model:open="cancelOpen" :title="t('labControl.controls.cancelTitle')">
      <template #body>
        <div class="space-y-3">
          <p class="text-sm text-muted">{{ t('labControl.controls.cancelHint') }}</p>
          <UFormField :label="t('labControl.counts.reason')" required><UTextarea v-model="cancelReason" :rows="2" maxlength="500" class="w-full" /></UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="cancelOpen = false" />
          <UButton color="error" :loading="saving" :label="t('labControl.inventory.cancel')" @click="cancel" />
        </div>
      </template>
    </UModal>
  </div>
</template>
