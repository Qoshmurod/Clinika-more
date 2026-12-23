<script setup lang="ts">
import type { FormError, DropdownMenuItem, TableColumn } from '@nuxt/ui'
import type { PersonState } from '~/components/forms/PersonFields.vue'
import type { Role, RoleItem, User, UserStatus, WorkSchedule } from '~/types/api'
import { defaultSchedule } from '~/utils/schedule'
import { emptyPerson, personToState, stateToPayload, validatePerson } from '~/utils/person'

definePageMeta({ permissions: ['STAFF_VIEW'], titleKey: 'nav.staff' })

const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const labels = useLabels()
const { confirm } = useConfirm()
const { formatDateTime } = useDate()
const lookups = useLookupOptions()
const branches = useBranchStore()

const list = usePaginatedList<User, { role: string | undefined; status: string | undefined }>('/users', {
  filters: { role: undefined, status: undefined },
})
const sortHeader = useSortHeader(list)
const canManage = computed(() => auth.can('STAFF_MANAGE'))
/** Account types the actor may assign: SUPER_ADMIN is super-admin-only (spec §3.6). */
const typeOptions = computed(() => labels.roleOptions.value.filter((o) => auth.isSuperAdmin || o.value !== 'SUPER_ADMIN'))
/** Dynamic permission roles (super admin assigns them; `roleId` is rejected for others). */
const roles = ref<RoleItem[]>([])
const roleItems = computed(() => [{ value: NO_ROLE, label: t('staff.noRole') }, ...roles.value.map((r) => ({ value: r.id, label: r.name }))])
onMounted(() => {
  void lookups.store.loadServices().catch(() => undefined)
  void lookups.store.loadDepartments().catch(() => undefined)
  if (auth.isSuperAdmin) void api.get<RoleItem[]>('/roles').then((r) => (roles.value = r)).catch(() => undefined)
})
/** Only a super admin may touch a SUPER_ADMIN account. */
/** Backend rule: only a super admin may change the account type of a user who has a permission role (or direct grants). */
const typeLocked = computed(() => !auth.isSuperAdmin && !!editing.value?.roleId)
const editable = (u: User) => canManage.value && (auth.isSuperAdmin || u.role !== 'SUPER_ADMIN')
/** Payment departments: set by a super admin or a holder of PAYMENTS_VIEW_ALL (STAFF / DOCTOR accounts). */
const canSetDeps = computed(() => auth.isSuperAdmin || auth.can('PAYMENTS_VIEW_ALL'))
/** The current departments are sent back only once loaded, so a quick save never wipes them. */
const depsLoaded = ref(false)
const roleDepartmentIds = ref<string[]>([])
const roleDepartmentNames = computed(() =>
  roleDepartmentIds.value.map((id) => lookups.departmentOptions.value.find((o) => o.value === id)?.label ?? '').filter(Boolean).join(', '),
)

const columns = computed<TableColumn<User>[]>(() => [
  { id: 'name', header: sortHeader(t('staff.employee'), 'lastName') },
  { accessorKey: 'login', header: sortHeader(t('auth.login'), 'login') },
  { accessorKey: 'role', header: sortHeader(t('staff.role'), 'role') },
  ...(branches.isNetwork ? [{ accessorKey: 'branchId', header: t('branches.branch') }] : []),
  { accessorKey: 'phone', header: t('person.phone') },
  { accessorKey: 'status', header: t('common.status') },
  { accessorKey: 'lastLoginAt', header: t('staff.lastLogin') },
  { id: 'actions', header: '' },
])

