<script setup lang="ts">
import type { Assay, RunMethod, RunOptions } from '~/types/runs'

/** Assay setups: controls, cut-off and answers the laboratory copies from the instruction of its kit. No number is filled in for it. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()

const canManage = computed(() => auth.can('LAB_TESTS_MANAGE'))
const assays = ref<Assay[] | null>(null)
const load = async () => {
  assays.value = await api.get<Assay[]>('/lab-runs/assays')
}
onMounted(load)

interface ControlForm { code: string; name: string; wells: string; detected: boolean; min: string; max: string }
const open = ref(false)
const saving = ref(false)
const editing = ref<Assay | null>(null)
const options = ref<RunOptions>({ tests: [], reagents: [], equipment: [] })
const form = reactive({
  name: '', testId: undefined as string | undefined, reagentId: undefined as string | undefined, instruction: '', isActive: true, method: 'ELISA' as RunMethod,
  cutoffControl: '', cutoffFactor: '', cutoffConstant: '', positiveWhen: 'ABOVE' as 'ABOVE' | 'BELOW', greyFrom: '', greyTo: '',
  ctPositive: '', ctGrey: '', internalControlMax: '', positiveAnswer: '', negativeAnswer: '', greyAnswer: '',
})
const controls = ref<ControlForm[]>([])
const text = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v))
const blank = (): ControlForm => ({ code: '', name: '', wells: '1', detected: true, min: '', max: '' })

async function edit(a: Assay | null) {
  editing.value = a
  const r = a?.rules
  Object.assign(form, {
    name: a?.name ?? '', testId: a?.test.id, reagentId: a?.reagent?.id, instruction: a?.instruction ?? '', isActive: a?.isActive ?? true, method: r?.method ?? 'ELISA',
    cutoffControl: r?.cutoffControl ?? '', cutoffFactor: text(r?.cutoffFactor), cutoffConstant: text(r?.cutoffConstant), positiveWhen: r?.positiveWhen ?? 'ABOVE',
    greyFrom: text(r?.greyFrom), greyTo: text(r?.greyTo), ctPositive: text(r?.ctPositive), ctGrey: text(r?.ctGrey), internalControlMax: text(r?.internalControlMax),
    positiveAnswer: r?.positiveAnswer ?? '', negativeAnswer: r?.negativeAnswer ?? '', greyAnswer: r?.greyAnswer ?? '',
  })
  controls.value = r ? r.controls.map((c) => ({ code: c.code, name: c.name, wells: String(c.wells), detected: c.detected ?? true, min: text(c.min), max: text(c.max) })) : [blank(), blank()]
  open.value = true
  options.value = await api.get<RunOptions>('/lab-runs/options')
}
const testItems = computed(() => options.value.tests.map((x) => ({ value: x.id, label: `${x.name} (${x.code})` })))
const reagentItems = computed(() => options.value.reagents.map((x) => ({ value: x.id, label: x.name })))
const answers = computed(() => options.value.tests.find((x) => x.id === form.testId)?.answers ?? null)
const methodItems = computed(() => (['ELISA', 'PCR'] as const).map((value) => ({ value, label: t(`runs.method.${value}`) })))
const directionItems = computed(() => (['ABOVE', 'BELOW'] as const).map((value) => ({ value, label: t(`runs.assays.positiveWhen.${value}`) })))
const NO_CONTROL = ' '
const cutoffItems = computed(() => [{ value: NO_CONTROL, label: t('runs.assays.fixedCutoff') }, ...controls.value.filter((c) => c.code.trim()).map((c) => ({ value: c.code.trim(), label: t('runs.assays.meanOf', { code: c.code.trim() }) }))])
const ANSWERS = [{ key: 'positiveAnswer', required: true }, { key: 'negativeAnswer', required: true }, { key: 'greyAnswer', required: false }] as const

const number = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : null)
const NUMBER_KEYS = ['cutoffFactor', 'cutoffConstant', 'greyFrom', 'greyTo', 'ctPositive', 'ctGrey', 'internalControlMax'] as const
const wrongNumber = computed(() => [...NUMBER_KEYS.map((k) => form[k]), ...controls.value.flatMap((c) => [c.wells, c.min, c.max])].some((v) => Number.isNaN(number(String(v)))))
const valid = computed(
  () => form.name.trim().length >= 2 && !!form.testId && !!form.positiveAnswer.trim() && !!form.negativeAnswer.trim() && !wrongNumber.value
    && controls.value.length > 0 && controls.value.every((c) => c.code.trim() && c.name.trim() && Number(c.wells) >= 1),
)
async function save() {
  if (!valid.value) return
  saving.value = true
  try {
    const body = {
      ...form,
      reagentId: form.reagentId ?? null,
      cutoffControl: form.cutoffControl.trim() || null,
      ...Object.fromEntries(NUMBER_KEYS.map((k) => [k, number(form[k])])),
      controls: controls.value.map((c) => ({ code: c.code.trim(), name: c.name.trim(), wells: Number(c.wells), detected: form.method === 'PCR' ? c.detected : null, min: number(c.min), max: number(c.max) })),
    }
    if (editing.value) await api.put(`/lab-runs/assays/${editing.value.id}`, body)
    else await api.post('/lab-runs/assays', body)
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    await load()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageSection :title="t('runs.assays.title')" :description="t('runs.assays.hint')" icon="i-lucide-sliders-horizontal">
    <template v-if="canManage" #actions><UButton size="sm" variant="soft" icon="i-lucide-plus" :label="t('runs.assays.add')" @click="edit(null)" /></template>
    <div v-if="!assays" class="space-y-2"><USkeleton v-for="i in 2" :key="i" class="h-10" /></div>
    <EmptyState v-else-if="!assays.length" icon="i-lucide-sliders-horizontal" :title="t('runs.assays.empty')" :description="t('runs.assays.emptyHint')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="a in assays" :key="a.id" class="flex flex-wrap items-center gap-3 py-2" :class="{ 'opacity-50': !a.isActive }">
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium">{{ a.name }} <span class="text-xs text-muted">{{ t(`runs.method.${a.rules.method}`) }}</span></p>
          <p class="text-xs text-muted">{{ [a.test.name, a.reagent?.name, a.instruction].filter(Boolean).join(' · ') }}</p>
        </div>
        <UBadge v-if="!a.isActive" color="neutral" variant="subtle" :label="t('common.inactive')" />
        <UButton v-if="canManage" size="xs" color="neutral" variant="ghost" :label="t('common.edit')" @click="edit(a)" />
      </li>
    </ul>

    <UModal v-model:open="open" :title="t(editing ? 'runs.assays.edit' : 'runs.assays.add')" :description="t('runs.assays.hint')" :ui="{ content: 'sm:max-w-3xl' }">
      <template #body>
        <div class="space-y-4">
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField :label="t('runs.assays.name')" required><UInput v-model="form.name" :maxlength="200" class="w-full" /></UFormField>
            <UFormField :label="t('runs.assays.method')"><USelect v-model="form.method" :items="methodItems" class="w-full" /></UFormField>
            <UFormField :label="t('runs.assays.test')" :help="t('runs.assays.testHint')" required><USelectMenu v-model="form.testId" :items="testItems" value-key="value" :disabled="!!editing" class="w-full" /></UFormField>
            <UFormField :label="t('runs.assays.reagent')" :help="t('runs.assays.reagentHint')"><USelectMenu v-model="form.reagentId" :items="reagentItems" value-key="value" clear class="w-full" /></UFormField>
            <UFormField :label="t('runs.assays.instruction')" class="sm:col-span-2"><UInput v-model="form.instruction" :maxlength="300" class="w-full" /></UFormField>
          </div>

          <div>
            <h4 class="text-sm font-semibold">{{ t('runs.assays.controls') }}</h4>
            <p class="mb-2 text-xs text-muted">{{ t(form.method === 'PCR' ? 'runs.assays.controlsHintPcr' : 'runs.assays.controlsHint') }}</p>
            <div class="overflow-x-auto">
              <table class="w-full text-sm">
                <thead class="text-left text-xs text-muted">
                  <tr>
                    <th class="pr-2 pb-1 font-medium">{{ t('runs.assays.code') }}</th>
                    <th class="pr-2 pb-1 font-medium">{{ t('runs.assays.name') }}</th>
                    <th class="pr-2 pb-1 font-medium">{{ t('runs.assays.wells') }}</th>
                    <th v-if="form.method === 'PCR'" class="pr-2 pb-1 font-medium">{{ t('runs.assays.detected') }}</th>
                    <th class="pr-2 pb-1 font-medium">{{ t('runs.assays.min') }}</th>
                    <th class="pr-2 pb-1 font-medium">{{ t('runs.assays.max') }}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(c, i) in controls" :key="i">
                    <td class="py-1 pr-2"><UInput v-model="c.code" size="sm" :maxlength="20" placeholder="K-" :aria-label="t('runs.assays.code')" class="w-20" /></td>
                    <td class="py-1 pr-2"><UInput v-model="c.name" size="sm" :maxlength="100" :aria-label="t('runs.assays.name')" class="w-full min-w-40" /></td>
                    <td class="py-1 pr-2"><UInput v-model="c.wells" size="sm" inputmode="numeric" :aria-label="t('runs.assays.wells')" class="w-16" /></td>
                    <td v-if="form.method === 'PCR'" class="py-1 pr-2"><USwitch v-model="c.detected" size="sm" :aria-label="t('runs.assays.detected')" /></td>
                    <td class="py-1 pr-2"><UInput v-model="c.min" size="sm" inputmode="decimal" :aria-label="t('runs.assays.min')" class="w-20" /></td>
                    <td class="py-1 pr-2"><UInput v-model="c.max" size="sm" inputmode="decimal" :disabled="form.method === 'PCR' && !c.detected" :aria-label="t('runs.assays.max')" class="w-20" /></td>
                    <td class="py-1"><UButton size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('common.remove')" @click="controls.splice(i, 1)" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <UButton v-if="controls.length < 10" size="xs" variant="soft" icon="i-lucide-plus" :label="t('runs.assays.addControl')" class="mt-1" @click="controls.push(blank())" />
          </div>

          <div v-if="form.method === 'ELISA'" class="space-y-3">
            <h4 class="text-sm font-semibold">{{ t('runs.assays.cutoff') }}</h4>
            <div class="flex flex-wrap items-center gap-2 text-sm">
              <USelect :model-value="form.cutoffControl || NO_CONTROL" :items="cutoffItems" :aria-label="t('runs.assays.cutoff')" class="w-56" @update:model-value="(v) => (form.cutoffControl = String(v).trim())" />
              <template v-if="form.cutoffControl">
                <span>×</span><UInput v-model="form.cutoffFactor" inputmode="decimal" placeholder="1" :aria-label="t('runs.assays.factor')" class="w-20" /><span>+</span>
              </template>
              <UInput v-model="form.cutoffConstant" inputmode="decimal" :placeholder="form.cutoffControl ? '0' : ''" :aria-label="t('runs.assays.constant')" class="w-24" />
            </div>
            <div class="grid gap-3 sm:grid-cols-3">
              <UFormField :label="t('runs.assays.direction')"><USelect v-model="form.positiveWhen" :items="directionItems" class="w-full" /></UFormField>
              <UFormField :label="t('runs.assays.greyFrom')" :help="t('runs.assays.greyHint')"><UInput v-model="form.greyFrom" inputmode="decimal" class="w-full" /></UFormField>
              <UFormField :label="t('runs.assays.greyTo')"><UInput v-model="form.greyTo" inputmode="decimal" class="w-full" /></UFormField>
            </div>
          </div>
          <div v-else class="grid gap-3 sm:grid-cols-3">
            <UFormField :label="t('runs.assays.ctPositive')" required><UInput v-model="form.ctPositive" inputmode="decimal" class="w-full" /></UFormField>
            <UFormField :label="t('runs.assays.ctGrey')"><UInput v-model="form.ctGrey" inputmode="decimal" class="w-full" /></UFormField>
            <UFormField :label="t('runs.assays.internalControlMax')" :help="t('runs.assays.internalControlHint')"><UInput v-model="form.internalControlMax" inputmode="decimal" class="w-full" /></UFormField>
          </div>

          <div class="grid gap-3 sm:grid-cols-3">
            <UFormField v-for="a in ANSWERS" :key="a.key" :label="t(`runs.assays.${a.key}`)" :required="a.required" :help="a.required ? undefined : t('runs.assays.greyAnswerHint')">
              <USelectMenu v-if="answers" :model-value="form[a.key] || undefined" :items="answers" :clear="!a.required" class="w-full" @update:model-value="(v) => (form[a.key] = v ?? '')" />
              <UInput v-else v-model="form[a.key]" :maxlength="100" class="w-full" />
            </UFormField>
          </div>
          <USwitch v-model="form.isActive" :label="t('common.active')" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :disabled="!valid" :label="t('common.save')" @click="save" />
        </div>
      </template>
    </UModal>
  </PageSection>
</template>
