<script setup lang="ts">
definePageMeta({ permissions: ['SERVICES_VIEW', 'SERVICES_MANAGE'], titleKey: 'nav.servicePackages' })

interface PackageView {
  id: string
  code: string
  name: string
  price: number
  description: string | null
  isActive: boolean
  services: { id: string; name: string; code: string; price: number; isActive: boolean; department: { id: string; name: string } | null }[]
  listTotal: number
  discount: number
}

const { t } = useI18n()
const api = useApi()
const auth = useAuthStore()
const toast = useToast()
const { store, serviceOptions } = useLookupOptions()
const canManage = computed(() => auth.canShared('SERVICES_MANAGE'))

const items = ref<PackageView[]>([])
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    items.value = await api.get<PackageView[]>('/service-packages', { limit: 100 })
  } finally {
    loading.value = false
  }
}
onMounted(() => {
  void load()
  void store.loadServices().catch(() => undefined)
})

const open = ref(false)
const editing = ref<PackageView | null>(null)
const form = reactive({ code: '', name: '', price: '', description: '', isActive: true, serviceIds: [] as string[] })
const saving = ref(false)
function edit(p: PackageView | null) {
  editing.value = p
  Object.assign(form, { code: p?.code ?? '', name: p?.name ?? '', price: p ? String(p.price) : '', description: p?.description ?? '', isActive: p?.isActive ?? true, serviceIds: p?.services.map((s) => s.id) ?? [] })
  open.value = true
}
const listTotal = computed(() => form.serviceIds.reduce((sum, id) => sum + Number(store.services.find((s) => s.id === id)?.price ?? 0), 0))
async function save() {
  if (!form.code.trim() || !form.name.trim() || form.serviceIds.length < 2 || !(Number(form.price) >= 0) || form.price === '') {
    toast.add({ title: t('packages.fillIn'), color: 'warning' })
    return
  }
  saving.value = true
  try {
    const body = { code: form.code.trim(), name: form.name.trim(), price: Number(form.price), description: form.description.trim() || null, isActive: form.isActive, serviceIds: form.serviceIds }
    if (editing.value) await api.patch(`/service-packages/${editing.value.id}`, body)
    else await api.post('/service-packages', body)
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    await load()
  } finally {
    saving.value = false
  }
}
const { format } = useMoney()
</script>

<template>
  <AppPage :title="t('nav.servicePackages')" :description="t('packages.subtitle')">
    <template #actions>
      <UButton v-if="canManage" icon="i-lucide-plus" :label="t('packages.create')" @click="edit(null)" />
    </template>
    <div v-if="loading && !items.length" class="space-y-2"><USkeleton v-for="i in 3" :key="i" class="h-16" /></div>
    <EmptyState v-else-if="!items.length" icon="i-lucide-package" :title="t('packages.empty')" :description="t('packages.emptyHint')" />
    <div v-else class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      <UCard v-for="p in items" :key="p.id" :class="{ 'opacity-60': !p.isActive }">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-semibold text-highlighted">{{ p.name }} <span class="text-xs font-normal text-muted">{{ p.code }}</span></p>
            <p v-if="p.description" class="text-xs text-muted">{{ p.description }}</p>
          </div>
          <UButton v-if="canManage" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="t('common.edit')" @click="edit(p)" />
        </div>
        <ul class="my-2 space-y-0.5 text-sm">
          <li v-for="s in p.services" :key="s.id" class="flex justify-between" :class="{ 'text-error': !s.isActive }">
            <span class="truncate">{{ s.name }}</span><span class="tabular text-muted">{{ format(s.price, false) }}</span>
          </li>
        </ul>
        <div class="flex items-baseline justify-between border-t border-default pt-2">
          <span class="text-lg font-bold text-primary">{{ format(p.price) }}</span>
          <UBadge v-if="p.discount > 0" color="success" variant="subtle" :label="t('packages.discount', { amount: format(p.discount) })" />
          <UBadge v-if="!p.isActive" color="neutral" variant="subtle" :label="t('common.inactive')" />
        </div>
      </UCard>
    </div>
    <UModal v-model:open="open" :title="editing ? t('packages.edit') : t('packages.create')">
      <template #body>
        <div class="space-y-3">
          <div class="grid grid-cols-3 gap-3">
            <UFormField :label="t('packages.code')" required><UInput v-model="form.code" class="w-full" /></UFormField>
            <UFormField :label="t('packages.name')" required class="col-span-2"><UInput v-model="form.name" class="w-full" /></UFormField>
          </div>
          <UFormField :label="t('packages.services')" :hint="t('packages.servicesHint')" required>
            <USelectMenu v-model="form.serviceIds" :items="serviceOptions" value-key="value" multiple class="w-full" />
          </UFormField>
          <UFormField :label="t('packages.price')" :hint="t('packages.listTotal', { amount: format(listTotal) })" required>
            <UInput v-model="form.price" type="number" min="0" class="w-full" />
          </UFormField>
          <UFormField :label="t('packages.description')"><UTextarea v-model="form.description" :rows="2" :maxlength="1000" class="w-full" /></UFormField>
          <USwitch v-model="form.isActive" :label="form.isActive ? t('common.active') : t('common.inactive')" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton icon="i-lucide-save" :loading="saving" :label="t('common.save')" @click="save" />
        </div>
      </template>
    </UModal>
  </AppPage>
</template>