// ─── Create / edit ───
interface StaffForm {
  login: string
  password: string
  role: Role
  branchId: string
  roleId: string
  status: UserStatus
  specialty: string
  roomNumber: string
  serviceIds: string[]
  workSchedule: WorkSchedule
  paymentDepartmentIds: string[]
}
/** Select value meaning "no permission role" (Nuxt UI selects cannot use null). */
const NO_ROLE = '__none__'
/** Select value meaning "head office" (no branch). */
const HEAD_OFFICE = '__head_office__'
/** Only a super admin places people in the head office; doctors and kiosks always work in a branch. */
const branchItems = computed(() => [
  ...((auth.isSuperAdmin && form.role === 'STAFF') || form.role === 'SUPER_ADMIN' || form.branchId === HEAD_OFFICE ? [{ value: HEAD_OFFICE, label: t('branches.headOffice') }] : []),
  ...branches.branches.filter((b) => b.isActive || b.id === editing.value?.branchId).map((b) => ({ value: b.id, label: b.name })),
])
/** Branch employees add people to their own branch only, so they do not see the field. */
const showBranch = computed(() => auth.isHeadOffice && branches.isNetwork && form.role !== 'SUPER_ADMIN')
const open = ref(false)
const editing = ref<User | null>(null)
const saving = ref(false)
const person = ref<PersonState>(emptyPerson())
const avatar = ref<string | null>(null)
const form = reactive<StaffForm>({ login: '', password: '', role: 'STAFF', branchId: '', roleId: NO_ROLE, status: 'ACTIVE', specialty: '', roomNumber: '', serviceIds: [], workSchedule: defaultSchedule(), paymentDepartmentIds: [] })
const state = computed(() => ({ ...form, ...person.value }))

function openForm(u: User | null) {
  editing.value = u
  person.value = u ? personToState(u) : emptyPerson()
  avatar.value = u?.avatar ?? null
  Object.assign(form, {
    login: u?.login ?? '',
    password: '',
    role: u?.role ?? 'STAFF',
    branchId: u ? (u.branchId ?? HEAD_OFFICE) : (branches.current?.id ?? ''),
    roleId: u?.roleId ?? NO_ROLE,
    status: u?.status ?? 'ACTIVE',
    specialty: u?.doctor?.specialty ?? '',
    roomNumber: u?.doctor?.roomNumber ?? '',
    serviceIds: u?.doctor?.services?.map((s) => s.id) ?? [],
    workSchedule: u?.doctor?.workSchedule ?? defaultSchedule(),
    paymentDepartmentIds: [],
  })
  roleDepartmentIds.value = []
  depsLoaded.value = !u
  if (u && canSetDeps.value) {
    void api
      .get<User>(`/users/${u.id}`)
      .then((full) => {
        if (editing.value?.id !== u.id) return
        form.paymentDepartmentIds = [...(full.departmentIds ?? [])]
        roleDepartmentIds.value = full.roleDepartmentIds ?? []
        depsLoaded.value = true
      })
      .catch(() => undefined)
  }
  open.value = true
}

function validate(): FormError[] {
  const e = validatePerson(person.value, t)
  if (!editing.value) {
    if (!/^[a-zA-Z0-9._-]{4,32}$/.test(form.login)) e.push({ name: 'login', message: t('staff.loginRule') })
    if (form.password.length < 6) e.push({ name: 'password', message: t('staff.passwordRule') })
  }
  if (showBranch.value && (!form.branchId || (form.role !== 'STAFF' && form.branchId === HEAD_OFFICE))) {
    e.push({ name: 'branchId', message: t('validation.required') })
  }
  if (form.role === 'DOCTOR' && !editing.value) {
    if (!form.specialty.trim()) e.push({ name: 'specialty', message: t('validation.required') })
    if (!form.roomNumber.trim()) e.push({ name: 'roomNumber', message: t('validation.required') })
  }
  return e
}

