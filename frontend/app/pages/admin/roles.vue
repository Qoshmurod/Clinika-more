<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { PermissionCatalogItem, RoleItem } from '~/types/api'
import { ApiError } from '~/utils/api-error'

definePageMeta({ superAdmin: true, titleKey: 'nav.roles' })

const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { confirm } = useConfirm()

const roles = ref<RoleItem[]>([])
const catalog = ref<PermissionCatalogItem[]>([])
const loading = ref(true)
const error = ref<ApiError | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    const [r, c] = await Promise.all([api.get<RoleItem[]>('/roles'), api.get<PermissionCatalogItem[]>('/permissions/catalog')])
    roles.value = r
    catalog.value = c
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  } finally {
    loading.value = false
  }
}
onMounted(load)

const columns = computed<TableColumn<RoleItem>[]>(() => [
  { accessorKey: 'name', header: t('roles.name') },
  { accessorKey: 'description', header: t('common.description') },
  { id: 'permissions', header: t('roles.permissionCount') },
  { id: 'users', header: t('roles.userCount') },
  { id: 'actions', header: '' },
])

const formOpen = ref(false)
const editing = ref<RoleItem | null>(null)
function openForm(r: RoleItem | null) {
  editing.value = r
  formOpen.value = true
}

async function remove(r: RoleItem) {
  const res = await confirm({
    title: t('roles.deleteTitle', { name: r.name }),
    description: r.userCount > 0 ? t('roles.deleteDescriptionUsers', { count: r.userCount }) : t('roles.deleteDescription'),
    color: 'error',
    confirmLabel: t('roles.delete'),
  })
  if (!res.confirmed) return
  await api.del(`/roles/${r.id}`)
  toast.add({ title: t('toast.roleDeleted'), color: 'success', icon: 'i-lucide-check' })
  void load()
}
</script>

<template>
  <AppPage :title="t('nav.roles')" :description="t('roles.subtitle')">
    <div class="mb-4 flex justify-end">
      <UButton icon="i-lucide-plus" :label="t('roles.create')" @click="openForm(null)" />
    </div>
    <DataTable :data="roles" :columns="columns" :loading="loading" :error="error" :paginate="false" empty-icon="i-lucide-shield-user" :empty-title="t('roles.empty')" @retry="load">
      <template #name-cell="{ row }">
        <div class="flex items-center gap-2">
          <span class="font-medium text-highlighted">{{ row.original.name }}</span>
          <UBadge v-if="row.original.isSystem" color="neutral" variant="subtle" size="sm">{{ t('roles.system') }}</UBadge>
        </div>
      </template>
      <template #description-cell="{ row }"><span class="text-muted">{{ row.original.description ?? '—' }}</span></template>
      <template #permissions-cell="{ row }">
        <div class="flex items-center gap-2">
          <span class="tabular">{{ row.original.permissions.length }}</span>
          <UBadge v-if="row.original.grantable.length" color="primary" variant="subtle" size="sm" icon="i-lucide-share-2">
            {{ t('roles.grantableCount', { count: row.original.grantable.length }) }}
          </UBadge>
        </div>
      </template>
      <template #users-cell="{ row }"><span class="tabular">{{ row.original.userCount }}</span></template>
      <template #actions-cell="{ row }">
        <div class="flex justify-end gap-1">
          <UButton color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="t('common.edit')" @click="openForm(row.original)" />
          <UButton color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="t('roles.delete')" @click="remove(row.original)" />
        </div>
      </template>
    </DataTable>
    <RoleFormModal v-model:open="formOpen" :role="editing" :catalog="catalog" @saved="load" />
  </AppPage>
</template>
