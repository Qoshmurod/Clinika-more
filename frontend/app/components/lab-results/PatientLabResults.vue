<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { LabResult, PatientLabResults } from '~/types/api'
import { ApiError } from '~/utils/api-error'

/** A patient's lab result files: Telegram status, list, download, upload (LAB_RESULTS_MANAGE) and delete. */
const props = defineProps<{ patientId: string; patientName: string; phone: string | null }>()
const emit = defineEmits<{ count: [number] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDateTime } = useDate()
const { download } = useApiDownload()

const data = ref<PatientLabResults | null>(null)
const loading = ref(true)
const error = ref<ApiError | null>(null)
const uploadOpen = ref(false)
const canManage = computed(() => auth.can('LAB_RESULTS_MANAGE'))

async function load() {
  loading.value = true
  error.value = null
  try {
    data.value = await api.get<PatientLabResults>('/lab-results', { patientId: props.patientId }, { toastError: false })
    emit('count', data.value.items.length)
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  } finally {
    loading.value = false
  }
}
onMounted(load)

const columns = computed<TableColumn<LabResult>[]>(() => [
  { accessorKey: 'createdAt', header: t('common.date') },
  { accessorKey: 'title', header: t('labResults.titleLabel') },
  { accessorKey: 'ticketNumber', header: t('labResults.visit') },
  { id: 'delivery', header: 'Telegram' },
  { id: 'actions', header: '' },
])

const sizeText = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/** Sent → green; failed → red; otherwise whether the patient can still open it from the bot. */
function deliveryBadge(r: LabResult): { label: string; color: 'success' | 'error' | 'neutral'; icon: string } {
  if (r.delivery.sent > 0) return { label: t('labResults.delivery.sent'), color: 'success', icon: 'i-lucide-send' }
  if (r.delivery.failed > 0) return { label: t('labResults.delivery.failed'), color: 'error', icon: 'i-lucide-send-horizontal' }
  if (data.value?.telegramLinked) return { label: t('labResults.delivery.inBot'), color: 'neutral', icon: 'i-lucide-bot' }
  return { label: t('labResults.delivery.notLinked'), color: 'neutral', icon: 'i-lucide-bot-off' }
}

const canDelete = (r: LabResult) => canManage.value || (!!r.createdBy && r.createdBy.id === auth.user?.id)

async function remove(r: LabResult) {
  const res = await confirm({
    title: t('labResults.deleteTitle'),
    description: t('labResults.deleteConfirm', { title: r.title }),
    confirmLabel: t('labResults.delete'),
    color: 'error',
    icon: 'i-lucide-trash-2',
  })
  if (!res.confirmed) return
  await api.del(`/lab-results/${r.id}`)
  toast.add({ title: t('labResults.deleted'), color: 'success', icon: 'i-lucide-check' })
  await load()
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <UAlert
        v-if="!props.phone"
        class="min-w-0 flex-1"
        color="warning"
        variant="subtle"
        icon="i-lucide-phone-off"
        :title="t('labResults.noPhone')"
      />
      <UAlert
        v-else-if="data"
        class="min-w-0 flex-1"
        :color="data.telegramLinked ? 'success' : 'neutral'"
        variant="subtle"
        :icon="data.telegramLinked ? 'i-lucide-bot' : 'i-lucide-bot-off'"
        :title="data.telegramLinked ? t('labResults.linked', { phone: props.phone }) : t('labResults.notLinked', { phone: props.phone })"
        :description="t('labResults.phoneCheck')"
      />
      <UButton v-if="canManage" icon="i-lucide-upload" :label="t('labResults.upload')" class="shrink-0" @click="uploadOpen = true" />
    </div>
    <DataTable
      :data="data?.items ?? []"
      :columns="columns"
      :loading="loading"
      :error="error"
      :paginate="false"
      :skeleton-rows="3"
      :empty-title="t('labResults.empty')"
      empty-icon="i-lucide-flask-conical"
      @retry="load"
    >
      <template #createdAt-cell="{ row }">
        <p class="tabular text-muted">{{ formatDateTime(row.original.createdAt) }}</p>
        <p v-if="row.original.createdBy" class="text-xs text-muted">{{ t('labResults.uploadedBy') }}: {{ personName(row.original.createdBy) }}</p>
      </template>
      <template #title-cell="{ row }">
        <p class="font-medium text-highlighted">{{ row.original.title }}</p>
        <p class="text-xs text-muted">{{ row.original.fileName }} · {{ sizeText(row.original.fileSize) }}</p>
        <p v-if="row.original.note" class="mt-0.5 line-clamp-2 max-w-80 text-xs text-muted">{{ row.original.note }}</p>
        <div class="mt-1 flex flex-wrap gap-1">
          <UBadge v-if="row.original.awaitingPayment" color="warning" variant="subtle" size="sm" icon="i-lucide-wallet" :label="t('labResults.awaitingPayment')" />
          <UBadge v-if="row.original.releasedAt === null" color="info" variant="subtle" size="sm" icon="i-lucide-hourglass" :label="t('labResults.awaitingApproval')" />
        </div>
      </template>
      <template #ticketNumber-cell="{ row }">
        <span v-if="row.original.ticketNumber" class="font-mono font-semibold">{{ row.original.ticketNumber }}</span>
        <span v-else class="text-muted">—</span>
      </template>
      <template #delivery-cell="{ row }">
        <UBadge :color="deliveryBadge(row.original).color" variant="soft" :icon="deliveryBadge(row.original).icon">{{ deliveryBadge(row.original).label }}</UBadge>
        <UBadge v-if="row.original.sms" class="ml-1" :color="row.original.sms === 'FAILED' ? 'error' : 'success'" variant="soft" icon="i-lucide-message-square-text">{{ row.original.sms === 'FAILED' ? t('labResults.delivery.smsFailed') : row.original.sms === 'DELIVERED' ? t('labResults.delivery.smsDelivered') : t('labResults.delivery.smsSent') }}</UBadge>
      </template>
      <template #actions-cell="{ row }">
        <div class="flex justify-end gap-1">
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-lucide-download"
            :disabled="row.original.awaitingPayment && !auth.isSuperAdmin"
            :aria-label="t('labResults.download')"
            @click="download(`/lab-results/${row.original.id}/file`, undefined, row.original.fileName)"
          />
          <UButton v-if="canDelete(row.original)" color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="t('labResults.delete')" @click="remove(row.original)" />
        </div>
      </template>
    </DataTable>
    <PatientResultDynamics :patient-id="props.patientId" />
    <LabResultUploadModal v-if="canManage" v-model:open="uploadOpen" :patient-id="props.patientId" :patient-name="props.patientName" @uploaded="load" />
  </div>
</template>
