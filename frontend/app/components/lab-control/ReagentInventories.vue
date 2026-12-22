<script setup lang="ts">
import type { Reagent } from '~/types/api'
import type { InventoryView } from '~/types/lab'
import { formatQty } from '~/utils/quantity'

/** Two-person stock count: one person enters the counted amounts, another confirms (then the stock is corrected). */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDateTime } = useDate()

const list = ref<InventoryView[]>([])
const loading = ref(false)
const canCount = computed(() => auth.can('INVENTORY_COUNT'))
async function load() {
  loading.value = true
  try {
    list.value = await api.get<InventoryView[]>('/lab-control/inventories', { limit: 50 })
  } finally {
    loading.value = false
  }
}
onMounted(load)

const open = ref(false)
const editing = ref<InventoryView | null>(null)
const reagents = ref<Reagent[]>([])
const counted = reactive<Record<string, string>>({})
const note = ref('')
const saving = ref(false)
async function openCount(inv?: InventoryView) {
  reagents.value = await api.get<Reagent[]>('/reagents', { limit: 100, active: true, sortBy: 'name', sortOrder: 'ASC' })
  editing.value = inv ?? null
  for (const k of Object.keys(counted)) delete counted[k]
  for (const l of inv?.lines ?? []) counted[l.reagentId] = String(l.counted)
  note.value = inv?.note ?? ''
  open.value = true
}
async function save() {
  const lines = Object.entries(counted)
    .filter(([, v]) => String(v).trim() !== '')
    .map(([reagentId, v]) => ({ reagentId, counted: Number(v) }))
  if (!lines.length || lines.some((l) => !(l.counted >= 0))) {
    toast.add({ title: t('labControl.inventory.nothingCounted'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    if (editing.value) await api.put(`/lab-control/inventories/${editing.value.id}`, { lines, note: note.value.trim() || null })
    else await api.post('/lab-control/inventories', { lines, note: note.value.trim() || null })
    toast.add({ title: t('labControl.inventory.saved'), description: t('labControl.inventory.needsSecond'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    await load()
  } finally {
    saving.value = false
  }
}
async function confirmCount(inv: InventoryView) {
  const r = await confirm({ title: t('labControl.inventory.confirmTitle'), description: t('labControl.inventory.confirmText', { n: inv.totals.shortageLines + inv.totals.surplusLines }), confirmLabel: t('common.confirm') })
  if (!r.confirmed) return
  await api.post(`/lab-control/inventories/${inv.id}/confirm`)
  toast.add({ title: t('labControl.inventory.confirmed'), color: 'success', icon: 'i-lucide-check' })
  await load()
}
async function cancelCount(inv: InventoryView) {
  const r = await confirm({ title: t('labControl.inventory.cancelTitle'), confirmLabel: t('labControl.inventory.cancel'), color: 'error' })
  if (!r.confirmed) return
  await api.post(`/lab-control/inventories/${inv.id}/cancel`)
  await load()
}
const mine = (inv: InventoryView) => inv.countedBy?.id === auth.user?.id
const statusColor = { DRAFT: 'warning', CONFIRMED: 'success', CANCELLED: 'neutral' } as const
const userName = (u: { firstName: string; lastName: string } | null) => (u ? `${u.lastName} ${u.firstName}` : '—')
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm text-muted">{{ t('labControl.inventory.hint') }}</p>
      <UButton v-if="canCount" icon="i-lucide-clipboard-list" :label="t('labControl.inventory.new')" @click="openCount()" />
    </div>
    <div v-if="loading && !list.length" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-16" /></div>
    <EmptyState v-else-if="!list.length" icon="i-lucide-clipboard-list" :title="t('labControl.inventory.empty')" compact />
    <PageSection v-for="inv in list" :key="inv.id">
      <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <UBadge :color="statusColor[inv.status]" variant="subtle" :label="t(`labControl.inventory.status.${inv.status}`)" />
          <span class="ml-2 text-sm">{{ t('labControl.inventory.countedBy', { name: userName(inv.countedBy), at: formatDateTime(inv.createdAt) }) }}</span>
          <span v-if="inv.confirmedAt" class="ml-2 text-sm text-muted">· {{ t('labControl.inventory.confirmedBy', { name: userName(inv.confirmedBy), at: formatDateTime(inv.confirmedAt) }) }}</span>
          <p v-if="inv.note" class="text-xs text-muted">{{ inv.note }}</p>
        </div>
        <div v-if="inv.status === 'DRAFT' && canCount" class="flex gap-1">
          <UButton v-if="mine(inv)" size="sm" color="neutral" variant="outline" icon="i-lucide-pencil" :label="t('common.edit')" @click="openCount(inv)" />
          <UTooltip :text="mine(inv) && !auth.isSuperAdmin ? t('labControl.inventory.notYourself') : ''">
            <UButton size="sm" icon="i-lucide-check-check" :disabled="mine(inv) && !auth.isSuperAdmin" :label="t('labControl.inventory.confirm')" @click="confirmCount(inv)" />
          </UTooltip>
          <UButton size="sm" color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('labControl.inventory.cancel')" @click="cancelCount(inv)" />
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="text-left text-xs text-muted">
            <tr>
              <th class="py-1 pr-3">{{ t('labControl.reagent') }}</th>
              <th class="py-1 pr-3 text-right">{{ t('labControl.inventory.system') }}</th>
              <th class="py-1 pr-3 text-right">{{ t('labControl.inventory.counted') }}</th>
              <th class="py-1 text-right">{{ t('labControl.inventory.diff') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="l in inv.lines" :key="l.reagentId">
              <td class="py-1 pr-3">{{ l.name }}</td>
              <td class="py-1 pr-3 text-right tabular">{{ formatQty(l.systemQty ?? l.currentQty) }} {{ l.unit }}</td>
              <td class="py-1 pr-3 text-right tabular">{{ formatQty(l.counted) }} {{ l.unit }}</td>
              <td class="py-1 text-right tabular" :class="{ 'font-semibold text-error': (l.diff ?? 0) < 0, 'text-success': (l.diff ?? 0) > 0 }">
                {{ l.diff ? `${l.diff > 0 ? '+' : ''}${formatQty(l.diff)}` : '0' }}
                <span v-if="l.shortagePercent" class="text-xs">({{ l.shortagePercent }}%)</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </PageSection>

    <UModal v-model:open="open" :title="editing ? t('labControl.inventory.editTitle') : t('labControl.inventory.new')" :ui="{ content: 'sm:max-w-2xl' }">
      <template #body>
        <div class="space-y-3">
          <UAlert color="info" variant="subtle" icon="i-lucide-users" :description="t('labControl.inventory.twoPersonHint')" />
          <div class="max-h-[50vh] divide-y divide-default overflow-y-auto">
            <div v-for="r in reagents" :key="r.id" class="flex items-center gap-3 py-2">
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium">{{ r.name }}</p>
                <p class="text-xs text-muted">{{ t('labControl.inventory.inSystem') }}: {{ formatQty(r.quantity) }} {{ r.unit }}</p>
              </div>
              <UInput v-model="counted[r.id]" type="number" min="0" step="0.001" class="w-36" :placeholder="t('labControl.inventory.counted')">
                <template #trailing><span class="text-xs text-muted">{{ r.unit }}</span></template>
              </UInput>
            </div>
          </div>
          <UFormField :label="t('labControl.note')"><UTextarea v-model="note" :rows="2" :maxlength="500" class="w-full" /></UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="save" />
        </div>
      </template>
    </UModal>
  </div>
</template>