async function save() {
  saving.value = true
  try {
    const base = { ...stateToPayload(person.value, { profession: true }), avatar: avatar.value, role: form.role, status: form.status, ...(showBranch.value ? { branchId: form.branchId === HEAD_OFFICE ? null : form.branchId } : {}) }
    const deps =
      canSetDeps.value && depsLoaded.value && (form.role === 'STAFF' || form.role === 'DOCTOR') ? { paymentDepartmentIds: form.paymentDepartmentIds } : {}
    // roleId is super-admin-only and only meaningful for STAFF / DOCTOR accounts
    const roleId =
      auth.isSuperAdmin && (form.role === 'STAFF' || form.role === 'DOCTOR') ? { roleId: form.roleId === NO_ROLE ? null : form.roleId } : {}
    if (editing.value) {
      await api.patch(`/users/${editing.value.id}`, { ...base, ...roleId, ...deps })
      toast.add({ title: t('toast.employeeUpdated'), color: 'success', icon: 'i-lucide-check' })
    } else {
      await api.post('/users', {
        ...base,
        ...roleId,
        ...deps,
        login: form.login.trim(),
        password: form.password,
        doctor:
          form.role === 'DOCTOR'
            ? { specialty: form.specialty.trim(), roomNumber: form.roomNumber.trim(), workSchedule: form.workSchedule, serviceIds: form.serviceIds }
            : undefined,
      })
      toast.add({ title: t('toast.employeeCreated'), color: 'success', icon: 'i-lucide-check' })
    }
    open.value = false
    lookups.store.invalidate()
    void list.refresh()
  } finally {
    saving.value = false
  }
}

// ─── Reset password ───
const resetFor = ref<User | null>(null)
const newPassword = ref('')
const resetOpen = computed({
  get: () => !!resetFor.value,
  set: (v: boolean) => {
    if (!v) resetFor.value = null
  },
})
async function submitReset() {
  if (!resetFor.value) return
  await api.post(`/users/${resetFor.value.id}/reset-password`, { newPassword: newPassword.value })
  toast.add({ title: t('toast.passwordReset'), color: 'success', icon: 'i-lucide-check' })
  resetFor.value = null
  newPassword.value = ''
}

async function resetTwoFactor(u: User) {
  const r = await confirm({
    title: t('twoFactor.resetTitle', { name: personName(u) }),
    description: t('twoFactor.resetHint'),
    color: 'error',
    confirmLabel: t('twoFactor.reset'),
  })
  if (!r.confirmed) return
  await api.post(`/users/${u.id}/two-factor/reset`)
  toast.add({ title: t('twoFactor.resetDone'), color: 'success', icon: 'i-lucide-check' })
  void list.refresh()
}

async function deactivate(u: User) {
  const r = await confirm({ title: t('staff.deactivateTitle', { name: personName(u) }), description: t('staff.deactivateDescription'), color: 'error', confirmLabel: t('common.deactivate') })
  if (!r.confirmed) return
  await api.del(`/users/${u.id}`)
  toast.add({ title: t('toast.employeeDeactivated'), color: 'success', icon: 'i-lucide-check' })
  void list.refresh()
}

async function activate(u: User) {
  await api.patch(`/users/${u.id}`, { status: 'ACTIVE' })
  toast.add({ title: t('toast.employeeUpdated'), color: 'success', icon: 'i-lucide-check' })
  void list.refresh()
}

// ─── Login history ───
const historyFor = ref<User | null>(null)
const historyOpen = computed({
  get: () => !!historyFor.value,
  set: (v: boolean) => {
    if (!v) historyFor.value = null
  },
})

function rowActions(u: User): DropdownMenuItem[][] {
  const isSelf = u.id === auth.user?.id
  return [
    [
      ...(editable(u) ? [{ label: t('common.edit'), icon: 'i-lucide-pencil', onSelect: () => openForm(u) }] : []),
      ...(auth.isSuperAdmin ? [{ label: t('staff.resetPassword'), icon: 'i-lucide-key-round', onSelect: () => (resetFor.value = u) }] : []),
      ...(auth.isSuperAdmin && !isSelf && u.twoFactorEnabled ? [{ label: t('twoFactor.reset'), icon: 'i-lucide-shield-off', onSelect: () => void resetTwoFactor(u) }] : []),
      { label: t('profile.loginHistory'), icon: 'i-lucide-history', onSelect: () => (historyFor.value = u) },
    ],
    isSelf || !editable(u)
      ? []
      : u.status === 'ACTIVE'
        ? [{ label: t('common.deactivate'), icon: 'i-lucide-user-x', color: 'error' as const, onSelect: () => void deactivate(u) }]
        : [{ label: t('common.activate'), icon: 'i-lucide-user-check', color: 'success' as const, onSelect: () => void activate(u) }],
  ].filter((g) => g.length)
}
</script>

