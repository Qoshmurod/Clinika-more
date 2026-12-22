<script setup lang="ts">
import type { AssignableRole, PermissionCatalogItem, PermissionCode, PermissionUserRow } from '~/types/api'
import { ApiError } from '~/utils/api-error'

definePageMeta({ grantor: true, titleKey: 'nav.permissions' })

const { t, locale } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const labels = useLabels()

const list = usePaginatedList<PermissionUserRow>('/permissions/users', { syncRoute: false, limit: 20, sortBy: 'lastName', sortOrder: 'ASC' })
const catalog = ref<PermissionCatalogItem[]>([])
/** Roles this user may assign: a super admin all, a delegate those within its grantable codes. */
const assignableRoles = ref<AssignableRole[]>([])
const catalogError = ref<ApiError | null>(null)
async function loadCatalog() {
  catalogError.value = null
  try {
    ;[catalog.value, assignableRoles.value] = await Promise.all([
      api.get<PermissionCatalogItem[]>('/permissions/catalog'),
      api.get<AssignableRole[]>('/permissions/roles'),
    ])
  } catch (e) {
    catalogError.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  }
}
onMounted(loadCatalog)

const selectedId = ref<string | null>(null)
const selected = computed(() => list.items.value.find((u) => u.id === selectedId.value) ?? null)
const busy = ref<string | null>(null)

const direct = computed<PermissionCode[]>(() => selected.value?.grants.map((g) => g.permission) ?? [])
const grantFlag = (code: PermissionCode) => selected.value?.grants.find((g) => g.permission === code)?.canGrant ?? false
/** A delegate only sees and changes the codes it may grant. */
const visibleCodes = computed(() => (auth.isSuperAdmin ? undefined : auth.grantable))
const isSelf = computed(() => selected.value?.id === auth.user?.id)
/** Server rules: delegates cannot touch grants flagged can_grant, nor their own. */
const lockedCodes = computed(() => (auth.isSuperAdmin ? [] : (selected.value?.grants.filter((g) => g.canGrant).map((g) => g.permission as string) ?? [])))

/** USelect cannot hold null: '' stands for "no role". */
const NO_ROLE = ''
const roleItems = computed(() => [
  { label: t('permissions.noRole'), value: NO_ROLE },
  ...assignableRoles.value.map((r) => ({ label: r.name, value: r.id })),
])
/** A delegate may replace only a role it could assign itself (the server checks the same). */
const roleChangeable = computed(() => {
  if (!selected.value || (isSelf.value && !auth.isSuperAdmin)) return false
  return auth.isSuperAdmin || !selected.value.roleId || assignableRoles.value.some((r) => r.id === selected.value!.roleId)
})

async function setRole(value: string) {
  if (!selected.value) return
  const roleId = value === NO_ROLE ? null : value
  if (roleId === selected.value.roleId) return
  busy.value = 'role'
  try {
    const row = await api.put<PermissionUserRow>(`/permissions/users/${selected.value.id}/role`, { roleId })
    replaceRow(row)
    toast.add({ title: t('toast.roleAssigned'), color: 'success', icon: 'i-lucide-check' })
  } catch {
    void list.refresh()
  } finally {
    busy.value = null
  }
}

function replaceRow(row: PermissionUserRow) {
  const i = list.items.value.findIndex((u) => u.id === row.id)
  if (i >= 0) list.items.value.splice(i, 1, row)
}

async function update(code: PermissionCode, enabled: boolean, canGrant?: boolean) {
  if (!selected.value) return
  busy.value = code
  try {
    const body: { permission: PermissionCode; enabled: boolean; canGrant?: boolean } = { permission: code, enabled }
    if (canGrant !== undefined && auth.isSuperAdmin) body.canGrant = canGrant
    const row = await api.put<PermissionUserRow>(`/permissions/users/${selected.value.id}`, body)
    replaceRow(row)
    toast.add({ title: t('toast.permissionUpdated'), color: 'success', icon: 'i-lucide-check' })
  } catch {
    // useApi already toasted; reload the row from the server state
    void list.refresh()
  } finally {
    busy.value = null
  }
}

const name = (u: PermissionUserRow) => `${u.lastName} ${u.firstName}`.trim()
</script>

