<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { ContractClient, Patient } from '~/types/api'

/** Client list of an organization contract: search, remove, add one patient (CONTRACTS_MANAGE). */
const props = defineProps<{ contractId: string; canManage?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDate } = useDate()

const list = usePaginatedList<ContractClient>(() => `/organization-contracts/${props.contractId}/clients`, {
  syncRoute: false,
  sortBy: 'lastName',
  sortOrder: 'ASC',
})
const sortHeader = useSortHeader(list)
defineExpose({ refresh: list.refresh })

const columns = computed<TableColumn<ContractClient>[]>(() => [
  { id: 'name', header: sortHeader(t('patients.patient'), 'lastName') },
  { accessorKey: 'patientCode', header: t('patients.code') },
  { accessorKey: 'phone', header: t('person.phone') },
  { accessorKey: 'birthDate', header: t('person.birthDate') },
  { accessorKey: 'position', header: sortHeader(t('orgContracts.position'), 'position') },
  ...(props.canManage ? [{ id: 'actions', header: '' }] : []),
])

async function remove(c: ContractClient) {
  const r = await confirm({
    title: t('orgContracts.removeClient'),
    description: t('orgContracts.removeClientConfirm', { name: personName(c, true) }),
    confirmLabel: t('orgContracts.removeClient'),
    color: 'error',
    icon: 'i-lucide-user-minus',
  })
  if (!r.confirmed) return
  await api.del(`/organization-contracts/${props.contractId}/clients/${c.id}`)
  toast.add({ title: t('orgContracts.toast.clientRemoved'), color: 'success', icon: 'i-lucide-check' })
  await list.refresh()
  emit('changed')
}

// ── add one patient ──
const canAdd = computed(() => !!props.canManage && auth.can('PATIENTS_VIEW'))
const addOpen = ref(false)
const search = ref('')
const results = ref<Patient[]>([])
const searching = ref(false)
const picked = ref<Patient | null>(null)
const position = ref('')
const adding = ref(false)

function openAdd() {
  search.value = ''
  results.value = []
  picked.value = null
  position.value = ''
  addOpen.value = true
}

const runSearch = useDebounceFn(async () => {
  const q = search.value.trim()
  if (q.length < 2) {
    results.value = []
    return
  }
  searching.value = true
  try {
    results.value = (await api.list<Patient>('/patients', { search: q, limit: 8 })).data
  } catch {
    results.value = []
  } finally {
    searching.value = false
  }
}, 350)
watch(search, () => runSearch())

async function add() {
  if (!picked.value) return
  adding.value = true
  try {
    await api.post(`/organization-contracts/${props.contractId}/clients`, { patientId: picked.value.id, position: position.value.trim() || null })
    toast.add({ title: t('orgContracts.toast.clientAdded'), color: 'success', icon: 'i-lucide-check' })
    addOpen.value = false
    await list.refresh()
    emit('changed')
  } finally {
    adding.value = false
  }
}
</script>

<template>
  <div>
    <ListToolbar v-model:search="list.search.value" :search-placeholder="t('orgContracts.clientsSearch')" :active-filters="0" @reset="list.resetFilters">
      <template #actions>
        <UButton v-if="canAdd" icon="i-lucide-user-plus" color="neutral" variant="outline" :label="t('orgContracts.addClient')" @click="openAdd" />
        <span v-else-if="props.canManage" class="text-xs text-muted">{{ t('orgContracts.addClientNeedsPatients') }}</span>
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
      :empty-title="t('orgContracts.clientsEmpty')"
      empty-icon="i-lucide-users"
      @retry="list.refresh"
    >
      <template #name-cell="{ row }">
        <NuxtLink v-if="auth.can('PATIENTS_VIEW')" :to="`/admin/patients/${row.original.patientId}`" class="font-medium text-highlighted hover:text-primary">
          {{ personName(row.original, true) }}
        </NuxtLink>
        <span v-else class="font-medium text-highlighted">{{ personName(row.original, true) }}</span>
      </template>
      <template #patientCode-cell="{ row }">
        <UBadge color="neutral" variant="soft" class="font-mono">{{ row.original.patientCode }}</UBadge>
      </template>
      <template #phone-cell="{ row }"><span class="tabular">{{ row.original.phone ?? '—' }}</span></template>
      <template #birthDate-cell="{ row }"><span class="tabular">{{ formatDate(row.original.birthDate) }}</span></template>
      <template #position-cell="{ row }">{{ row.original.position ?? '—' }}</template>
      <template #actions-cell="{ row }">
        <div class="flex justify-end">
          <UButton color="error" variant="ghost" icon="i-lucide-user-minus" :aria-label="t('orgContracts.removeClient')" @click.stop="remove(row.original)" />
        </div>
      </template>
    </DataTable>

    <UModal v-model:open="addOpen" :title="t('orgContracts.addClientTitle')">
      <template #body>
        <div class="space-y-4">
          <div v-if="picked" class="flex items-center justify-between gap-3 rounded-lg border border-primary bg-primary/5 p-3">
            <div class="min-w-0">
              <p class="truncate font-medium">{{ personName(picked, true) }}</p>
              <p class="text-xs text-muted">{{ picked.patientCode }} · {{ picked.phone ?? '—' }}</p>
            </div>
            <UButton color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('common.clear')" @click="picked = null" />
          </div>
          <template v-else>
            <UInput v-model="search" icon="i-lucide-search" :loading="searching" :placeholder="t('patients.searchPlaceholder')" class="w-full" autofocus />
            <ul v-if="results.length" class="divide-y divide-default rounded-lg border border-default">
              <li v-for="p in results" :key="p.id">
                <button type="button" class="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-elevated/50" @click="picked = p">
                  <span class="min-w-0">
                    <span class="block truncate font-medium">{{ personName(p, true) }}</span>
                    <span class="block text-xs text-muted">{{ p.patientCode }} · {{ p.phone ?? '—' }} · {{ formatDate(p.birthDate) }}</span>
                  </span>
                  <UIcon name="i-lucide-chevron-right" class="size-4 shrink-0 text-dimmed" />
                </button>
              </li>
            </ul>
            <p v-else-if="search.trim().length >= 2 && !searching" class="text-sm text-muted">{{ t('patients.notFound') }}</p>
          </template>
          <UFormField :label="t('orgContracts.position')">
            <UInput v-model="position" :maxlength="150" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="addOpen = false" />
          <UButton icon="i-lucide-user-plus" :disabled="!picked" :loading="adding" :label="t('orgContracts.addClient')" @click="add" />
        </div>
      </template>
    </UModal>
  </div>
</template>
