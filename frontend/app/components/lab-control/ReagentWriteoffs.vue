<script setup lang="ts">
import type { Reagent, ReagentLot } from '~/types/api'
import type { WriteoffReason, WriteoffStatus, WriteoffView } from '~/types/lab'
import { formatQty } from '~/utils/quantity'

/** Write-off requests (expired, broken…) and their approval by a second person. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { formatDateTime } = useDate()

const status = ref<WriteoffStatus | undefined>('PENDING')
const list = ref<WriteoffView[]>([])
const loading = ref(false)
const canRequest = computed(() => auth.can('REAGENTS_STOCK', 'REAGENTS_MANAGE'))
const canDecide = computed(() => auth.can('REAGENT_WRITEOFF_APPROVE'))
async function load() {
  loading.value = true
  try {
    list.value = await api.get<WriteoffView[]>('/lab-control/writeoffs', { status: status.value, limit: 50 })
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(status, load)

const reasons: WriteoffReason[] = ['EXPIRED', 'DAMAGED', 'SPILLED', 'CALIBRATION', 'OTHER']
const reasonItems = computed(() => reasons.map((r) => ({ value: r, label: t(`labControl.writeoff.reason.${r}`) })))
const statusItems = computed(() => [
  { value: 'PENDING', label: t('labControl.writeoff.status.PENDING') },
  { value: 'APPROVED', label: t('labControl.writeoff.status.APPROVED') },
  { value: 'REJECTED', label: t('labControl.writeoff.status.REJECTED') },
])

const open = ref(false)
const reagents = ref<Reagent[]>([])
const form = reactive<{ reagentId?: string; quantity: string; reason: WriteoffReason; note: string; lotId?: string }>({ reagentId: undefined, quantity: '', reason: 'EXPIRED', note: '', lotId: undefined })
const lots = ref<ReagentLot[]>([])
const lotItems = computed(() =>
  lots.value
    .filter((l) => l.remainingQty > 0)
    .map((l) => ({ value: l.id, label: `${l.lotNumber ?? t('reagents.lots.noNumber')} · ${l.expiresOn} · ${formatQty(l.remainingQty)}${l.level === 2 ? ` · ${t('reagents.lots.expired')}` : ''}` })),
)
watch(
  () => form.reagentId,
  async (id) => {
    form.lotId = undefined
    lots.value = id ? await api.get<ReagentLot[]>(`/reagents/${id}/lots`).catch(() => []) : []
  },
)
watch(
  () => form.lotId,
  (id) => {
    const lot = lots.value.find((l) => l.id === id)
    if (lot && !form.quantity) form.quantity = String(lot.remainingQty)
  },
)
const saving = ref(false)
const reagentItems = computed(() => reagents.value.map((r) => ({ value: r.id, label: `${r.name} — ${formatQty(r.quantity)} ${r.unit}` })))
async function openRequest() {
  reagents.value = await api.get<Reagent[]>('/reagents', { limit: 100, active: true, sortBy: 'name', sortOrder: 'ASC' })
  Object.assign(form, { reagentId: undefined, quantity: '', reason: 'EXPIRED', note: '', lotId: undefined })
  open.value = true
}
async function request() {
  if (!form.reagentId || !(Number(form.quantity) > 0)) {
    toast.add({ title: t('labControl.writeoff.fillIn'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    await api.post('/lab-control/writeoffs', { reagentId: form.reagentId, quantity: Number(form.quantity), reason: form.reason, note: form.note.trim() || null, lotId: form.lotId ?? null })
    toast.add({ title: t('labControl.writeoff.requested'), description: t('labControl.writeoff.needsApproval'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    status.value = 'PENDING'
    await load()
  } finally {
    saving.value = false
  }
}

const decideOpen = ref(false)
const deciding = ref<WriteoffView | null>(null)
const decision = ref<'approve' | 'reject'>('approve')
const decisionNote = ref('')
function openDecide(w: WriteoffView, d: 'approve' | 'reject') {
  deciding.value = w
  decision.value = d
  decisionNote.value = ''
  decideOpen.value = true
}
async function decide() {
  if (!deciding.value) return
  if (decision.value === 'reject' && !decisionNote.value.trim()) {
    toast.add({ title: t('labControl.writeoff.rejectReason'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    await api.post(`/lab-control/writeoffs/${deciding.value.id}/${decision.value}`, { note: decisionNote.value.trim() || null })
    decideOpen.value = false
    await load()
  } finally {
    saving.value = false
  }
}
const mine = (w: WriteoffView) => w.requestedBy?.id === auth.user?.id && !auth.isSuperAdmin
const statusColor = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'neutral' } as const
const userName = (u: { firstName: string; lastName: string } | null) => (u ? `${u.lastName} ${u.firstName}` : '—')
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <FilterSelect v-model="status" :items="statusItems" icon="i-lucide-filter" />
      <UButton v-if="canRequest" icon="i-lucide-trash-2" color="warning" :label="t('labControl.writeoff.new')" @click="openRequest" />
    </div>
    <PageSection>
      <div v-if="loading && !list.length" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-8" /></div>
      <EmptyState v-else-if="!list.length" icon="i-lucide-trash-2" :title="t('labControl.writeoff.empty')" compact />
      <ul v-else class="divide-y divide-default">
        <li v-for="w in list" :key="w.id" class="flex flex-wrap items-start justify-between gap-3 py-3">
          <div class="min-w-0">
            <p class="font-medium text-highlighted">
              {{ w.reagent.name }}: <span class="tabular">{{ formatQty(w.quantity) }} {{ w.reagent.unit }}</span>
              <UBadge :color="statusColor[w.status]" variant="subtle" class="ml-2" :label="t(`labControl.writeoff.status.${w.status}`)" />
            </p>
            <p class="text-sm">{{ t(`labControl.writeoff.reason.${w.reason}`) }}<span v-if="w.note">: {{ w.note }}</span></p>
            <p v-if="w.lot" class="text-xs text-muted">{{ t('reagents.lots.lot') }}: {{ w.lot.lotNumber ?? t('reagents.lots.noNumber') }} · {{ w.lot.expiresOn }}</p>
            <p class="text-xs text-muted">{{ t('labControl.writeoff.requestedBy', { name: userName(w.requestedBy), at: formatDateTime(w.requestedAt) }) }}</p>
            <p v-if="w.decidedAt" class="text-xs text-muted">
              {{ t('labControl.writeoff.decidedBy', { name: userName(w.decidedBy), at: formatDateTime(w.decidedAt) }) }}<span v-if="w.decisionNote">: {{ w.decisionNote }}</span>
            </p>
          </div>
          <div v-if="w.status === 'PENDING' && canDecide" class="flex gap-1">
            <UTooltip :text="mine(w) ? t('labControl.writeoff.notYourself') : ''">
              <UButton size="sm" icon="i-lucide-check" :disabled="mine(w)" :label="t('labControl.writeoff.approve')" @click="openDecide(w, 'approve')" />
            </UTooltip>
            <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-x" :disabled="mine(w)" :label="t('labControl.writeoff.reject')" @click="openDecide(w, 'reject')" />
          </div>
        </li>
      </ul>
    </PageSection>

    <UModal v-model:open="open" :title="t('labControl.writeoff.new')">
      <template #body>
        <div class="space-y-3">
          <UFormField :label="t('labControl.reagent')" required><USelectMenu v-model="form.reagentId" :items="reagentItems" value-key="value" class="w-full" /></UFormField>
          <UFormField v-if="lotItems.length" :label="t('reagents.lots.lot')" :hint="t('reagents.optional')">
            <USelectMenu v-model="form.lotId" :items="lotItems" value-key="value" class="w-full" :placeholder="t('reagents.lots.pick')" />
          </UFormField>
          <UFormField :label="t('labControl.writeoff.quantity')" required><UInput v-model="form.quantity" type="number" min="0" step="0.001" class="w-full" /></UFormField>
          <UFormField :label="t('labControl.writeoff.reasonLabel')" required><USelect v-model="form.reason" :items="reasonItems" class="w-full" /></UFormField>
          <UFormField :label="t('labControl.note')" :required="form.reason === 'OTHER'"><UTextarea v-model="form.note" :rows="2" :maxlength="500" class="w-full" /></UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-send" :loading="saving" :label="t('labControl.writeoff.send')" @click="request" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="decideOpen" :title="decision === 'approve' ? t('labControl.writeoff.approveTitle') : t('labControl.writeoff.rejectTitle')" :description="deciding ? `${deciding.reagent.name}: ${formatQty(deciding.quantity)} ${deciding.reagent.unit}` : ''">
      <template #body>
        <UFormField :label="decision === 'approve' ? t('labControl.note') : t('labControl.writeoff.rejectReason')" :required="decision === 'reject'">
          <UTextarea v-model="decisionNote" :rows="2" :maxlength="500" class="w-full" />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="decideOpen = false" />
          <UButton :color="decision === 'approve' ? 'primary' : 'error'" :loading="saving" :label="decision === 'approve' ? t('labControl.writeoff.approve') : t('labControl.writeoff.reject')" @click="decide" />
        </div>
      </template>
    </UModal>
  </div>
</template>