<template>
  <AppPage :title="t('nav.permissions')" :description="t('permissions.subtitle')">
    <ErrorState v-if="catalogError" :error="catalogError" @retry="loadCatalog" />
    <div v-else class="grid gap-4 lg:grid-cols-[22rem_1fr]">
      <UCard :ui="{ body: 'p-0 sm:p-0' }">
        <div class="border-b border-default p-3">
          <UInput v-model="list.search.value" icon="i-lucide-search" :placeholder="t('permissions.searchUser')" class="w-full" :aria-label="t('common.search')" />
        </div>
        <ErrorState v-if="list.error.value" compact :error="list.error.value" @retry="list.refresh" />
        <div v-else-if="list.loading.value && !list.items.value.length" class="space-y-2 p-3" aria-busy="true">
          <USkeleton v-for="i in 6" :key="i" class="h-11 w-full" />
        </div>
        <EmptyState v-else-if="list.isEmpty.value" compact icon="i-lucide-users" :title="t('permissions.noUsers')" />
        <ul v-else class="max-h-[60vh] divide-y divide-default overflow-y-auto">
          <li v-for="u in list.items.value" :key="u.id">
            <button
              type="button"
              class="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-elevated/60"
              :class="u.id === selectedId ? 'bg-elevated' : ''"
              :aria-pressed="u.id === selectedId"
              @click="selectedId = u.id"
            >
              <span class="min-w-0 leading-tight">
                <span class="block truncate font-medium text-highlighted">{{ name(u) }}</span>
                <span class="block truncate text-xs text-muted">{{ u.login }} · {{ u.roleName ?? labels.role(u.role) }}</span>
              </span>
              <UBadge v-if="u.grants.length" color="primary" variant="subtle" size="sm">+{{ u.grants.length }}</UBadge>
            </button>
          </li>
        </ul>
        <div v-if="list.meta.value.totalPages > 1" class="flex items-center justify-between border-t border-default p-2">
          <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-chevron-left" :disabled="list.page.value <= 1" :aria-label="t('common.back')" @click="list.page.value--" />
          <span class="text-xs text-muted tabular">{{ list.meta.value.page }} / {{ list.meta.value.totalPages }}</span>
          <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-chevron-right" :disabled="list.page.value >= list.meta.value.totalPages" :aria-label="t('common.next')" @click="list.page.value++" />
        </div>
      </UCard>

      <UCard>
        <EmptyState v-if="!selected" icon="i-lucide-key-round" :title="t('permissions.pickUser')" :description="t('permissions.pickUserHint')" />
        <template v-else>
          <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div class="leading-tight">
              <p class="text-lg font-semibold text-highlighted">{{ name(selected) }}</p>
              <p class="text-sm text-muted">{{ selected.login }} · {{ selected.roleName ?? t('permissions.noRole') }}</p>
            </div>
            <StatusBadge kind="role" :value="selected.role" />
          </div>
          <UAlert v-if="isSelf && !auth.isSuperAdmin" color="warning" variant="subtle" icon="i-lucide-info" :title="t('permissions.selfHint')" class="mb-4" />
          <UFormField
            v-else
            :label="t('permissions.role')"
            :help="roleChangeable ? undefined : t('permissions.roleLocked')"
            class="mb-4"
          >
            <USelect
              :model-value="selected.roleId ?? NO_ROLE"
              :items="roleChangeable ? roleItems : [{ label: selected.roleName ?? t('permissions.noRole'), value: selected.roleId ?? NO_ROLE }]"
              :disabled="!roleChangeable || !!busy"
              :loading="busy === 'role'"
              class="w-full sm:w-72"
              @update:model-value="(v: string) => setRole(v)"
            />
          </UFormField>
          <PermissionChecklist
            :model-value="direct"
            :catalog="catalog"
            :readonly-codes="selected.rolePermissions"
            :visible-codes="visibleCodes"
            :disabled-codes="lockedCodes"
            :disabled="!!busy || (isSelf && !auth.isSuperAdmin)"
            :lang="locale"
            hide-all
            @update:model-value="() => undefined"
            @toggle="(code, enabled) => update(code, enabled)"
          >
            <template #extra="{ code }">
              <USwitch
                v-if="auth.isSuperAdmin && direct.includes(code)"
                size="sm"
                :model-value="grantFlag(code)"
                :disabled="!!busy"
                :label="t('permissions.canGrant')"
                @update:model-value="(v: boolean) => update(code, true, v)"
              />
            </template>
          </PermissionChecklist>
        </template>
      </UCard>
    </div>
  </AppPage>
</template>
