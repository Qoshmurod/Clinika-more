<script setup lang="ts">
import type { LabTestView, LinkedServiceRow, RequirementSetView, SampleObjectKind } from '~/types/lab'

/** The laboratory's requirements for site samples: indicators and limits per kind, taken from its normative documents. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()

const KINDS: SampleObjectKind[] = ['WATER', 'FOOD', 'AIR', 'SWAB', 'STERILITY', 'OTHER']
const canManage = computed(() => auth.canShared('LAB_TESTS_MANAGE'))
const sets = ref<RequirementSetView[] | null>(null)
const load = async () => {
  sets.value = await api.get<RequirementSetView[]>('/requirement-sets')
}
onMounted(load)

type Row = { testId: string; low: string; high: string; text: string }
const open = ref(false)
const saving = ref(false)
const editingId = ref<string | null>(null)
const form = reactive({ kind: 'WATER' as SampleObjectKind, name: '', objectDocument: '', methodDocument: '', isActive: true })
const rows = ref<Row[]>([])
const services = ref<LinkedServiceRow[]>([])
const known = ref<{ id: string; name: string; stages: [] }[]>([])
const tests = ref<Map<string, LabTestView>>(new Map())
const adding = ref<string | undefined>()
const testSearch = ref('')

async function findTests() {
  const found = await api.get<LabTestView[]>('/lab-tests', { active: true, search: testSearch.value || undefined, limit: 100, sortBy: 'sortOrder', sortOrder: 'ASC' })
  for (const x of found) tests.value.set(x.id, x)
  options.value = found.map((x) => ({ value: x.id, label: `${x.code} · ${x.name}` }))
}
const options = ref<{ value: string; label: string }[]>([])
watchDebounced(testSearch, findTests, { debounce: 300 })
const free = computed(() => options.value.filter((o) => !rows.value.some((r) => r.testId === o.value)))

async function edit(s: RequirementSetView | null) {
  editingId.value = s?.id ?? null
  Object.assign(form, { kind: s?.kind ?? 'WATER', name: s?.name ?? '', objectDocument: s?.objectDocument ?? '', methodDocument: s?.methodDocument ?? '', isActive: s?.isActive ?? true })
  rows.value = (s?.items ?? []).map((i) => ({ testId: i.testId, low: i.low === null ? '' : String(i.low), high: i.high === null ? '' : String(i.high), text: i.text ?? '' }))
  services.value = (s?.services ?? []).map(({ serviceId, quantity }) => ({ serviceId, quantity, stage: null }))
  known.value = (s?.services ?? []).map((x) => ({ id: x.serviceId, name: x.name, stages: [] }))
  testSearch.value = ''
  await findTests()
  const missing = rows.value.filter((r) => !tests.value.has(r.testId))
  for (const x of await Promise.all(missing.map((r) => api.get<LabTestView>(`/lab-tests/${r.testId}`)))) tests.value.set(x.id, x)
  open.value = true
}
watch(adding, (id) => {
  if (!id) return
  rows.value.push({ testId: id, low: '', high: '', text: '' })
  void nextTick(() => (adding.value = undefined))
})
const number = (v: string) => (v.trim() === '' ? null : Number(v.trim().replace(',', '.')))

async function save() {
  const items = rows.value.map((r) => ({ testId: r.testId, low: number(r.low), high: number(r.high), text: r.text.trim() || null }))
  if (!form.name.trim() || !items.length || items.some((i) => Number.isNaN(i.low) || Number.isNaN(i.high))) {
    toast.add({ title: t('laboratory.requirements.fillIn'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    const body = { ...form, items, services: services.value.map(({ serviceId, quantity }) => ({ serviceId, quantity })) }
    if (editingId.value) await api.put(`/requirement-sets/${editingId.value}`, body)
    else await api.post('/requirement-sets', body)
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    await load()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageSection :title="t('laboratory.requirements.title')" :description="t('laboratory.requirements.hint')" icon="i-lucide-list-checks">
    <template #actions>
      <UButton v-if="canManage" size="sm" icon="i-lucide-plus" :label="t('laboratory.requirements.create')" @click="edit(null)" />
    </template>
    <USkeleton v-if="!sets" class="h-10" />
    <EmptyState v-else-if="!sets.length" icon="i-lucide-list-checks" :title="t('laboratory.requirements.empty')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="s in sets" :key="s.id" class="flex flex-wrap items-center gap-3 py-2" :class="{ 'opacity-50': !s.isActive }">
        <UBadge color="neutral" variant="subtle" :label="t(`laboratory.acts.kinds.${s.kind}`)" />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium">{{ s.name }}</p>
          <p class="truncate text-xs text-muted">{{ [s.objectDocument, t('laboratory.requirements.count', { n: s.items.length })].filter(Boolean).join(' · ') }}</p>
        </div>
        <UButton v-if="canManage" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :label="t('common.edit')" @click="edit(s)" />
      </li>
    </ul>

    <UModal v-model:open="open" :title="t('laboratory.requirements.set')" :description="t('laboratory.requirements.editHint')" :ui="{ content: 'sm:max-w-3xl' }">
      <template #body>
        <div class="space-y-4">
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField :label="t('laboratory.requirements.name')" required><UInput v-model="form.name" :maxlength="200" class="w-full" /></UFormField>
            <UFormField :label="t('laboratory.samples.type')" required><USelect v-model="form.kind" :items="KINDS.map((value) => ({ value, label: t(`laboratory.acts.kinds.${value}`) }))" class="w-full" /></UFormField>
            <UFormField :label="t('laboratory.protocols.objectDocument')"><UInput v-model="form.objectDocument" :maxlength="300" class="w-full" /></UFormField>
            <UFormField :label="t('laboratory.protocols.methodDocument')"><UInput v-model="form.methodDocument" :maxlength="300" class="w-full" /></UFormField>
          </div>
          <div class="overflow-x-auto">
            <table v-if="rows.length" class="w-full text-sm">
              <thead class="text-left text-xs text-muted">
                <tr>
                  <th class="py-1 pr-2">{{ t('laboratory.reports.test') }}</th>
                  <th class="py-1 pr-2">{{ t('laboratory.requirements.low') }}</th>
                  <th class="py-1 pr-2">{{ t('laboratory.requirements.high') }}</th>
                  <th class="py-1 pr-2">{{ t('laboratory.reports.unit') }}</th>
                  <th />
                </tr>
              </thead>
              <tbody class="divide-y divide-default">
                <tr v-for="(r, i) in rows" :key="r.testId">
                  <td class="py-1.5 pr-2 font-medium">{{ tests.get(r.testId)?.name }}</td>
                  <template v-if="tests.get(r.testId)?.resultType === 'NUMBER'">
                    <td class="py-1.5 pr-2"><UInput v-model="r.low" inputmode="decimal" :aria-label="t('laboratory.requirements.low')" class="w-24" /></td>
                    <td class="py-1.5 pr-2"><UInput v-model="r.high" inputmode="decimal" :aria-label="t('laboratory.requirements.high')" class="w-24" /></td>
                  </template>
                  <td v-else colspan="2" class="py-1.5 pr-2">
                    <USelect v-if="tests.get(r.testId)?.resultType === 'OPTION'" v-model="r.text" :items="tests.get(r.testId)!.options" :placeholder="t('laboratory.requirements.expected')" class="w-full" />
                    <UInput v-else v-model="r.text" :maxlength="200" :placeholder="t('laboratory.requirements.expected')" class="w-full" />
                  </td>
                  <td class="py-1.5 pr-2 text-muted">{{ tests.get(r.testId)?.unit ?? '' }}</td>
                  <td class="py-1.5"><UButton size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('common.remove')" @click="rows.splice(i, 1)" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <UFormField :label="t('laboratory.tests.create')">
            <USelectMenu v-model="adding" v-model:search-term="testSearch" :items="free" value-key="value" ignore-filter :placeholder="t('laboratory.tests.search')" class="w-full" />
          </UFormField>
          <LinkedServices v-model="services" :known="known" />
          <USwitch v-model="form.isActive" :label="form.isActive ? t('common.active') : t('common.inactive')" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="save" />
        </div>
      </template>
    </UModal>
  </PageSection>
</template>