<template>
  <AppPage :title="t('nav.staff')" :description="t('staff.subtitle')">
    <ListToolbar v-model:search="list.search.value" :search-placeholder="t('staff.searchPlaceholder')" :active-filters="list.activeFilterCount.value" @reset="list.resetFilters">
      <template #filters>
        <FilterSelect v-model="list.filters.role" :items="labels.roleOptions.value" icon="i-lucide-shield" />
        <FilterSelect v-model="list.filters.status" :items="labels.userStatusOptions.value" icon="i-lucide-activity" />
      </template>
      <template #actions>
        <UButton v-if="canManage" icon="i-lucide-user-plus" :label="t('staff.create')" @click="openForm(null)" />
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
      empty-icon="i-lucide-id-card"
      @retry="list.refresh"
    >
      <template #name-cell="{ row }">
        <div class="flex items-center gap-3">
          <UAvatar :src="row.original.avatar ?? undefined" :alt="personName(row.original)" size="sm" />
          <div class="leading-tight">
            <p class="font-medium text-highlighted">{{ personName(row.original) }}</p>
            <p class="text-xs text-muted">
              <template v-if="row.original.doctor">{{ row.original.doctor.specialty }} · {{ t('queues.roomShort', { room: row.original.doctor.roomNumber }) }}</template>
              <template v-else>{{ row.original.profession ?? row.original.email ?? '' }}</template>
            </p>
          </div>
        </div>
      </template>
      <template #login-cell="{ row }"><code class="text-xs">{{ row.original.login }}</code></template>
      <template #role-cell="{ row }">
        <StatusBadge kind="role" :value="row.original.role" />
        <p v-if="row.original.roleName" class="mt-0.5 text-xs text-muted">{{ row.original.roleName }}</p>
      </template>
      <template #branchId-cell="{ row }">{{ row.original.branchId ? branches.nameOf(row.original.branchId) : t('branches.headOffice') }}</template>
      <template #phone-cell="{ row }"><span class="tabular">{{ row.original.phone ?? '—' }}</span></template>
      <template #status-cell="{ row }">
        <StatusBadge kind="user" :value="row.original.status" />
        <UBadge v-if="row.original.mustChangePassword" color="warning" variant="outline" size="sm" class="ml-1">{{ t('staff.mustChange') }}</UBadge>
        <UBadge v-if="row.original.twoFactorEnabled" color="success" variant="outline" size="sm" icon="i-lucide-shield-check" class="ml-1">{{ t('twoFactor.badge') }}</UBadge>
      </template>
      <template #lastLoginAt-cell="{ row }"><span class="tabular text-muted">{{ formatDateTime(row.original.lastLoginAt) }}</span></template>
      <template #actions-cell="{ row }">
        <div class="flex justify-end">
          <UDropdownMenu :items="rowActions(row.original)" :content="{ align: 'end' }">
            <UButton color="neutral" variant="ghost" icon="i-lucide-ellipsis-vertical" :aria-label="t('common.actions')" />
          </UDropdownMenu>
        </div>
      </template>
    </DataTable>

    <USlideover v-model:open="open" :title="editing ? t('staff.edit') : t('staff.create')" :ui="{ content: 'max-w-2xl' }">
      <template #body>
        <UForm id="staff-form" :state="state" :validate="validate" class="space-y-6" @submit="save">
          <AvatarUpload v-model="avatar" />
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField :label="t('staff.role')" name="role" required :hint="typeLocked ? t('staff.accountTypeLockedHint') : undefined">
              <USelect v-model="form.role" :items="typeOptions" class="w-full" :disabled="(!!editing && editing.role === 'DOCTOR') || typeLocked" />
            </UFormField>
            <UFormField v-if="showBranch" :label="t('branches.branch')" name="branchId" required :hint="editing?.role === 'DOCTOR' ? t('branches.doctorFixed') : undefined">
              <USelect v-model="form.branchId" :items="branchItems" :placeholder="t('common.select')" class="w-full" :disabled="editing?.role === 'DOCTOR'" />
            </UFormField>
            <UFormField v-if="auth.isSuperAdmin && (form.role === 'STAFF' || form.role === 'DOCTOR')" :label="t('staff.permissionRole')" name="roleId" :hint="t('staff.permissionRoleHint')">
              <USelect v-model="form.roleId" :items="roleItems" class="w-full" />
            </UFormField>
            <UFormField v-if="canSetDeps && (form.role === 'STAFF' || form.role === 'DOCTOR')" :label="t('staff.paymentDepartments')" name="paymentDepartmentIds" :hint="t('staff.paymentDepartmentsHint')" class="sm:col-span-2">
              <USelectMenu v-model="form.paymentDepartmentIds" :items="lookups.departmentOptions.value" value-key="value" multiple :disabled="!depsLoaded" :placeholder="t('staff.paymentDepartmentsNone')" class="w-full" />
              <p v-if="roleDepartmentNames" class="mt-1 text-xs text-muted">{{ t('staff.paymentDepartmentsFromRole') }}: {{ roleDepartmentNames }}</p>
            </UFormField>
            <UFormField :label="t('common.status')" name="status">
              <USelect v-model="form.status" :items="labels.userStatusOptions.value" class="w-full" />
            </UFormField>
            <template v-if="!editing">
              <UFormField :label="t('auth.login')" name="login" required :hint="t('staff.loginHint')">
                <UInput v-model="form.login" autocomplete="off" class="w-full font-mono" />
              </UFormField>
              <UFormField :label="t('auth.password')" name="password" required :hint="t('staff.passwordHint')">
                <UInput v-model="form.password" type="password" autocomplete="new-password" class="w-full" />
              </UFormField>
            </template>
          </div>
          <USeparator :label="t('staff.personal')" />
          <PersonFields v-model="person" show-profession />
          <template v-if="form.role === 'DOCTOR' && !editing">
            <USeparator :label="t('staff.doctorInfo')" />
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField :label="t('doctor.specialty')" name="specialty" required>
                <UInput v-model="form.specialty" class="w-full" :placeholder="t('doctor.specialtyPlaceholder')" />
              </UFormField>
              <UFormField :label="t('doctor.room')" name="roomNumber" required>
                <UInput v-model="form.roomNumber" class="w-full" icon="i-lucide-door-open" />
              </UFormField>
              <UFormField :label="t('doctor.services')" name="serviceIds" class="sm:col-span-2">
                <USelectMenu v-model="form.serviceIds" :items="lookups.serviceOptions.value" value-key="value" multiple :placeholder="t('common.select')" class="w-full" />
              </UFormField>
            </div>
            <UFormField :label="t('doctor.schedule')">
              <WorkScheduleEditor v-model="form.workSchedule" />
            </UFormField>
          </template>
          <UAlert v-if="editing?.role === 'DOCTOR'" color="info" variant="subtle" icon="i-lucide-info" :title="t('staff.doctorEditHint')" :actions="[{ label: t('nav.doctors'), to: '/admin/doctors' }]" />
        </UForm>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton type="submit" form="staff-form" :loading="saving" icon="i-lucide-save" :label="t('common.save')" />
        </div>
      </template>
    </USlideover>

    <UModal v-model:open="resetOpen" :title="t('staff.resetPasswordFor', { name: personName(resetFor) })" :description="t('staff.resetPasswordHint')">
      <template #body>
        <UFormField :label="t('password.new')">
          <UInput v-model="newPassword" type="password" autocomplete="new-password" class="w-full" />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="resetFor = null" />
          <UButton :disabled="newPassword.length < 6" icon="i-lucide-key-round" :label="t('staff.resetPassword')" @click="submitReset" />
        </div>
      </template>
    </UModal>

    <USlideover v-model:open="historyOpen" :title="t('staff.loginHistoryOf', { name: personName(historyFor) })" :ui="{ content: 'max-w-4xl' }">
      <template #body>
        <LoginHistoryTable v-if="historyFor" :path="`/users/${historyFor.id}/login-history`" />
      </template>
    </USlideover>
  </AppPage>
</template>
