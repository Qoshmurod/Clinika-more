<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { GuaranteeLetter, GuaranteeLetterKind } from '~/types/api'
import { GUARANTEE_LETTER_KINDS } from '~/types/api'

definePageMeta({ permissions: ['GUARANTEE_LETTERS_VIEW', 'GUARANTEE_LETTERS_UPLOAD'], titleKey: 'nav.guaranteeLetters' })
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDateTime } = useDate()
const { download } = useApiDownload()

const list = usePaginatedList<GuaranteeLetter, { kind: string | undefined }>('/guarantee-letters', { filters: { kind: 'TEMPLATE' } })
const sortHeader = useSortHeader(list)
const canUpload = computed(() => auth.can('GUARANTEE_LETTERS_UPLOAD'))
const uploadOpen = ref(false)

const tabs = computed(() => [
  { label: t('guaranteeLetters.tabs.TEMPLATE'), value: 'TEMPLATE', icon: 'i-lucide-layout-template' },
  { label: t('guaranteeLetters.tabs.LETTER'), value: 'LETTER', icon: 'i-lucide-mail-check' },
])
const kind = computed<GuaranteeLetterKind>({
  get: () => (GUARANTEE_LETTER_KINDS.includes(list.filters.kind as GuaranteeLetterKind) ? (list.filters.kind as GuaranteeLetterKind) : 'TEMPLATE'),
  set: (v) => {
    list.filters.kind = v
  },
})

const columns = computed<TableColumn<GuaranteeLetter>[]>(() => [
  { accessorKey: 'title', header: sortHeader(t('guaranteeLetters.titleLabel'), 'title') },
  { id: 'contract', header: t('guaranteeLetters.contract') },
  { accessorKey: 'note', header: t('guaranteeLetters.note') },
  { id: 'createdBy', header: t('guaranteeLetters.uploadedBy') },
  { accessorKey: 'createdAt', header: sortHeader(t('common.date'), 'createdAt') },
  { id: 'actions', header: '' },
])

const sizeText = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/** Show the uploaded file: switch to its tab (the filter change reloads) or refresh the current one. */
function onUploaded(l: GuaranteeLetter) {
  if (l.kind !== kind.value) kind.value = l.kind
  else void list.refresh()
}

async function remove(l: GuaranteeLetter) {
  const r = await confirm({
    title: t('guaranteeLetters.delete'),
    description: t('guaranteeLetters.deleteConfirm', { title: l.title }),
    confirmLabel: t('guaranteeLetters.delete'),
    color: 'error',
    icon: 'i-lucide-trash-2',
  })
  if (!r.confirmed) return
  await api.del(`/guarantee-letters/${l.id}`)
  toast.add({ title: t('guaranteeLetters.deleted'), color: 'success', icon: 'i-lucide-check' })
  await list.refresh()
}
</script>

<template>
  <AppPage :title="t('nav.guaranteeLetters')" :description="t('guaranteeLetters.subtitle')">
    <UTabs v-model="kind" :items="tabs" :content="false" variant="link" class="mb-4" />
    <ListToolbar v-model:search="list.search.value" :search-placeholder="t('guaranteeLetters.searchPlaceholder')" :active-filters="0" @reset="list.search.value = ''">
      <template #actions>
        <UButton v-if="canUpload" icon="i-lucide-upload" :label="t('guaranteeLetters.upload')" @click="uploadOpen = true" />
      </template>
    </ListToolbar>
    <DataTable
      v-model:page="list.page.value"
      v-model:limit="list.limit.value"
      :data="list.items.value"
      :columns="columns"
      :loading="list.loading.value"
      :error="list.error.value"
      :meta="list.meta.value"
      :empty-title="t(`guaranteeLetters.empty.${kind}`)"
      empty-icon="i-lucide-files"
      @retry="list.refresh"
    >
      <template #title-cell="{ row }">
        <p class="font-medium text-highlighted">{{ row.original.title }}</p>
        <p class="text-xs text-muted">{{ row.original.fileName }} · {{ sizeText(row.original.fileSize) }}</p>
      </template>
      <template #contract-cell="{ row }">
        <template v-if="row.original.contract">
          <NuxtLink v-if="auth.can('CONTRACTS_VIEW')" :to="`/admin/org-contracts/${row.original.contract.id}`" class="hover:text-primary">
            <span class="font-mono text-xs font-semibold">{{ row.original.contract.contractNumber }}</span>
          </NuxtLink>
          <span v-else class="font-mono text-xs font-semibold">{{ row.original.contract.contractNumber }}</span>
          <p class="text-xs text-muted">{{ row.original.contract.organization }}</p>
        </template>
        <span v-else class="text-muted">—</span>
      </template>
      <template #note-cell="{ row }"><span class="line-clamp-2 max-w-64 text-muted">{{ row.original.note ?? '—' }}</span></template>
      <template #createdBy-cell="{ row }">{{ row.original.createdBy ? personName(row.original.createdBy) : '—' }}</template>
      <template #createdAt-cell="{ row }"><span class="tabular text-muted">{{ formatDateTime(row.original.createdAt) }}</span></template>
      <template #actions-cell="{ row }">
        <div class="flex justify-end gap-1">
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-lucide-download"
            :aria-label="t('guaranteeLetters.download')"
            @click="download(`/guarantee-letters/${row.original.id}/file`, undefined, row.original.fileName)"
          />
          <UButton v-if="canUpload" color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="t('guaranteeLetters.delete')" @click="remove(row.original)" />
        </div>
      </template>
    </DataTable>
    <LetterUploadModal v-model:open="uploadOpen" :kind="kind" @uploaded="onUploaded" />
  </AppPage>
</template>
