<script setup lang="ts">
import type { MedicalNote } from '~/types/medical-records'

/** A visit note as text: filled fields, who signed it, and its addenda. */
const props = defineProps<{ note: MedicalNote }>()
const { t } = useI18n()
const { formatDateTime } = useDate()

const fields = computed(() =>
  (['complaint', 'anamnesis', 'findings', 'diagnosis', 'recommendations'] as const)
    .map((key) => ({ key, text: key === 'diagnosis' ? [props.note.diagnosisCode, props.note.diagnosis].filter(Boolean).join(' — ') : props.note[key] }))
    .filter((f) => f.text),
)
</script>

<template>
  <div class="space-y-3 text-sm">
    <div v-for="f in fields" :key="f.key">
      <p class="text-xs font-medium text-muted">{{ t(`medicalRecords.fields.${f.key}`) }}</p>
      <p class="whitespace-pre-wrap break-words text-highlighted">{{ f.text }}</p>
    </div>
    <div v-for="a in props.note.addenda" :key="a.id" class="border-l-2 border-info pl-3">
      <p class="text-xs font-medium text-muted">{{ t('medicalRecords.addendum') }} · {{ a.author }} · {{ formatDateTime(a.createdAt) }}</p>
      <p class="whitespace-pre-wrap break-words text-highlighted">{{ a.text }}</p>
    </div>
    <p v-if="props.note.signedAt" class="flex items-center gap-1.5 text-xs text-muted">
      <UIcon name="i-lucide-lock" class="size-3.5 shrink-0" />
      {{ t('medicalRecords.signedBy', { name: props.note.signedBy ?? '', time: formatDateTime(props.note.signedAt) }) }}
    </p>
  </div>
</template>
