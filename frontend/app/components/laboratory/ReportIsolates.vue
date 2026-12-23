<script setup lang="ts">
import type { IsolateView, MicrobiologyCatalog, SensitivityCategory } from '~/types/lab'

/** Microorganisms found in a result, each with its antibiotic sensitivity. S / I / R is the laboratory's own reading. */
const props = withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false })
const isolates = defineModel<IsolateView[]>({ required: true })
const standard = defineModel<string>('standard', { required: true })
const { t } = useI18n()
const api = useApi()

const catalog = ref<MicrobiologyCatalog>({ organisms: [], antibiotics: [] })
onMounted(async () => {
  if (!props.disabled) catalog.value = await api.get<MicrobiologyCatalog>('/lab-microbiology')
})
const active = (list: { id: string; name: string; isActive: boolean }[]) => list.filter((x) => x.isActive).map((x) => ({ value: x.id, label: x.name }))
const organismItems = computed(() => active(catalog.value.organisms))
const antibioticItems = (i: IsolateView) => active(catalog.value.antibiotics).filter((a) => !i.sensitivities.some((s) => s.antibioticId === a.value))
const CATEGORIES: SensitivityCategory[] = ['S', 'I', 'R']
const categoryColor = { S: 'success', I: 'warning', R: 'error' } as const

const row = (antibioticId: string) => ({ antibioticId, antibioticName: catalog.value.antibiotics.find((a) => a.id === antibioticId)?.name ?? '', zoneMm: null, mic: null, category: null })
const addingOrganism = ref<string | undefined>()
watch(addingOrganism, (id) => {
  const o = catalog.value.organisms.find((x) => x.id === id)
  if (!o) return
  const panel = o.antibioticIds.filter((a) => catalog.value.antibiotics.some((x) => x.id === a && x.isActive))
  isolates.value.push({ organismId: o.id, organismName: o.name, quantity: null, note: null, sensitivities: panel.map(row) })
  void nextTick(() => (addingOrganism.value = undefined))
})
// The select keeps the last pick unless its bound value really changes, so it is set and then cleared.
const addingAntibiotic = ref<Record<number, string | undefined>>({})
function addAntibiotic(n: number, id: string | undefined) {
  if (!id) return
  isolates.value[n]?.sensitivities.push(row(id))
  addingAntibiotic.value[n] = id
  void nextTick(() => (addingAntibiotic.value[n] = undefined))
}
const zone = (v: string | number) => {
  const n = Number(String(v).trim().replace(',', '.'))
  return String(v).trim() === '' || Number.isNaN(n) ? null : n
}
</script>

<template>
  <div class="space-y-3">
    <p class="text-sm font-medium">{{ t('laboratory.microbiology.found') }}</p>
    <div v-for="(iso, n) in isolates" :key="n" class="space-y-2 rounded-lg border border-default p-3">
      <div class="flex flex-wrap items-center gap-2">
        <span class="min-w-40 flex-1 font-medium">{{ n + 1 }}. {{ iso.organismName }}</span>
        <template v-if="!disabled">
          <UInput :model-value="iso.quantity ?? ''" :maxlength="60" :placeholder="t('laboratory.microbiology.quantity')" :aria-label="t('laboratory.microbiology.quantity')" class="w-44" @update:model-value="(v) => (iso.quantity = v || null)" />
          <UInput :model-value="iso.note ?? ''" :maxlength="300" :placeholder="t('labControl.note')" :aria-label="t('labControl.note')" class="w-44" @update:model-value="(v) => (iso.note = v || null)" />
          <UButton size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('common.remove')" @click="isolates.splice(n, 1)" />
        </template>
        <span v-else class="text-sm text-muted">{{ [iso.quantity, iso.note].filter(Boolean).join(' · ') }}</span>
      </div>
      <div v-if="iso.sensitivities.length" class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="text-left text-xs text-muted">
            <tr>
              <th class="py-1 pr-2">{{ t('laboratory.microbiology.antibiotic') }}</th>
              <th class="py-1 pr-2">{{ t('laboratory.microbiology.zone') }}</th>
              <th class="py-1 pr-2">{{ t('laboratory.microbiology.mic') }}</th>
              <th class="py-1 pr-2">S / I / R</th>
              <th />
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="(s, k) in iso.sensitivities" :key="s.antibioticId">
              <td class="py-1.5 pr-2">{{ s.antibioticName }}</td>
              <template v-if="disabled">
                <td class="py-1.5 pr-2 tabular">{{ s.zoneMm ?? '' }}</td>
                <td class="py-1.5 pr-2 tabular">{{ s.mic ?? '' }}</td>
                <td class="py-1.5 pr-2"><UBadge v-if="s.category" :color="categoryColor[s.category]" variant="subtle" :label="s.category" /><span v-else>—</span></td>
                <td />
              </template>
              <template v-else>
                <td class="py-1.5 pr-2"><UInput :model-value="String(s.zoneMm ?? '')" inputmode="decimal" :aria-label="`${s.antibioticName}: ${t('laboratory.microbiology.zone')}`" class="w-20" @change="(e: Event) => (s.zoneMm = zone((e.target as HTMLInputElement).value))" /></td>
                <td class="py-1.5 pr-2"><UInput :model-value="s.mic ?? ''" :maxlength="20" :aria-label="`${s.antibioticName}: ${t('laboratory.microbiology.mic')}`" class="w-24" @update:model-value="(v) => (s.mic = v || null)" /></td>
                <td class="py-1.5 pr-2">
                  <div class="flex gap-1">
                    <UButton
                      v-for="c in CATEGORIES"
                      :key="c"
                      size="xs"
                      :color="s.category === c ? categoryColor[c] : 'neutral'"
                      :variant="s.category === c ? 'solid' : 'outline'"
                      :label="c"
                      :aria-pressed="s.category === c"
                      :aria-label="`${s.antibioticName}: ${c}`"
                      @click="s.category = s.category === c ? null : c"
                    />
                  </div>
                </td>
                <td class="py-1.5"><UButton size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('common.remove')" @click="iso.sensitivities.splice(k, 1)" /></td>
              </template>
            </tr>
          </tbody>
        </table>
      </div>
      <USelectMenu
        v-if="!disabled"
        :model-value="addingAntibiotic[n]"
        :items="antibioticItems(iso)"
        value-key="value"
        size="sm"
        :placeholder="t('laboratory.microbiology.addAntibiotic')"
        class="w-full sm:w-72"
        @update:model-value="(id: string | undefined) => addAntibiotic(n, id)"
      />
    </div>
    <template v-if="!disabled">
      <USelectMenu v-model="addingOrganism" :items="organismItems" value-key="value" :placeholder="t('laboratory.microbiology.addOrganism')" class="w-full" />
      <p v-if="!organismItems.length" class="text-xs text-muted">{{ t('laboratory.microbiology.catalogEmpty') }}</p>
    </template>
    <UFormField v-if="isolates.some((i) => i.sensitivities.length)" :label="t('laboratory.microbiology.standard')">
      <UInput v-model="standard" :maxlength="200" :disabled="disabled" class="w-full" />
    </UFormField>
  </div>
</template>
