<script setup lang="ts">
import type { NoteField, NoteForm } from '~/types/medical-records'
import { isDiagnosisCode, NOTE_FIELDS } from '~/types/medical-records'

/** Inputs of a visit note; the same ones are used for templates. */
const form = defineModel<NoteForm>({ required: true })
const { t } = useI18n()
const rows: Partial<Record<NoteField, number>> = { complaint: 2, anamnesis: 2, findings: 3, diagnosis: 2, recommendations: 3 }
const codeError = computed(() => (form.value.diagnosisCode.trim() && !isDiagnosisCode(form.value.diagnosisCode) ? t('medicalRecords.codeError') : undefined))
</script>

<template>
  <div class="space-y-4">
    <template v-for="f in NOTE_FIELDS" :key="f">
      <UFormField v-if="f === 'diagnosisCode'" :label="t('medicalRecords.fields.diagnosisCode')" :hint="t('medicalRecords.codeHint')" :error="codeError">
        <UInput v-model="form.diagnosisCode" maxlength="6" class="w-32 font-mono uppercase" placeholder="I10" />
      </UFormField>
      <UFormField v-else :label="t(`medicalRecords.fields.${f}`)">
        <UTextarea v-model="form[f]" :rows="rows[f]" :maxlength="10000" class="w-full" autoresize :maxrows="12" />
      </UFormField>
    </template>
  </div>
</template>
