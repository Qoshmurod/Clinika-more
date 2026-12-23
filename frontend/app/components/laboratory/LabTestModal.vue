<script setup lang="ts">
import type { LabResultType, LabTestRange, LabTestView } from '~/types/lab'

/** Create / edit an analyte with its unit, input type and reference ranges (by sex and age). */
const props = defineProps<{ test: LabTestView | null }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()

type RangeRow = { gender: string; ageFrom: string; ageTo: string; low: string; high: string; criticalLow: string; criticalHigh: string; normalText: string; label: string }
const form = reactive({ code: '', name: '', unit: '', resultType: 'NUMBER' as LabResultType, options: '', positiveAnswers: '', decimals: '1', deltaPercent: '', deltaAbsolute: '', deltaDays: '', deltaAnswer: false, method: '', sortOrder: '0', isActive: true })
const ranges = ref<RangeRow[]>([])
const saving = ref(false)
const s = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v))
watch(open, (o) => {
  if (!o) return
  const x = props.test
  Object.assign(form, {
    code: x?.code ?? '',
    name: x?.name ?? '',
    unit: x?.unit ?? '',
    resultType: x?.resultType ?? 'NUMBER',
    options: (x?.options ?? []).join(', '),
    positiveAnswers: (x?.positiveAnswers ?? []).join(', '),
    decimals: s(x?.decimals ?? 1),
    deltaPercent: s(x?.deltaPercent),
    deltaAbsolute: s(x?.deltaAbsolute),
    deltaDays: s(x?.deltaDays),
    deltaAnswer: x?.deltaAnswer ?? false,
    method: x?.method ?? '',
    sortOrder: s(x?.sortOrder ?? 0),
    isActive: x?.isActive ?? true,
  })
  ranges.value = (x?.ranges ?? []).map((r) => ({
    gender: r.gender ?? '',
    ageFrom: r.ageFromMonths === null ? '' : String(r.ageFromMonths / 12),
    ageTo: r.ageToMonths === null ? '' : String(r.ageToMonths / 12),
    low: s(r.low),
    high: s(r.high),
    criticalLow: s(r.criticalLow),
    criticalHigh: s(r.criticalHigh),
    normalText: r.normalText ?? '',
    label: r.label ?? '',
  }))
})
const addRange = () => ranges.value.push({ gender: '', ageFrom: '', ageTo: '', low: '', high: '', criticalLow: '', criticalHigh: '', normalText: '', label: '' })
const n = (v: string) => (String(v).trim() === '' ? null : Number(String(v).replace(',', '.')))
const list = (v: string) => v.split(',').map((o) => o.trim()).filter(Boolean)
const months = (years: string) => (String(years).trim() === '' ? null : Math.round(Number(String(years).replace(',', '.')) * 12))
const typeItems = computed(() => (['NUMBER', 'TEXT', 'OPTION'] as const).map((v) => ({ value: v, label: t(`laboratory.tests.type.${v}`) })))
const genderItems = computed(() => [
  { value: '', label: t('laboratory.tests.anySex') },
  { value: 'MALE', label: t('enums.gender.MALE') },
  { value: 'FEMALE', label: t('enums.gender.FEMALE') },
])
async function save() {
  const body = {
    code: form.code.trim(),
    name: form.name.trim(),
    unit: form.unit.trim() || null,
    resultType: form.resultType,
    options: form.resultType === 'OPTION' ? list(form.options) : [],
    positiveAnswers: form.resultType === 'NUMBER' ? [] : list(form.positiveAnswers),
    decimals: Number(form.decimals) || 0,
    deltaPercent: form.resultType === 'NUMBER' ? n(form.deltaPercent) : null,
    deltaAbsolute: form.resultType === 'NUMBER' ? n(form.deltaAbsolute) : null,
    deltaDays: n(form.deltaDays),
    deltaAnswer: form.resultType !== 'NUMBER' && form.deltaAnswer,
    method: form.method.trim() || null,
    sortOrder: Number(form.sortOrder) || 0,
    isActive: form.isActive,
    ranges: ranges.value.map(
      (r): Omit<LabTestRange, 'id'> => ({
        gender: (r.gender || null) as LabTestRange['gender'],
        ageFromMonths: months(r.ageFrom),
        ageToMonths: months(r.ageTo),
        low: n(r.low),
        high: n(r.high),
        criticalLow: n(r.criticalLow),
        criticalHigh: n(r.criticalHigh),
        normalText: r.normalText.trim() || null,
        label: r.label.trim() || null,
      }),
    ),
  }
  if (!body.code || !body.name) {
    toast.add({ title: t('laboratory.tests.codeNameRequired'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    if (props.test) await api.patch(`/lab-tests/${props.test.id}`, body)
    else await api.post('/lab-tests', body)
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('saved')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="props.test ? t('laboratory.tests.edit') : t('laboratory.tests.create')" :ui="{ content: 'sm:max-w-4xl' }">
    <template #body>
      <div class="space-y-4">
        <div class="grid gap-3 sm:grid-cols-4">
          <UFormField :label="t('laboratory.tests.code')" required><UInput v-model="form.code" class="w-full" placeholder="HGB" /></UFormField>
          <UFormField :label="t('laboratory.tests.name')" required class="sm:col-span-2"><UInput v-model="form.name" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.reports.unit')"><UInput v-model="form.unit" class="w-full" placeholder="g/l" /></UFormField>
          <UFormField :label="t('laboratory.tests.resultType')"><USelect v-model="form.resultType" :items="typeItems" class="w-full" /></UFormField>
          <UFormField v-if="form.resultType === 'NUMBER'" :label="t('laboratory.tests.decimals')"><UInput v-model="form.decimals" type="number" min="0" max="4" class="w-full" /></UFormField>
          <UFormField v-if="form.resultType === 'OPTION'" :label="t('laboratory.tests.options')" :hint="t('laboratory.tests.optionsHint')" class="sm:col-span-2">
            <UInput v-model="form.options" class="w-full" placeholder="Manfiy, Musbat" />
          </UFormField>
          <UFormField v-if="form.resultType !== 'NUMBER'" :label="t('laboratory.tests.positiveAnswers')" :help="t('laboratory.tests.positiveAnswersHint')" class="sm:col-span-2">
            <UInput v-model="form.positiveAnswers" class="w-full" />
          </UFormField>
          <UFormField :label="t('laboratory.tests.method')"><UInput v-model="form.method" class="w-full" /></UFormField>
          <UFormField :label="t('laboratory.tests.sortOrder')"><UInput v-model="form.sortOrder" type="number" min="0" class="w-full" /></UFormField>
          <UFormField :label="t('common.status')"><USwitch v-model="form.isActive" :label="form.isActive ? t('common.active') : t('common.inactive')" /></UFormField>
        </div>
        <div>
          <h4 class="text-sm font-semibold">{{ t('laboratory.delta.title') }}</h4>
          <p class="mb-2 text-xs text-muted">{{ t('laboratory.delta.hint') }}</p>
          <div class="grid items-end gap-3 sm:grid-cols-3">
            <template v-if="form.resultType === 'NUMBER'">
              <UFormField :label="t('laboratory.delta.percent')"><UInput v-model="form.deltaPercent" inputmode="decimal" class="w-full" /></UFormField>
              <UFormField :label="form.unit ? t('laboratory.delta.absoluteUnit', { unit: form.unit }) : t('laboratory.delta.absolute')"><UInput v-model="form.deltaAbsolute" inputmode="decimal" class="w-full" /></UFormField>
            </template>
            <USwitch v-else v-model="form.deltaAnswer" :label="t('laboratory.delta.answer')" class="sm:col-span-2" />
            <UFormField :label="t('laboratory.delta.days')"><UInput v-model="form.deltaDays" type="number" min="1" class="w-full" /></UFormField>
          </div>
        </div>
        <div>
          <div class="mb-2 flex items-center justify-between">
            <h4 class="text-sm font-semibold">{{ t('laboratory.tests.ranges') }}</h4>
            <UButton size="xs" icon="i-lucide-plus" variant="soft" :label="t('laboratory.tests.addRange')" @click="addRange" />
          </div>
          <p class="mb-2 text-xs text-muted">{{ t('laboratory.tests.rangesHint') }}</p>
          <div class="overflow-x-auto">
            <table v-if="ranges.length" class="w-full text-xs">
              <thead class="text-left text-muted">
                <tr>
                  <th class="pr-1">{{ t('laboratory.tests.sex') }}</th>
                  <th class="pr-1">{{ t('laboratory.tests.ageFrom') }}</th>
                  <th class="pr-1">{{ t('laboratory.tests.ageTo') }}</th>
                  <template v-if="form.resultType === 'NUMBER'">
                    <th class="pr-1">{{ t('laboratory.tests.low') }}</th>
                    <th class="pr-1">{{ t('laboratory.tests.high') }}</th>
                    <th class="pr-1">{{ t('laboratory.tests.criticalLow') }}</th>
                    <th class="pr-1">{{ t('laboratory.tests.criticalHigh') }}</th>
                  </template>
                  <th v-else class="pr-1">{{ t('laboratory.tests.normalText') }}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                <tr v-for="(r, i) in ranges" :key="i">
                  <td class="py-1 pr-1"><USelect v-model="r.gender" :items="genderItems" size="xs" class="w-28" /></td>
                  <td class="py-1 pr-1"><UInput v-model="r.ageFrom" size="xs" class="w-16" /></td>
                  <td class="py-1 pr-1"><UInput v-model="r.ageTo" size="xs" class="w-16" /></td>
                  <template v-if="form.resultType === 'NUMBER'">
                    <td class="py-1 pr-1"><UInput v-model="r.low" size="xs" class="w-20" /></td>
                    <td class="py-1 pr-1"><UInput v-model="r.high" size="xs" class="w-20" /></td>
                    <td class="py-1 pr-1"><UInput v-model="r.criticalLow" size="xs" class="w-20" /></td>
                    <td class="py-1 pr-1"><UInput v-model="r.criticalHigh" size="xs" class="w-20" /></td>
                  </template>
                  <td v-else class="py-1 pr-1"><UInput v-model="r.normalText" size="xs" class="w-40" /></td>
                  <td class="py-1"><UButton size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('labControl.remove')" @click="ranges.splice(i, 1)" /></td>
                </tr>
              </tbody>
            </table>
          </div>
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
