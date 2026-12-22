<script setup lang="ts">
import type { Reagent } from '~/types/api'

/** Create a reagent (with an optional opening stock) or edit its card. The stock itself changes only through movements. */
const props = defineProps<{ reagent?: Reagent | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [Reagent] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { store, departmentOptions } = useLookupOptions()

const isEdit = computed(() => !!props.reagent)
const saving = ref(false)
// UInput type="number" may hand back numbers; every amount is read through num()
const form = reactive({ name: '', unit: '', departmentId: undefined as string | undefined, minQuantity: '', initialQuantity: '', note: '', isActive: true })

watch(open, (isOpen) => {
  if (!isOpen) return
  void store.loadDepartments().catch(() => undefined)
  const r = props.reagent
  Object.assign(form, {
    name: r?.name ?? '',
    unit: r?.unit ?? '',
    departmentId: r?.department?.id ?? undefined,
    minQuantity: r ? String(r.minQuantity) : '',
    initialQuantity: '',
    note: r?.note ?? '',
    isActive: r?.isActive ?? true,
  })
})

const num = (v: string | number | null | undefined) => (String(v ?? '').trim() === '' ? 0 : Number(v))
const problem = computed(() => {
  if (!form.name.trim() || !form.unit.trim()) return t('reagents.requiredFields')
  for (const v of [num(form.minQuantity), num(form.initialQuantity)]) if (!Number.isFinite(v) || v < 0) return t('reagents.amountInvalid')
  return null
})

async function save() {
  if (problem.value) {
    toast.add({ title: problem.value, color: 'warning', icon: 'i-lucide-circle-alert' })
    return
  }
  saving.value = true
  try {
    const body = {
      name: form.name.trim(),
      unit: form.unit.trim(),
      departmentId: form.departmentId ?? null,
      minQuantity: num(form.minQuantity),
      note: form.note.trim() || null,
      isActive: form.isActive,
    }
    const saved = isEdit.value
      ? await api.patch<Reagent>(`/reagents/${props.reagent!.id}`, body)
      : await api.post<Reagent>('/reagents', { ...body, initialQuantity: num(form.initialQuantity) || undefined })
    toast.add({ title: isEdit.value ? t('reagents.toast.updated') : t('reagents.toast.created'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('saved', saved)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="isEdit ? t('reagents.edit') : t('reagents.create')" :ui="{ content: 'sm:max-w-xl' }">
    <template #body>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField :label="t('reagents.name')" required class="sm:col-span-2">
          <UInput v-model="form.name" icon="i-lucide-flask-conical" :maxlength="200" class="w-full" autofocus />
        </UFormField>
        <UFormField :label="t('reagents.unit')" :description="t('reagents.unitHint')" required>
          <UInput v-model="form.unit" :maxlength="30" class="w-full" />
        </UFormField>
        <UFormField :label="t('reagents.department')" :hint="t('reagents.optional')">
          <USelectMenu v-model="form.departmentId" :items="departmentOptions" value-key="value" clear :placeholder="t('reagents.anyDepartment')" class="w-full" />
        </UFormField>
        <UFormField :label="t('reagents.minQuantity')" :description="t('reagents.minQuantityHint')">
          <UInput v-model="form.minQuantity" type="number" min="0" step="0.001" class="w-full" />
        </UFormField>
        <UFormField v-if="!isEdit" :label="t('reagents.initialQuantity')" :hint="t('reagents.optional')">
          <UInput v-model="form.initialQuantity" type="number" min="0" step="0.001" class="w-full" />
        </UFormField>
        <UFormField :label="t('reagents.note')" class="sm:col-span-2">
          <UTextarea v-model="form.note" :rows="2" :maxlength="500" class="w-full" />
        </UFormField>
        <div v-if="isEdit" class="sm:col-span-2">
          <USwitch v-model="form.isActive" :label="t('reagents.isActive')" :description="t('reagents.isActiveHint')" />
        </div>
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
