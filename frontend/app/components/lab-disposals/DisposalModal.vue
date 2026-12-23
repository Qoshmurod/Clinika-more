<script setup lang="ts">
import type { DisposalCandidate, DisposalOptions } from '~/types/disposal'

/** Write down a disposal: finished samples picked from a list or scanned, and cultures or used media by name. */
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { formatDateTime } = useDate()

const options = ref<DisposalOptions | null>(null)
const candidates = ref<DisposalCandidate[]>([])
const picked = ref<DisposalCandidate[]>([])
const filter = reactive({ search: '', olderThanDays: 0 })
const others = ref<{ kind: 'CULTURE' | 'OTHER'; sampleId: string | undefined; name: string; quantity: string }[]>([])
const form = reactive({ disposedAt: '', method: '', conditions: '', equipmentId: undefined as string | undefined, performedBy: '', note: '' })
const saving = ref(false)
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

let request = 0
async function loadCandidates() {
  const current = ++request
  const rows = await api.get<DisposalCandidate[]>('/lab-disposals/candidates', { search: filter.search || undefined, olderThanDays: filter.olderThanDays || undefined })
  if (current === request) candidates.value = rows
}
watch(open, async (v) => {
  if (!v) return
  Object.assign(form, { disposedAt: local(new Date()), method: '', conditions: '', equipmentId: undefined, performedBy: '', note: '' })
  Object.assign(filter, { search: '', olderThanDays: 0 })
  picked.value = []
  others.value = []
  const [o] = await Promise.all([api.get<DisposalOptions>('/lab-disposals/options'), loadCandidates()])
  options.value = o
})
watchDebounced(filter, () => open.value && loadCandidates(), { debounce: 300 })

const free = computed(() => candidates.value.filter((c) => !picked.value.some((p) => p.id === c.id)))
const pick = (c: DisposalCandidate) => picked.value.push(c)
const pickAll = () => picked.value.push(...free.value.slice(0, 200 - picked.value.length))
/** Enter in the search box, as a scanner does: the only match is taken. */
async function scan() {
  await loadCandidates()
  const match = free.value.find((c) => c.barcode === filter.search.trim().toUpperCase())
  if (!match) return
  pick(match)
  filter.search = ''
}
function useMethod(m: DisposalOptions['methods'][number]) {
  form.method = m.method
  form.conditions = m.conditions ?? ''
}
const equipmentItems = computed(() => (options.value?.equipment ?? []).map((e) => ({ value: e.id, label: [e.name, e.inventoryNumber].filter(Boolean).join(' · ') })))
const pickedItems = computed(() => picked.value.map((p) => ({ value: p.id, label: `${p.barcode} · ${p.sampleType}` })))
const valid = computed(() => !!form.disposedAt && form.method.trim().length >= 2 && picked.value.length + others.value.length > 0 && others.value.every((o) => o.name.trim()))

