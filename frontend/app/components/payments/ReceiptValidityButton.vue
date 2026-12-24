<script setup lang="ts">
import type { SystemSettings } from '~/types/api'

/** How many days a paid receipt can still be moved to today's queue: for those allowed to set it without all the settings. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()

const open = ref(false)
const days = ref(0)
const saving = ref(false)

async function show() {
  days.value = (await api.get<SystemSettings>('/settings')).receiptValidityDays ?? 0
  open.value = true
}
async function save() {
  saving.value = true
  try {
    await api.patch('/settings/receipt-validity', { days: days.value })
    toast.add({ title: t('receiptValidity.saved'), color: 'success' })
    open.value = false
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <template v-if="auth.canShared('PAYMENT_VALIDITY_SET')">
    <UButton color="neutral" variant="outline" icon="i-lucide-calendar-check" :label="t('receiptValidity.button')" @click="show" />
    <UModal v-model:open="open" :title="t('receiptValidity.button')">
      <template #body>
        <UFormField :label="t('receiptValidity.setting')" :help="t('receiptValidity.settingHint')">
          <UInputNumber v-model="days" :min="0" :max="365" :step="1" :step-snapping="false" class="w-full sm:w-48" />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="save" />
        </div>
      </template>
    </UModal>
  </template>
</template>
