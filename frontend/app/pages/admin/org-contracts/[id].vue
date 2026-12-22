<script setup lang="ts">
import type { ImportResult, OrgContract, OrgContractUploadResult } from '~/types/api'
import { ApiError } from '~/utils/api-error'
import { CLIENT_LIST_ACCEPT, DOCUMENT_ACCEPT } from '~/utils/constants'

definePageMeta({ permissions: ['CONTRACTS_VIEW'], titleKey: 'orgContracts.detail' })
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const api = useApi()
const branches = useBranchStore()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDateTime } = useDate()
const { download, downloading } = useApiDownload()
const { upload, uploading, checkSize } = useUpload()

const id = computed(() => String(route.params.id))
const contract = ref<OrgContract | null>(null)
const loading = ref(true)
const error = ref<ApiError | null>(null)
const editOpen = ref(false)
const tab = ref('clients')
const importResult = ref<ImportResult | null>(null)
const importOpen = ref(false)
const clientsTable = ref<{ refresh: () => Promise<void> } | null>(null)
const canManage = computed(() => auth.can('CONTRACTS_MANAGE'))

async function load() {
  loading.value = true
  error.value = null
  try {
    contract.value = await api.get<OrgContract>(`/organization-contracts/${id.value}`)
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  } finally {
    loading.value = false
  }
}
onMounted(load)

const tabs = computed(() => [
  { label: t('orgContracts.clients'), value: 'clients', icon: 'i-lucide-users', badge: contract.value?.clientsCount },
  ...(auth.can('PAYMENTS_VIEW') ? [{ label: t('orgContracts.payments'), value: 'payments', icon: 'i-lucide-wallet', badge: contract.value?.paymentsCount }] : []),
  { label: t('contractDocs.tab'), value: 'documents', icon: 'i-lucide-file-text' },
])

/** Hidden file input → multipart POST /:id/files with the given field. */
const fileInput = ref<HTMLInputElement | null>(null)
const pendingField = ref<'contract' | 'clients'>('contract')
function pickFile(field: 'contract' | 'clients') {
  pendingField.value = field
  if (!fileInput.value) return
  fileInput.value.accept = field === 'contract' ? DOCUMENT_ACCEPT : CLIENT_LIST_ACCEPT
  fileInput.value.value = ''
  fileInput.value.click()
}
async function onFilePicked(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file || !checkSize(file)) return
  const form = new FormData()
  form.append(pendingField.value, file)
  const r = await upload<OrgContractUploadResult>(`/organization-contracts/${id.value}/files`, form)
  contract.value = r.contract
  toast.add({ title: t('orgContracts.toast.fileUploaded'), color: 'success', icon: 'i-lucide-check' })
  if (r.import) {
    importResult.value = r.import
    importOpen.value = true
    await clientsTable.value?.refresh()
  }
}

async function remove() {
  const c = contract.value
  if (!c) return
  if (c.paymentsCount > 0) {
    toast.add({ title: t('orgContracts.deleteBlocked'), color: 'warning', icon: 'i-lucide-circle-alert' })
    return
  }
  const r = await confirm({
    title: t('orgContracts.delete'),
    description: t('orgContracts.deleteConfirm', { number: c.contractNumber }),
    confirmLabel: t('orgContracts.delete'),
    color: 'error',
    icon: 'i-lucide-trash-2',
  })
  if (!r.confirmed) return
  await api.del(`/organization-contracts/${c.id}`)
  toast.add({ title: t('orgContracts.toast.deleted'), color: 'success', icon: 'i-lucide-check' })
  await router.push('/admin/org-contracts')
}

async function onClientsChanged() {
  const fresh = await api.get<OrgContract>(`/organization-contracts/${id.value}`).catch(() => null)
  if (fresh) contract.value = fresh
}
</script>

