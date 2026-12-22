<script setup lang="ts">
import type { Doctor, KioskCatalogDepartment } from '~/types/api'
import { NO_DOCTOR } from '~/utils/constants'

export interface ContractLine {
  serviceId: string
  serviceName: string
  catalogPrice: number
  /** NO_DOCTOR when no default doctor is set */
  doctorId: string
  quantity: number
  price: number
}

/** Contract lines "cart": catalogue services with an optional default doctor, quantity and a (discounted) price. */
const props = defineProps<{ departments: KioskCatalogDepartment[]; doctors: Doctor[]; loading?: boolean }>()
const lines = defineModel<ContractLine[]>({ required: true })
const { t, locale } = useI18n()
const { format } = useMoney()
const pickerOpen = ref(false)
const pickerSelection = ref<string[]>([])

const services = computed(() => new Map(props.departments.flatMap((d) => d.services.map((s) => [s.id, s] as const))))
const providersOf = (serviceId: string) => props.doctors.filter((d) => d.services?.some((s) => s.id === serviceId))
const doctorItems = (serviceId: string) => [
  { value: NO_DOCTOR, label: t('contracts.anyDoctor') },
  ...providersOf(serviceId).map((d) => ({ value: d.id, label: `${doctorName(d)} · ${t('queues.roomShort', { room: d.roomNumber })}` })),
]
const catalogTotal = computed(() => lines.value.reduce((sum, l) => sum + (Number(l.catalogPrice) || 0) * (Number(l.quantity) || 0), 0))
const contractTotal = computed(() => lines.value.reduce((sum, l) => sum + (Number(l.price) || 0) * (Number(l.quantity) || 0), 0))
const discount = computed(() => Math.max(0, catalogTotal.value - contractTotal.value))
const discountPercent = (l: ContractLine) => (l.catalogPrice > 0 && l.price < l.catalogPrice ? Math.round((1 - l.price / l.catalogPrice) * 100) : 0)

function openPicker() {
  pickerSelection.value = lines.value.map((l) => l.serviceId)
  pickerOpen.value = true
}

function applyPicker() {
  const keep = lines.value.filter((l) => pickerSelection.value.includes(l.serviceId))
  const added: ContractLine[] = []
  for (const id of pickerSelection.value) {
    const service = services.value.get(id)
    if (!service || keep.some((l) => l.serviceId === id)) continue
    const providers = providersOf(id)
    added.push({
      serviceId: id,
      serviceName: locale.value === 'ru' && service.nameRu ? service.nameRu : service.name,
      catalogPrice: service.price,
      doctorId: providers.length === 1 && providers[0] ? providers[0].id : NO_DOCTOR,
      quantity: 1,
      price: service.price,
    })
  }
  lines.value = [...keep, ...added]
  pickerOpen.value = false
}

function remove(idx: number) {
  lines.value = lines.value.filter((_, i) => i !== idx)
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex items-center justify-between gap-2">
      <h4 class="text-sm font-semibold text-highlighted">{{ t('contracts.services') }}</h4>
      <UButton size="sm" icon="i-lucide-plus" :loading="props.loading" :label="t('contracts.addService')" @click="openPicker" />
    </div>
    <EmptyState v-if="!lines.length" :title="t('contracts.noServices')" icon="i-lucide-clipboard-x" compact />
    <ul v-else class="divide-y divide-default rounded-lg border border-default">
      <li v-for="(line, idx) in lines" :key="line.serviceId" class="grid gap-3 p-3 lg:grid-cols-[1fr_210px_110px_170px_auto] lg:items-start">
        <div class="min-w-0">
          <p class="truncate font-medium text-highlighted">{{ line.serviceName }}</p>
          <p class="text-xs text-muted">{{ t('contracts.catalogPrice') }}: {{ format(line.catalogPrice) }}</p>
          <p class="text-sm font-semibold">{{ format((Number(line.price) || 0) * (Number(line.quantity) || 0)) }}</p>
        </div>
        <USelect v-model="line.doctorId" :items="doctorItems(line.serviceId)" icon="i-lucide-stethoscope" class="w-full" :aria-label="t('contracts.doctor')" />
        <UInputNumber v-model="line.quantity" :min="1" :max="100" class="w-full" :aria-label="t('contracts.quantity')" />
        <UFormField
          :error="line.price > line.catalogPrice ? t('contracts.priceAboveCatalog') : undefined"
          :hint="discountPercent(line) ? `−${discountPercent(line)}%` : undefined"
        >
          <UInputNumber
            v-model="line.price"
            :min="0"
            :max="line.catalogPrice"
            :step="1000" :step-snapping="false"
            class="w-full"
            :format-options="{ useGrouping: true, maximumFractionDigits: 2 }"
            :aria-label="t('contracts.price')"
          />
        </UFormField>
        <UButton color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="t('common.remove')" class="justify-self-end" @click="remove(idx)" />
      </li>
    </ul>
    <div v-if="lines.length" class="space-y-1 rounded-lg bg-elevated/50 p-3 text-sm">
      <div class="flex justify-between"><span class="text-muted">{{ t('contracts.catalogTotal') }}</span><MoneyText :value="catalogTotal" /></div>
      <div v-if="discount > 0" class="flex justify-between text-success">
        <span>{{ t('contracts.discount') }}</span><span>−<MoneyText :value="discount" /></span>
      </div>
      <div class="flex justify-between text-base font-semibold">
        <span>{{ t('contracts.contractTotal') }}</span><MoneyText :value="contractTotal" class="text-primary" />
      </div>
    </div>

    <USlideover v-model:open="pickerOpen" :title="t('contracts.addService')" :ui="{ content: 'max-w-3xl' }">
      <template #body>
        <ServicePicker v-model="pickerSelection" :departments="props.departments" :loading="props.loading" />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="pickerOpen = false" />
          <UButton icon="i-lucide-check" :label="t('common.apply')" @click="applyPicker" />
        </div>
      </template>
    </USlideover>
  </div>
</template>
