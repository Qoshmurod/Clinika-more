<script setup lang="ts">
import type { RoleItem, TwoFactorPolicy } from '~/types/api'
import { ApiError } from '~/utils/api-error'

/** Settings: which account types and roles must use an authenticator app. Saved apart from the settings form. */
type AccountType = TwoFactorPolicy['accountTypes'][number]
const ACCOUNT_TYPES: AccountType[] = ['SUPER_ADMIN', 'DOCTOR', 'STAFF']
/** A larger difference makes right codes fail. */
const CLOCK_TOLERANCE_MS = 30_000

const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const labels = useLabels()
const { confirm } = useConfirm()

const policy = ref<TwoFactorPolicy | null>(null)
const roles = ref<RoleItem[]>([])
const error = ref<ApiError | null>(null)
const saving = ref(false)
const types = ref<AccountType[]>([])
const roleIds = ref<string[]>([])
const clockOff = ref(0)

function apply(p: TwoFactorPolicy) {
  policy.value = p
  types.value = [...p.accountTypes]
  roleIds.value = [...p.roleIds]
}
async function load() {
  error.value = null
  try {
    const sent = Date.now()
    const [p, r] = await Promise.all([api.get<TwoFactorPolicy>('/two-factor/policy'), api.get<RoleItem[]>('/roles')])
    // The answer was made somewhere between sending and now
    const server = new Date(p.serverTime).getTime()
    const off = server < sent ? sent - server : Math.max(0, server - Date.now())
    clockOff.value = off > CLOCK_TOLERANCE_MS ? Math.max(1, Math.round(off / 60_000)) : 0
    roles.value = r
    apply(p)
  } catch (e) {
    error.value = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR', String(e))
  }
}
onMounted(load)

const covers = (row: TwoFactorPolicy['coverage'][number], a: AccountType[], b: string[]) => a.includes(row.accountType) || (!!row.roleId && b.includes(row.roleId))
const count = (match: (row: TwoFactorPolicy['coverage'][number]) => boolean) => {
  const rows = policy.value?.coverage.filter(match) ?? []
  const sum = (key: 'total' | 'enabled') => rows.reduce((n, r) => n + r[key], 0)
  return { total: sum('total'), enabled: sum('enabled') }
}
const rows = computed(() => [
  ...ACCOUNT_TYPES.map((type) => ({ id: type as string, label: t('twoFactor.allOf', { type: labels.role(type) }), on: types.value.includes(type), ...count((r) => r.accountType === type) })),
  ...roles.value.map((r) => ({ id: r.id, label: r.name, on: roleIds.value.includes(r.id), ...count((c) => c.roleId === r.id) })),
])
function toggle(id: string, on: boolean) {
  const type = ACCOUNT_TYPES.find((x) => x === id)
  if (type) types.value = on ? [...types.value, type] : types.value.filter((x) => x !== type)
  else roleIds.value = on ? [...roleIds.value, id] : roleIds.value.filter((x) => x !== id)
}
const dirty = computed(
  () => !!policy.value && ([...types.value].sort().join() !== [...policy.value.accountTypes].sort().join() || [...roleIds.value].sort().join() !== [...policy.value.roleIds].sort().join()),
)

async function save() {
  const before = policy.value
  if (!before) return
  // People who will have to connect an app at their next click
  const { total, enabled } = count((r) => covers(r, types.value, roleIds.value) && !covers(r, before.accountTypes, before.roleIds))
  if (total > enabled) {
    const res = await confirm({
      title: t('twoFactor.policyConfirmTitle'),
      description: t('twoFactor.policyConfirm', { count: total - enabled }),
      color: 'warning',
      confirmLabel: t('common.save'),
    })
    if (!res.confirmed) return
  }
  saving.value = true
  try {
    apply(await api.put<TwoFactorPolicy>('/two-factor/policy', { accountTypes: types.value, roleIds: roleIds.value }))
    toast.add({ title: t('twoFactor.policySaved'), color: 'success', icon: 'i-lucide-check' })
    await auth.reloadMe()
    if (auth.mustSetupTwoFactor) await navigateTo('/two-factor')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageSection :title="t('twoFactor.policyTitle')" :description="t('twoFactor.policyHint')" icon="i-lucide-shield-check">
    <ErrorState v-if="error" :error="error" @retry="load" />
    <USkeleton v-else-if="!policy" class="h-40" />
    <div v-else class="space-y-4">
      <UAlert v-if="clockOff" color="warning" variant="subtle" icon="i-lucide-clock-alert" :title="t('twoFactor.serverClock', { minutes: clockOff })" />
      <ul class="divide-y divide-default">
        <li v-for="row in rows" :key="row.id" class="flex items-center justify-between gap-4 py-2.5">
          <USwitch :model-value="row.on" :label="row.label" @update:model-value="toggle(row.id, $event)" />
          <span class="tabular shrink-0 text-sm text-muted">{{ t('twoFactor.coverage', { enabled: row.enabled, total: row.total }) }}</span>
        </li>
      </ul>
      <p class="text-xs text-muted">{{ t('twoFactor.kioskNote') }}</p>
      <div class="flex justify-end">
        <UButton icon="i-lucide-save" :disabled="!dirty" :loading="saving" :label="t('twoFactor.policySave')" @click="save" />
      </div>
    </div>
  </PageSection>
</template>
