<script setup lang="ts">
import type { CertificateState, HygieneCertificate } from '~/types/hygiene'

/** Register of issued certificates: check a number or a person, see whose certificate ends soon, revoke. */
const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDate } = useDate()

const LIMIT = 50
const STATES: CertificateState[] = ['VALID', 'EXPIRING', 'EXPIRED', 'REVOKED']
const stateColor = { VALID: 'success', EXPIRING: 'warning', EXPIRED: 'neutral', REVOKED: 'error' } as const
const canRevoke = computed(() => auth.can('HYGIENE_TRAINING_APPROVE'))
const filter = reactive({ state: 'ALL', search: '' })
const stateItems = computed(() => [{ value: 'ALL', label: t('common.all') }, ...STATES.map((value) => ({ value, label: t(`hygiene.certificates.state.${value}`) }))])
const page = ref(1)
const total = ref(0)
const items = ref<HygieneCertificate[]>([])
const loading = ref(false)

let request = 0
async function load() {
  const current = ++request
  loading.value = true
  try {
    const res = await api.list<HygieneCertificate>('/hygiene-training/certificates', {
      state: filter.state === 'ALL' ? undefined : filter.state,
      search: filter.search || undefined,
      page: page.value,
      limit: LIMIT,
    })
    if (current !== request) return
    items.value = res.data
    total.value = res.meta?.total ?? res.data.length
  } finally {
    if (current === request) loading.value = false
  }
}
onMounted(load)
watch(page, load)
watchDebounced(filter, () => {
  if (page.value === 1) void load()
  else page.value = 1
}, { debounce: 300 })

async function revoke(c: HygieneCertificate) {
  const r = await confirm({
    title: t('hygiene.certificates.revokeTitle', { number: c.certificateNumber }),
    description: t('hygiene.certificates.revokeHint', { name: c.fullName }),
    color: 'error',
    inputLabel: t('laboratory.reports.reason'),
    inputRequired: true,
    inputMinLength: 2,
    inputMaxLength: 500,
    confirmLabel: t('hygiene.certificates.revoke'),
  })
  if (!r.confirmed) return
  await api.post(`/hygiene-training/certificates/${c.id}/revoke`, { reason: r.value })
  toast.add({ title: t('hygiene.certificates.revoked'), color: 'success', icon: 'i-lucide-check' })
  await load()
}
</script>

<template>
  <PageSection :title="t('hygiene.tabs.certificates')" icon="i-lucide-award">
    <template #actions>
      <UInput v-model="filter.search" size="sm" icon="i-lucide-search" :placeholder="t('hygiene.certificates.search')" />
      <USelect v-model="filter.state" size="sm" :items="stateItems" icon="i-lucide-filter" class="min-w-44" />
    </template>
    <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 4" :key="i" class="h-10" /></div>
    <EmptyState v-else-if="!items.length" icon="i-lucide-award" :title="t('hygiene.certificates.empty')" compact />
    <ul v-else class="divide-y divide-default">
      <li v-for="c in items" :key="c.id" class="flex flex-wrap items-center gap-3 py-2">
        <span class="w-28 shrink-0 font-mono font-semibold">{{ c.certificateNumber }}</span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-medium">{{ c.fullName }}</p>
          <p class="truncate text-xs text-muted">{{ [c.job, c.organization, c.programName].filter(Boolean).join(' · ') }}</p>
          <p v-if="c.revokeReason" class="text-xs text-error">{{ c.revokeReason }}</p>
        </div>
        <span class="text-xs text-muted">{{ formatDate(c.issuedOn) }} – {{ c.validUntil ? formatDate(c.validUntil) : t('hygiene.programs.noEnd') }}</span>
        <UBadge :color="stateColor[c.state]" variant="subtle" :label="t(`hygiene.certificates.state.${c.state}`)" />
        <template v-if="c.state !== 'REVOKED'">
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-printer" :aria-label="t('hygiene.certificates.print')" @click="api.openBlob(`/hygiene-training/groups/${c.groupId}/certificates/${c.id}`)" />
          <UButton v-if="canRevoke" size="xs" color="error" variant="ghost" icon="i-lucide-ban" :aria-label="t('hygiene.certificates.revoke')" @click="revoke(c)" />
        </template>
      </li>
    </ul>
    <UPagination v-if="total > LIMIT" v-model:page="page" :total="total" :items-per-page="LIMIT" class="mt-3" />
  </PageSection>
</template>