async function save() {
  if (!valid.value) return
  saving.value = true
  try {
    await api.post('/lab-disposals', {
      ...form,
      equipmentId: form.equipmentId ?? null,
      disposedAt: new Date(form.disposedAt).toISOString(),
      items: [...picked.value.map((p) => ({ kind: 'SAMPLE', sampleId: p.id })), ...others.value.map((o) => ({ kind: o.kind, sampleId: o.sampleId ?? null, name: o.name, quantity: o.quantity }))],
    })
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('saved')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="t('disposals.create')" :description="options?.needsConfirmation ? t('disposals.secondPersonHint') : ''" :ui="{ content: 'sm:max-w-3xl' }">
    <template #body>
      <div class="space-y-5">
        <section class="space-y-2">
          <div class="flex flex-wrap items-end gap-2">
            <UFormField :label="t('disposals.finishedSamples')" class="min-w-56 flex-1">
              <UInput v-model="filter.search" icon="i-lucide-scan-barcode" :placeholder="t('disposals.searchSample')" class="w-full" @keydown.enter.prevent="scan" />
            </UFormField>
            <UFormField :label="t('disposals.olderThanDays')"><UInputNumber v-model="filter.olderThanDays" :min="0" :max="3650" class="w-32" /></UFormField>
            <UButton color="neutral" variant="outline" :disabled="!free.length" :label="t('disposals.pickAll', { n: free.length })" @click="pickAll" />
          </div>
          <ul class="max-h-44 divide-y divide-default overflow-y-auto rounded-md border border-default">
            <li v-for="c in free" :key="c.id">
              <button type="button" class="flex w-full items-center gap-3 px-3 py-1.5 text-left text-sm hover:bg-elevated" @click="pick(c)">
                <UIcon name="i-lucide-plus" class="shrink-0 text-muted" />
                <span class="font-mono">{{ c.barcode }}</span>
                <span class="min-w-0 flex-1 truncate">{{ c.sampleType }}</span>
                <span class="text-xs text-muted">{{ t(`laboratory.samples.status.${c.status}`) }}, {{ formatDateTime(c.finishedAt) }}</span>
              </button>
            </li>
            <li v-if="!free.length" class="px-3 py-3 text-sm text-muted">{{ t('disposals.noCandidates') }}</li>
          </ul>
        </section>

        <section class="space-y-2">
          <p class="text-sm font-medium">{{ t('disposals.toDispose', { n: picked.length + others.length }) }}</p>
          <div v-if="picked.length" class="flex flex-wrap gap-1">
            <UButton v-for="p in picked" :key="p.id" size="xs" color="neutral" variant="soft" trailing-icon="i-lucide-x" :label="`${p.barcode} · ${p.sampleType}`" @click="picked = picked.filter((x) => x.id !== p.id)" />
          </div>
          <div v-for="(o, i) in others" :key="i" class="flex flex-wrap items-center gap-2">
            <UBadge color="neutral" variant="subtle" class="w-20 justify-center" :label="t(`disposals.kind.${o.kind}`)" />
            <UInput v-model="o.name" :maxlength="200" :placeholder="t(`disposals.namePlaceholder.${o.kind}`)" class="min-w-44 flex-1" />
            <USelect v-if="o.kind === 'CULTURE' && pickedItems.length" v-model="o.sampleId" :items="pickedItems" value-key="value" :placeholder="t('disposals.fromSample')" class="w-44" />
            <UInput v-model="o.quantity" :maxlength="100" :placeholder="t('disposals.quantity')" class="w-32" />
            <UButton color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('common.remove')" @click="others.splice(i, 1)" />
          </div>
          <div class="flex gap-2">
            <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-plus" :label="t('disposals.kind.CULTURE')" @click="others.push({ kind: 'CULTURE', sampleId: undefined, name: '', quantity: '' })" />
            <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-plus" :label="t('disposals.kind.OTHER')" @click="others.push({ kind: 'OTHER', sampleId: undefined, name: '', quantity: '' })" />
          </div>
        </section>

        <section class="grid gap-3 sm:grid-cols-2">
          <UFormField :label="t('disposals.method')" required><UInput v-model="form.method" :maxlength="200" class="w-full" /></UFormField>
          <UFormField :label="t('disposals.conditions')"><UInput v-model="form.conditions" :maxlength="300" :placeholder="t('disposals.conditionsHint')" class="w-full" /></UFormField>
          <div v-if="options?.methods.length" class="flex flex-wrap gap-1 sm:col-span-2">
            <UButton v-for="m in options.methods.slice(0, 6)" :key="m.method" size="xs" color="neutral" variant="soft" :label="[m.method, m.conditions].filter(Boolean).join(', ')" @click="useMethod(m)" />
          </div>
          <UFormField :label="t('disposals.disposedAt')" required><UInput v-model="form.disposedAt" type="datetime-local" class="w-full" /></UFormField>
          <UFormField :label="t('disposals.equipment')"><USelectMenu v-model="form.equipmentId" :items="equipmentItems" value-key="value" clear class="w-full" /></UFormField>
          <UFormField :label="t('disposals.performedBy')"><UInput v-model="form.performedBy" :maxlength="200" :placeholder="t('disposals.performedByHint')" class="w-full" /></UFormField>
          <UFormField :label="t('labControl.note')"><UInput v-model="form.note" :maxlength="500" class="w-full" /></UFormField>
        </section>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton icon="i-lucide-save" :loading="saving" :disabled="!valid" :label="t('common.save')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
