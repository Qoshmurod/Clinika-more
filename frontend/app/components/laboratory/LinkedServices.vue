<script setup lang="ts">
import type { LinkableService, LinkedServiceRow } from '~/types/lab'

/** Lab services done for a site sample: what the reagent norms are written off for. */
const props = withDefaults(defineProps<{ known?: { id: string; name: string; stages: LinkableService['stages'] }[]; staged?: boolean; disabled?: boolean }>(), { known: () => [], staged: false, disabled: false })
const rows = defineModel<LinkedServiceRow[]>({ required: true })
const { t } = useI18n()
const api = useApi()

const linkable = ref<LinkableService[]>([])
onMounted(async () => {
  if (!props.disabled) linkable.value = await api.get<LinkableService[]>('/requirement-sets/services')
})
const find = (id: string) => linkable.value.find((s) => s.id === id) ?? props.known.find((s) => s.id === id)
const free = computed(() => linkable.value.filter((s) => !rows.value.some((r) => r.serviceId === s.id)).map((s) => ({ value: s.id, label: s.name })))
const stageItems = (id: string) => (find(id)?.stages ?? []).map((s, i, all) => ({ value: s.position, label: i === all.length - 1 ? t('labControl.stages.allDone') : `${s.position}. ${s.name}` }))

const adding = ref<string | undefined>()
watch(adding, (id) => {
  if (!id) return
  rows.value = [...rows.value, { serviceId: id, quantity: 1, stage: null }]
  void nextTick(() => (adding.value = undefined))
})
const set = (id: string, change: Partial<LinkedServiceRow>) => {
  rows.value = rows.value.map((r) => (r.serviceId === id ? { ...r, ...change } : r))
}
</script>

<template>
  <UFormField :label="t('laboratory.linkedServices.title')" :help="disabled ? undefined : t('laboratory.linkedServices.hint')">
    <p v-if="disabled && !rows.length" class="text-sm text-muted">—</p>
    <ul v-if="rows.length" class="mb-2 divide-y divide-default">
      <li v-for="r in rows" :key="r.serviceId" class="flex flex-wrap items-center gap-2 py-1.5 text-sm">
        <span class="min-w-40 flex-1 font-medium">{{ find(r.serviceId)?.name }}</span>
        <USelect
          v-if="staged && stageItems(r.serviceId).length"
          :model-value="r.stage ?? stageItems(r.serviceId).length"
          :items="stageItems(r.serviceId)"
          :disabled="disabled"
          :aria-label="t('labControl.stages.resultAt')"
          class="w-48"
          @update:model-value="(v) => set(r.serviceId, { stage: v >= stageItems(r.serviceId).length ? null : v })"
        />
        <UInputNumber :model-value="r.quantity" :min="1" :max="100" :disabled="disabled" :aria-label="t('laboratory.linkedServices.quantity')" class="w-28" @update:model-value="(v) => set(r.serviceId, { quantity: v ?? 1 })" />
        <UButton v-if="!disabled" size="xs" color="error" variant="ghost" icon="i-lucide-x" :aria-label="t('common.remove')" @click="rows = rows.filter((x) => x.serviceId !== r.serviceId)" />
      </li>
    </ul>
    <USelectMenu v-if="!disabled" v-model="adding" :items="free" value-key="value" :placeholder="t('laboratory.linkedServices.add')" class="w-full" />
  </UFormField>
</template>