<template>
  <AppPage :title="contract ? `${t('orgContracts.detail')} ${contract.contractNumber}` : t('orgContracts.detail')">
    <UButton to="/admin/org-contracts" color="neutral" variant="ghost" icon="i-lucide-arrow-left" :label="t('common.back')" class="-ml-2 mb-4" />
    <ErrorState v-if="error" :error="error" @retry="load" />
    <div v-else class="grid gap-6 xl:grid-cols-[360px_1fr]">
      <UCard>
        <div v-if="loading" class="space-y-3">
          <USkeleton v-for="i in 7" :key="i" class="h-6" />
        </div>
        <div v-else-if="contract">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="font-mono text-sm font-semibold text-muted">{{ contract.contractNumber }}</p>
              <p class="text-lg font-semibold text-highlighted">{{ contract.organization ?? '—' }}</p>
            </div>
            <OrgContractStatusBadge :contract="contract" />
          </div>
          <div class="mt-4 divide-y divide-default">
            <InfoRow :label="t('orgContracts.period')" icon="i-lucide-calendar-range"><OrgContractPeriod :contract="contract" /></InfoRow>
            <InfoRow :label="t('orgContracts.clients')" icon="i-lucide-users">
              {{ contract.clientsCount ? contract.clientsCount : t('orgContracts.openList') }}
            </InfoRow>
            <InfoRow :label="t('orgContracts.payments')" :value="contract.paymentsCount" icon="i-lucide-wallet" />
            <InfoRow :label="t('orgContracts.balance.title')" icon="i-lucide-banknote">
              <OrgContractBalance :balance="contract.balance" />
              <p v-if="contract.balance" class="mt-1 text-xs text-muted">{{ t('orgContracts.balance.alertAt', { n: contract.alertPercent }) }}</p>
            </InfoRow>
            <InfoRow :label="t('orgContracts.clientsFile')" :value="contract.clientsFileName" icon="i-lucide-sheet" />
            <InfoRow :label="t('orgContracts.note')" :value="contract.note" icon="i-lucide-sticky-note" />
            <InfoRow :label="t('orgContracts.createdBy')" :value="contract.createdBy ? personName(contract.createdBy) : null" icon="i-lucide-user" />
            <InfoRow :label="t('common.createdAt')" :value="formatDateTime(contract.createdAt)" icon="i-lucide-clock" />
          </div>

          <div class="mt-5 rounded-lg border border-default p-3">
            <p class="mb-2 flex items-center gap-2 text-sm font-medium text-highlighted">
              <UIcon name="i-lucide-file-text" class="size-4 text-muted" />{{ t('orgContracts.file') }}
            </p>
            <p v-if="contract.hasFile" class="truncate text-sm" :title="contract.fileName ?? ''">{{ contract.fileName }}</p>
            <p v-else class="text-sm text-muted">{{ t('orgContracts.noFile') }}</p>
            <div class="mt-3 flex flex-wrap gap-2">
              <UButton
                v-if="contract.hasFile"
                size="sm"
                color="neutral"
                variant="outline"
                icon="i-lucide-download"
                :loading="downloading"
                :label="t('orgContracts.download')"
                @click="download(`/organization-contracts/${contract.id}/file`, undefined, contract.fileName ?? 'shartnoma')"
              />
              <UButton
                v-if="canManage"
                size="sm"
                color="neutral"
                variant="outline"
                icon="i-lucide-file-up"
                :loading="uploading && pendingField === 'contract'"
                :label="contract.hasFile ? t('orgContracts.replaceFile') : t('orgContracts.uploadFile')"
                @click="pickFile('contract')"
              />
            </div>
          </div>

          <div v-if="canManage" class="mt-5 grid grid-cols-2 gap-2">
            <UButton color="neutral" variant="outline" icon="i-lucide-pencil" :label="t('common.edit')" block @click="editOpen = true" />
            <UButton color="error" variant="soft" icon="i-lucide-trash-2" :label="t('orgContracts.delete')" block @click="remove" />
          </div>
          <p v-if="canManage && contract.paymentsCount > 0" class="mt-2 text-xs text-muted">{{ t('orgContracts.deleteBlocked') }}</p>
        </div>
      </UCard>

      <div class="min-w-0">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
          <UTabs v-model="tab" :items="tabs" variant="link" :content="false" />
          <UButton
            v-if="canManage && tab === 'clients'"
            icon="i-lucide-list-plus"
            :loading="uploading && pendingField === 'clients'"
            :label="t('orgContracts.addList')"
            @click="pickFile('clients')"
          />
        </div>
        <template v-if="contract">
          <ContractClientsTable v-if="tab === 'clients'" ref="clientsTable" :contract-id="contract.id" :can-manage="canManage" @changed="onClientsChanged" />
          <PaymentsList v-else-if="tab === 'payments'" :contract-id="contract.id" />
          <BranchPrompt v-else-if="tab === 'documents' && branches.isAll" />
          <ContractDocuments v-else-if="tab === 'documents'" :contract-id="contract.id" :can-manage="canManage" />
        </template>
        <p v-if="contract && tab === 'clients' && canManage" class="mt-3 text-xs text-muted">{{ t('orgContracts.clientsFileHint') }}</p>
      </div>
    </div>
    <input ref="fileInput" type="file" class="hidden" @change="onFilePicked" >
    <OrgContractFormModal v-model:open="editOpen" :contract="contract" @updated="(c) => (contract = c)" />
    <ImportResultModal v-model:open="importOpen" :result="importResult" />
  </AppPage>
</template>
