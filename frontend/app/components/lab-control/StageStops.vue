<script setup lang="ts">
import type { StageStopList } from '~/types/lab'

/**
 * Where a result came out: for analyses split into stages, the lab marks the last stage done per test, so the
 * reagents of later stages are not deducted. A change after the day was deducted needs a reason, re-counts the day at
 * once and is reported to the security chat.
 */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { isoDate, formatDateTime } = useDate()

type Line = StageStopList['lines'][number]
const canMark = computed(() => auth.can('CONTROL_RUNS_ENTER'))
const day = ref(isoDate())
const serviceId = ref<string | undefined>()
const data = ref<StageStopList | null>(null)
const loading = ref(false)

async function load() {
  loading.value = true
  try {
    data.value = await api.get<StageStopList>('/lab-control/stage-stops', { day: day.value, serviceId: serviceId.value })
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch([day, serviceId], load)

const serviceItems = computed(() => (data.value?.services ?? []).map((s) => ({ value: s.id, label: s.name })))
const stagesOf = (id: string) => data.value?.services.find((s) => s.id === id)?.stages ?? []
const stageLabel = (l: Line, stage: number | null) => {
  if (stage === null && l.sentOut) return t('labControl.stages.sentOut')
  const all = stagesOf(l.service.id)
  if (stage === null || stage >= all.length) return t('labControl.stages.allDone')
  return `${stage}. ${all.find((x) => x.position === stage)?.name ?? ''}`
}

// ---- mark dialog ----
const editing = ref<Line | null>(null)
const form = reactive<{ stage: number; reason: string }>({ stage: 1, reason: '' })
const saving = ref(false)
const stageItems = computed(() => (editing.value ? stagesOf(editing.value.service.id).map((s) => ({ value: s.position, label: `${s.position}. ${s.name}` })) : []))
const needsReason = computed(() => !!editing.value?.stop)
function open(l: Line) {
  editing.value = l
  form.stage = l.stop?.stage ?? 1
  form.reason = ''
}
async function save() {
  const l = editing.value
  if (!l) return
  if (needsReason.value && form.reason.trim().length < 3) {
    toast.add({ title: t('labControl.stages.reasonRequired'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    data.value = await api.put<StageStopList>(`/lab-control/stage-stops/${l.id}`, { stage: form.stage, reason: form.reason.trim() || null })
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    editing.value = null
  } finally {
    saving.value = false
  }
}
async function clear() {
  const l = editing.value
  if (!l || form.reason.trim().length < 3) {
    toast.add({ title: t('labControl.stages.reasonRequired'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    data.value = await api.post<StageStopList>(`/lab-control/stage-stops/${l.id}/clear`, { reason: form.reason.trim() })
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    editing.value = null
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageSection :title="t('labControl.stages.marksTitle')" :description="t('labControl.stages.marksHint')" icon="i-lucide-list-ordered">
    <template #actions>
      <UInput v-model="day" type="date" :max="isoDate()" size="sm" class="w-40" />
      <USelectMenu v-model="serviceId" :items="serviceItems" value-key="value" size="sm" class="w-56" :placeholder="t('labControl.stages.allServices')" />
      <UButton v-if="serviceId" size="sm" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('common.clear')" @click="serviceId = undefined" />
    </template>
    <div v-if="loading && !data" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-8" /></div>
    <EmptyState v-else-if="!data?.services.length" icon="i-lucide-list-ordered" :title="t('labControl.stages.noStagedServices')" compact />
    <EmptyState v-else-if="!data.lines.length" icon="i-lucide-list-ordered" :title="t('labControl.stages.noTests')" compact />
    <div v-else class="overflow-x-auto">
      <table class="w-full text-sm">
        <thead class="text-left text-xs text-muted">
          <tr>
            <th class="py-2 pr-3">{{ t('labControl.stages.ticket') }}</th>
            <th class="py-2 pr-3">{{ t('labControl.stages.patient') }}</th>
            <th class="py-2 pr-3">{{ t('labControl.staff.service') }}</th>
            <th class="py-2 pr-3">{{ t('labControl.stages.resultAt') }}</th>
            <th class="py-2 pr-3">{{ t('labControl.stages.markedBy') }}</th>
            <th />
          </tr>
        </thead>
        <tbody class="divide-y divide-default">
          <tr v-for="l in data.lines" :key="l.id">
            <td class="py-1.5 pr-3 tabular">{{ l.ticketNumber }}<span v-if="l.quantity > 1" class="text-muted"> ×{{ l.quantity }}</span></td>
            <td class="py-1.5 pr-3">{{ l.patient }}</td>
            <td class="py-1.5 pr-3">{{ l.service.name }}</td>
            <td class="py-1.5 pr-3">
              <UBadge :color="l.sentOut || (l.stop && l.stop.stage < stagesOf(l.service.id).length) ? 'warning' : 'neutral'" variant="subtle" :label="stageLabel(l, l.stop?.stage ?? null)" />
              <p v-if="l.stop?.reason" class="mt-0.5 text-xs text-muted">{{ l.stop.reason }}</p>
            </td>
            <td class="py-1.5 pr-3 text-xs text-muted">
              <template v-if="l.stop">{{ l.stop.by ? `${l.stop.by.lastName} ${l.stop.by.firstName}` : '—' }} · {{ formatDateTime(l.stop.at) }}</template>
            </td>
            <td class="py-1.5 text-right">
              <UButton v-if="canMark" size="xs" color="neutral" variant="outline" icon="i-lucide-flag" :label="t('labControl.stages.mark')" @click="open(l)" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <UModal :open="!!editing" :title="t('labControl.stages.markTitle')" :description="editing ? `${editing.ticketNumber} · ${editing.service.name}` : ''" @update:open="(v) => !v && (editing = null)">
      <template #body>
        <div class="space-y-3">
          <UFormField :label="t('labControl.stages.resultAt')" required>
            <USelectMenu v-model="form.stage" :items="stageItems" value-key="value" class="w-full" />
          </UFormField>
          <UFormField :label="t('labControl.stages.reason')" :required="needsReason" :hint="needsReason ? undefined : t('reagents.optional')">
            <UTextarea v-model="form.reason" :rows="2" :maxlength="300" class="w-full" />
          </UFormField>
          <p class="text-xs text-muted">{{ t('labControl.stages.markNote') }}</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-between gap-2">
          <UButton v-if="editing?.stop" color="error" variant="ghost" icon="i-lucide-undo-2" :label="t('labControl.stages.clear')" :loading="saving" @click="clear" />
          <span v-else />
          <div class="flex gap-2">
            <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="editing = null" />
            <UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="save" />
          </div>
        </div>
      </template>
    </UModal>
  </PageSection>
</template>
