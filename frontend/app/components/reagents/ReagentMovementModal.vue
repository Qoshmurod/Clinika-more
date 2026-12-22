<script setup lang="ts">
import type { Reagent, ReagentMovementType } from '~/types/api'
import { formatQty } from '~/utils/quantity'

/** Record a receipt (IN), usage (OUT) or a stock-count correction (ADJUST, note required) for one reagent. */
const props = defineProps<{ reagent: Reagent | null; type: ReagentMovementType }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [Reagent] }>()
const { t } = useI18n()
const { format: money, currency } = useMoney()
const api = useApi()
const toast = useToast()

const saving = ref(false)
const form = reactive({ quantity: '', note: '', expiresOn: '', lotNumber: '', unitPrice: '' })
const { isoDate } = useDate()
watch(open, (isOpen) => {
  if (isOpen) Object.assign(form, { quantity: props.type === 'ADJUST' && props.reagent ? String(props.reagent.quantity) : '', note: '', expiresOn: '', lotNumber: '', unitPrice: '' })
})

const amount = computed(() => (String(form.quantity ?? '').trim() === '' ? Number.NaN : Number(form.quantity)))
/** Price of one unit on a receipt (so‘m); null = not entered. */
const price = computed(() => (String(form.unitPrice ?? '').trim() === '' ? null : Number(form.unitPrice)))
/** Stock after saving, for the preview line. */
const after = computed(() => {
  const r = props.reagent
  if (!r || !Number.isFinite(amount.value)) return null
  if (props.type === 'IN') return r.quantity + amount.value
  if (props.type === 'OUT') return r.quantity - amount.value
  return amount.value
})
const problem = computed(() => {
  if (!Number.isFinite(amount.value) || amount.value < 0 || (props.type !== 'ADJUST' && amount.value === 0)) return t('reagents.amountInvalid')
  if (after.value !== null && after.value < 0) return t('reagents.notEnough')
  if (props.type === 'ADJUST' && !form.note.trim()) return t('reagents.adjustNoteRequired')
  if (props.type === 'IN' && price.value !== null && (!Number.isFinite(price.value) || price.value < 0 || Math.abs(Math.round(price.value * 100) - price.value * 100) > 1e-6)) return t('reagents.price.invalid')
  if (props.type === 'IN' && form.lotNumber.trim() && !form.expiresOn) return t('reagents.lots.dateRequired')
  if (props.type === 'IN' && form.expiresOn && form.expiresOn < isoDate()) return t('reagents.lots.expiredOnReceipt')
  return null
})

async function save() {
  if (!props.reagent) return
  if (problem.value) {
    toast.add({ title: problem.value, color: 'warning', icon: 'i-lucide-circle-alert' })
    return
  }
  saving.value = true
  try {
    const saved = await api.post<Reagent>(`/reagents/${props.reagent.id}/movements`, {
      type: props.type,
      quantity: amount.value,
      note: form.note.trim() || null,
      ...(props.type === 'IN' && price.value !== null ? { unitPrice: price.value } : {}),
      ...(props.type === 'IN' && form.expiresOn ? { expiresOn: form.expiresOn, lotNumber: form.lotNumber.trim() || null } : {}),
    })
    toast.add({ title: t('reagents.toast.moved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('saved', saved)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="t(`reagents.movement.title.${props.type}`)" :description="props.reagent?.name">
    <template #body>
      <div v-if="props.reagent" class="space-y-4">
        <p class="text-sm text-muted">
          {{ t('reagents.inStock') }}: <span class="font-semibold text-highlighted tabular">{{ formatQty(props.reagent.quantity) }} {{ props.reagent.unit }}</span>
        </p>
        <UFormField :label="t(`reagents.movement.amount.${props.type}`)" required>
          <UInput v-model="form.quantity" type="number" min="0" step="0.001" class="w-full" autofocus>
            <template #trailing><span class="text-xs text-muted">{{ props.reagent.unit }}</span></template>
          </UInput>
        </UFormField>
        <UFormField v-if="props.type === 'IN'" :label="t('reagents.price.label', { unit: props.reagent.unit })" :hint="t('reagents.optional')" :help="t('reagents.price.help')">
          <UInput v-model="form.unitPrice" type="number" min="0" step="0.01" class="w-full">
            <template #trailing><span class="text-xs text-muted">{{ currency }}</span></template>
          </UInput>
        </UFormField>
        <p v-if="props.type === 'IN' && price !== null && Number.isFinite(amount) && price >= 0" class="text-sm">
          {{ t('reagents.price.total') }}: <span class="font-semibold tabular">{{ money(amount * price) }}</span>
        </p>
        <div v-if="props.type === 'IN'" class="grid gap-3 sm:grid-cols-2">
          <UFormField :label="t('reagents.lots.expiresOn')" :hint="t('reagents.optional')">
            <UInput v-model="form.expiresOn" type="date" :min="isoDate()" class="w-full" />
          </UFormField>
          <UFormField :label="t('reagents.lots.lotNumber')" :hint="t('reagents.optional')">
            <UInput v-model="form.lotNumber" :maxlength="60" class="w-full" />
          </UFormField>
          <p class="text-xs text-muted sm:col-span-2">{{ t('reagents.lots.fefoHint') }}</p>
        </div>
        <UFormField :label="t('reagents.note')" :required="props.type === 'ADJUST'" :hint="props.type === 'ADJUST' ? undefined : t('reagents.optional')">
          <UTextarea v-model="form.note" :rows="2" :maxlength="500" :placeholder="t(`reagents.movement.notePlaceholder.${props.type}`)" class="w-full" />
        </UFormField>
        <p v-if="after !== null && after >= 0" class="text-sm">
          {{ t('reagents.afterSave') }}: <span class="font-semibold tabular">{{ formatQty(after) }} {{ props.reagent.unit }}</span>
        </p>
        <UAlert v-else-if="after !== null" color="error" variant="subtle" icon="i-lucide-circle-x" :title="t('reagents.notEnough')" />
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
