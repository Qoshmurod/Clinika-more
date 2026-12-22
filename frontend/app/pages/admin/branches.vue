<script setup lang="ts">
import type { FormError, TableColumn } from '@nuxt/ui'
import type { ManagedBranch } from '~/types/api'
import { ApiError } from '~/utils/api-error'
import { formatUzPhone, normalizePhone, PHONE_PATTERN } from '~/utils/phone'

definePageMeta({ superAdmin: true, titleKey: 'nav.branches' })

const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { confirm } = useConfirm()
const store = useBranchStore()
const geo = useGeoStore()

const rows = ref<ManagedBranch[]>([])
const loading = ref(true)
const error = ref<ApiError | null>(null)
async function load() {
  loading.value = true
  error.value = null
  try {
    rows.value = await api.get<ManagedBranch[]>('/branches/manage')
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  void load()
  void geo.load().catch(() => undefined)
})

const columns = computed<TableColumn<ManagedBranch>[]>(() => [
  { accessorKey: 'name', header: t('branches.name') },
  { accessorKey: 'code', header: t('branches.code') },
  { id: 'address', header: t('person.address') },
  { accessorKey: 'phone', header: t('person.phone') },
  { accessorKey: 'staffCount', header: t('branches.staffCount') },
  { accessorKey: 'isActive', header: t('common.status') },
  { id: 'actions', header: '' },
])

// ─── Create / edit ───
interface BranchForm {
  name: string
  code: string
  regionId: number | undefined
  districtId: number | undefined
  address: string
  phone: string
}
const open = ref(false)
const editing = ref<ManagedBranch | null>(null)
const saving = ref(false)
const form = reactive<BranchForm>({ name: '', code: '', regionId: undefined, districtId: undefined, address: '', phone: '' })

function openForm(b: ManagedBranch | null) {
  editing.value = b
  Object.assign(form, {
    name: b?.name ?? '',
    code: b?.code ?? '',
    regionId: b?.regionId ?? undefined,
    districtId: b?.districtId ?? undefined,
    address: b?.address ?? '',
    phone: b?.phone ?? '',
  })
  open.value = true
}

function validate(s: BranchForm): FormError[] {
  const e: FormError[] = []
  if (!s.name.trim()) e.push({ name: 'name', message: t('validation.required') })
  if (!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(s.code.trim().toUpperCase())) e.push({ name: 'code', message: t('branches.codeRule') })
  if (s.phone.trim() && !PHONE_PATTERN.test(normalizePhone(s.phone))) e.push({ name: 'phone', message: t('validation.phone') })
  return e
}

async function refreshAll() {
  await Promise.all([load(), store.load().catch(() => undefined)])
}

async function save() {
  saving.value = true
  try {
    const body = {
      name: form.name.trim(),
      code: form.code.trim().toUpperCase(),
      regionId: form.regionId ?? null,
      districtId: form.districtId ?? null,
      address: form.address.trim() || null,
      phone: form.phone.trim() ? normalizePhone(form.phone) : null,
    }
    if (editing.value) await api.patch(`/branches/${editing.value.id}`, body)
    else await api.post('/branches', body)
    toast.add({ title: editing.value ? t('branches.updated') : t('branches.created'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    await refreshAll()
  } finally {
    saving.value = false
  }
}

async function setActive(b: ManagedBranch, isActive: boolean) {
  if (!isActive) {
    const r = await confirm({ title: t('branches.closeTitle', { name: b.name }), description: t('branches.closeDescription'), color: 'error', confirmLabel: t('branches.close') })
    if (!r.confirmed) return
  }
  await api.patch(`/branches/${b.id}`, { isActive })
  toast.add({ title: t('branches.updated'), color: 'success', icon: 'i-lucide-check' })
  await refreshAll()
}
</script>

<template>
  <AppPage :title="t('nav.branches')" :description="t('branches.subtitle')">
    <template #actions>
      <UButton icon="i-lucide-plus" :label="t('branches.create')" @click="openForm(null)" />
    </template>
    <DataTable :data="rows" :columns="columns" :loading="loading" :error="error" :paginate="false" empty-icon="i-lucide-hospital" @retry="load">
      <template #name-cell="{ row }">
        <span class="font-medium text-highlighted">{{ row.original.name }}</span>
        <UBadge v-if="row.original.isMain" size="sm" color="primary" variant="soft" class="ml-2">{{ t('branches.main') }}</UBadge>
      </template>
      <template #code-cell="{ row }"><UBadge color="neutral" variant="soft" class="font-mono">{{ row.original.code }}</UBadge></template>
      <template #address-cell="{ row }"><span class="line-clamp-2 max-w-80 whitespace-normal text-muted">{{ geo.fullAddress(row.original) ?? '—' }}</span></template>
      <template #phone-cell="{ row }"><span class="tabular">{{ row.original.phone ?? '—' }}</span></template>
      <template #isActive-cell="{ row }">
        <UBadge :color="row.original.isActive ? 'success' : 'neutral'" variant="subtle">{{ row.original.isActive ? t('branches.open') : t('branches.closed') }}</UBadge>
      </template>
      <template #actions-cell="{ row }">
        <div class="flex justify-end gap-1">
          <UTooltip v-if="row.original.isActive" :text="t('nav.display')">
            <UButton :to="{ path: '/display', query: { branch: row.original.code } }" target="_blank" color="neutral" variant="ghost" icon="i-lucide-monitor" :aria-label="t('nav.display')" />
          </UTooltip>
          <UButton color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="t('common.edit')" @click="openForm(row.original)" />
          <template v-if="!row.original.isMain">
            <UButton v-if="row.original.isActive" color="error" variant="ghost" icon="i-lucide-power" :aria-label="t('branches.close')" @click="setActive(row.original, false)" />
            <UButton v-else color="success" variant="ghost" icon="i-lucide-power" :aria-label="t('common.activate')" @click="setActive(row.original, true)" />
          </template>
        </div>
      </template>
    </DataTable>

    <UModal v-model:open="open" :title="editing ? t('branches.edit') : t('branches.create')">
      <template #body>
        <UForm id="branch-form" :state="form" :validate="validate" class="grid gap-4 sm:grid-cols-2" @submit="save">
          <UFormField :label="t('branches.name')" name="name" required>
            <UInput v-model="form.name" maxlength="150" class="w-full" />
          </UFormField>
          <UFormField :label="t('branches.code')" name="code" required :hint="t('branches.codeHint')">
            <UInput v-model="form.code" maxlength="20" class="w-full font-mono uppercase" />
          </UFormField>
          <RegionFields v-model:region="form.regionId" v-model:district="form.districtId" />
          <UFormField :label="t('person.address')" name="address" class="sm:col-span-2">
            <UTextarea v-model="form.address" :rows="2" maxlength="500" class="w-full" autoresize />
          </UFormField>
          <UFormField :label="t('person.phone')" name="phone">
            <UInput v-model="form.phone" type="tel" icon="i-lucide-phone" placeholder="+998 90 123 45 67" class="w-full" @blur="form.phone = form.phone.trim() ? formatUzPhone(form.phone) : ''" />
          </UFormField>
        </UForm>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton type="submit" form="branch-form" :loading="saving" icon="i-lucide-save" :label="t('common.save')" />
        </div>
      </template>
    </UModal>
  </AppPage>
</template>
