<script setup lang="ts">
import type { ActOrganization, ActSampleInput, SampleObjectKind, SamplingActView } from '~/types/lab'

/** Register samples taken at an organization's site: the act and its samples; each sample gets a barcode label. */
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ created: [SamplingActView] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()

const MAX_SAMPLES = 50
const KINDS: SampleObjectKind[] = ['WATER', 'FOOD', 'AIR', 'SWAB', 'STERILITY', 'OTHER']
const PRODUCT_FIELDS = ['manufacturer', 'productionShift', 'batchSize', 'batchNumber', 'documentNumber', 'packaging'] as const

type SampleRow = Record<Exclude<keyof ActSampleInput, 'kind'>, string> & { key: number; kind: SampleObjectKind }
let nextKey = 0
const emptySample = (from?: SampleRow): SampleRow => ({
  key: nextKey++, kind: from?.kind ?? 'WATER', name: '', samplingPoint: '', manufacturer: '', producedOn: '', productionShift: '', batchSize: '', batchNumber: '',
  amount: from?.amount ?? '', documentNumber: '', packaging: '', normativeDocument: from?.normativeDocument ?? '', purpose: from?.purpose ?? '', note: '',
})
const localNow = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
const emptyForm = () => ({
  contractId: undefined as string | undefined, organization: '', objectName: '', address: '', sampledAt: '', deliveredAt: localNow(), conditions: '', reason: '', note: '',
  samplerName: auth.user ? `${auth.user.lastName} ${auth.user.firstName}`.trim() : '', samplerPosition: '', representativeName: '', representativePosition: '',
})
const form = reactive(emptyForm())
const samples = ref<SampleRow[]>([emptySample()])
const organizations = ref<ActOrganization[]>([])
const saving = ref(false)

watch(open, async (o) => {
  if (!o) return
  Object.assign(form, emptyForm())
  samples.value = [emptySample()]
  organizations.value = await api.get<ActOrganization[]>('/sampling-acts/organizations')
})
watch(() => form.contractId, (id) => {
  const found = organizations.value.find((x) => x.contractId === id)
  if (found) form.organization = found.organization
})
const contractItems = computed(() => organizations.value.map((x) => ({ value: x.contractId, label: `${x.organization} (№ ${x.contractNumber})` })))
const kindItems = computed(() => KINDS.map((value) => ({ value, label: t(`laboratory.acts.kinds.${value}`) })))

const missing = computed(() =>
  !form.organization.trim() || !form.objectName.trim() || !form.sampledAt || !form.deliveredAt || !form.samplerName.trim() || samples.value.some((s) => !s.name.trim()))

async function save() {
  if (missing.value) {
    toast.add({ title: t('laboratory.acts.fillIn'), color: 'warning' })
    return
  }
  const sampledAt = new Date(form.sampledAt)
  const deliveredAt = new Date(form.deliveredAt)
  if (deliveredAt < sampledAt) {
    toast.add({ title: t('laboratory.acts.timesWrong'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    const act = await api.post<SamplingActView>('/sampling-acts', {
      ...form,
      contractId: form.contractId ?? null,
      sampledAt: sampledAt.toISOString(),
      deliveredAt: deliveredAt.toISOString(),
      samples: samples.value.map(({ key: _key, ...s }) => s),
    })
    toast.add({ title: t('laboratory.acts.created', { number: act.actNumber, n: act.samples.length }), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('created', act)
    await api.openBlob('/lab-samples/labels', { ids: act.samples.map((s) => s.id) })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="t('laboratory.acts.create')" :description="t('laboratory.acts.createHint')" :ui="{ content: 'sm:max-w-4xl' }">
    <template #body>
      <div class="space-y-5">
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField v-if="contractItems.length" :label="t('laboratory.acts.contract')"><USelectMenu v-model="form.contractId" :items="contractItems" value-key="value" clear class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.acts.organization')" required><UInput v-model="form.organization" :maxlength="255" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.acts.objectName')" required><UInput v-model="form.objectName" :maxlength="255" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.acts.address')"><UInput v-model="form.address" :maxlength="500" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.acts.sampledAt')" required><UInput v-model="form.sampledAt" type="datetime-local" :max="form.deliveredAt" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.acts.deliveredAt')" required><UInput v-model="form.deliveredAt" type="datetime-local" :min="form.sampledAt" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.acts.conditions')"><UInput v-model="form.conditions" :maxlength="500" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.acts.reason')"><UInput v-model="form.reason" :maxlength="300" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.acts.samplerName')" required><UInput v-model="form.samplerName" :maxlength="150" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.acts.samplerPosition')"><UInput v-model="form.samplerPosition" :maxlength="150" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.acts.representativeName')"><UInput v-model="form.representativeName" :maxlength="150" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.acts.representativePosition')"><UInput v-model="form.representativePosition" :maxlength="150" class="w-full" /></UFormField>
          <UFormField :label="t('labControl.note')" class="sm:col-span-2"><UTextarea v-model="form.note" :rows="2" :maxlength="1000" class="w-full" /></UFormField>
        </div>

        <div v-for="(s, i) in samples" :key="s.key" class="rounded-md border border-default p-3">
          <div class="mb-2 flex items-center justify-between">
            <p class="font-semibold">{{ t('laboratory.acts.sampleNo', { n: i + 1 }) }}</p>
            <UButton v-if="samples.length > 1" size="xs" color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="t('common.remove')" @click="samples.splice(i, 1)" />
          </div>
          <div class="grid gap-3 sm:grid-cols-3">
            <UFormField :label="t('laboratory.samples.type')"><USelect v-model="s.kind" :items="kindItems" class="w-full" /></UFormField>
            <UFormField :label="t('laboratory.acts.sampleName')" required class="sm:col-span-2"><UInput v-model="s.name" :maxlength="200" class="w-full" /></UFormField>
            <UFormField :label="t('laboratory.acts.samplingPoint')"><UInput v-model="s.samplingPoint" :maxlength="200" class="w-full" /></UFormField>
            <UFormField :label="t('laboratory.acts.amount')"><UInput v-model="s.amount" :maxlength="60" class="w-full" /></UFormField>
            <UFormField :label="t('laboratory.acts.purpose')"><UInput v-model="s.purpose" :maxlength="300" class="w-full" /></UFormField>
            <template v-if="s.kind === 'FOOD'">
              <UFormField :label="t('laboratory.acts.producedOn')"><UInput v-model="s.producedOn" type="date" class="w-full" /></UFormField>
              <UFormField v-for="f in PRODUCT_FIELDS" :key="f" :label="t(`laboratory.acts.${f}`)"><UInput v-model="s[f]" :maxlength="f === 'productionShift' ? 30 : f.startsWith('batch') ? 60 : 100" class="w-full" /></UFormField>
            </template>
            <UFormField :label="t('laboratory.acts.normativeDocument')"><UInput v-model="s.normativeDocument" :maxlength="300" class="w-full" /></UFormField>
            <UFormField :label="t('labControl.note')" class="sm:col-span-2"><UInput v-model="s.note" :maxlength="500" class="w-full" /></UFormField>
          </div>
        </div>
        <UButton v-if="samples.length < MAX_SAMPLES" variant="soft" icon="i-lucide-plus" :label="t('laboratory.acts.addSample')" @click="samples.push(emptySample(samples.at(-1)))" />
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton icon="i-lucide-printer" :loading="saving" :label="t('laboratory.samples.saveAndPrint')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
