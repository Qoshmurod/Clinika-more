<script setup lang="ts">
import type { PermissionCatalogItem, PermissionCode } from '~/types/api'

/**
 * Permission checkboxes grouped by catalog section, with a per-section "select all".
 * `readonlyCodes` are shown checked + locked with a "from role" badge; `visibleCodes` limits the list (delegates).
 */
const props = withDefaults(
  defineProps<{
    catalog: PermissionCatalogItem[]
    readonlyCodes?: string[]
    visibleCodes?: string[]
    disabledCodes?: string[]
    lang?: string
    hideAll?: boolean
    disabled?: boolean
  }>(),
  { readonlyCodes: () => [], visibleCodes: undefined, disabledCodes: () => [], lang: 'uz', hideAll: false, disabled: false },
)
const codes = defineModel<PermissionCode[]>({ default: () => [] })
const emit = defineEmits<{ toggle: [code: PermissionCode, enabled: boolean] }>()
const { t } = useI18n()

const groups = computed(() => {
  const map = new Map<string, PermissionCatalogItem[]>()
  for (const item of props.catalog) {
    if (props.visibleCodes && !props.visibleCodes.includes(item.code)) continue
    if (!map.has(item.section)) map.set(item.section, [])
    map.get(item.section)!.push(item)
  }
  return [...map].map(([section, items]) => ({ section, items }))
})

const label = (c: PermissionCatalogItem) => {
  const byLang = props.lang === 'ru' ? c.labelRu : props.lang === 'en' ? c.labelEn : props.lang === 'tr' ? c.labelTr : c.labelUz
  return byLang || c.labelUz
}
const isLocked = (code: string) => props.readonlyCodes.includes(code)
const isEditable = (code: string) => !props.disabled && !isLocked(code) && !props.disabledCodes.includes(code)
const isChecked = (code: PermissionCode) => isLocked(code) || codes.value.includes(code)

function set(code: PermissionCode, enabled: boolean) {
  if (!isEditable(code)) return
  const has = codes.value.includes(code)
  if (enabled === has) return
  codes.value = enabled ? [...codes.value, code] : codes.value.filter((c) => c !== code)
  emit('toggle', code, enabled)
}

function sectionState(items: PermissionCatalogItem[]): boolean | 'indeterminate' {
  const editable = items.filter((i) => isEditable(i.code))
  if (!editable.length) return false
  const n = editable.filter((i) => codes.value.includes(i.code)).length
  return n === 0 ? false : n === editable.length ? true : 'indeterminate'
}

function setSection(items: PermissionCatalogItem[], enabled: boolean) {
  const editable = items.filter((i) => isEditable(i.code)).map((i) => i.code)
  const rest = codes.value.filter((c) => !editable.includes(c))
  codes.value = enabled ? [...rest, ...editable] : rest
}
</script>

<template>
  <div class="space-y-5">
    <section v-for="g in groups" :key="g.section" class="rounded-lg border border-default">
      <header class="flex items-center justify-between gap-2 border-b border-default bg-elevated/40 px-3 py-2">
        <h4 class="text-sm font-semibold text-highlighted">{{ t(`permissions.sections.${g.section}`) }}</h4>
        <UCheckbox
          v-if="!props.hideAll"
          :model-value="sectionState(g.items)"
          :disabled="!g.items.some((i) => isEditable(i.code))"
          :label="t('permissions.selectAll')"
          size="sm"
          @update:model-value="(v) => setSection(g.items, v === true)"
        />
      </header>
      <ul class="divide-y divide-default">
        <li v-for="item in g.items" :key="item.code" class="flex items-center justify-between gap-3 px-3 py-2">
          <UCheckbox
            :model-value="isChecked(item.code)"
            :disabled="!isEditable(item.code)"
            :label="label(item)"
            :description="item.code"
            @update:model-value="(v) => set(item.code, v === true)"
          />
          <div class="flex shrink-0 items-center gap-2">
            <UBadge v-if="isLocked(item.code)" color="neutral" variant="subtle" size="sm">{{ t('permissions.fromRole') }}</UBadge>
            <slot name="extra" :code="item.code" />
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>
