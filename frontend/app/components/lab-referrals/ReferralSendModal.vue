<script setup lang="ts">
import type { ReferralOptions, ReferralSample } from '~/types/referral'

/** Send one or more samples to another laboratory for the same tests. */
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [] }>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()

const options = ref<ReferralOptions | null>(null)
const found = ref<ReferralSample[]>([])
const picked = ref<ReferralSample[]>([])
const search = ref('')
const form = reactive({ destination: '', testIds: [] as string[], request: '', sentAt: '', dueOn: '', carriedBy: '', doneHere: false })
const saving = ref(false)
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

let request = 0
async function find() {
  const current = ++request
  const rows = await api.get<ReferralSample[]>('/lab-referrals/samples', { search: search.value || undefined })
  if (current === request) found.value = rows
}
watch(open, async (v) => {
  if (!v) return
  Object.assign(form, { destination: '', testIds: [], request: '', sentAt: local(new Date()), dueOn: '', carriedBy: '', doneHere: false })
  search.value = ''
  picked.value = []
  const [o] = await Promise.all([api.get<ReferralOptions>('/lab-referrals/options'), find()])
  options.value = o
})
watchDebounced(search, () => open.value && find(), { debounce: 300 })

const free = computed(() => found.value.filter((s) => !picked.value.some((p) => p.id === s.id)))
function pick(s: ReferralSample) {
  if (picked.value.length < 50) picked.value.push(s)
}
async function scan() {
  await find()
  const match = free.value.find((s) => s.barcode === search.value.trim().toUpperCase())
  if (!match) return
  pick(match)
  search.value = ''
}
const testItems = computed(() => (options.value?.tests ?? []).map((x) => ({ value: x.id, label: `${x.name} (${x.code})` })))
const valid = computed(() => picked.value.length > 0 && form.destination.trim().length >= 2 && !!form.sentAt && !!form.dueOn && form.dueOn >= form.sentAt.slice(0, 10) && (form.testIds.length > 0 || form.request.trim().length > 0))

async function save() {
  if (!valid.value) return
  saving.value = true
  try {
    await api.post('/lab-referrals', { ...form, sampleIds: picked.value.map((p) => p.id), sentAt: new Date(form.sentAt).toISOString() })
    toast.add({ title: t('labControl.saved'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('saved')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="t('referrals.send')" :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <div class="space-y-4">
        <UFormField :label="t('referrals.samples')" required>
          <UInput v-model="search" icon="i-lucide-scan-barcode" :placeholder="t('referrals.searchSample')" class="w-full" @keydown.enter.prevent="scan" />
        </UFormField>
        <div v-if="picked.length" class="flex flex-wrap gap-1">
          <UButton v-for="p in picked" :key="p.id" size="xs" color="neutral" variant="soft" trailing-icon="i-lucide-x" :label="`${p.barcode} · ${p.sampleType}`" @click="picked = picked.filter((x) => x.id !== p.id)" />
        </div>
        <ul class="max-h-40 divide-y divide-default overflow-y-auto rounded-md border border-default">
          <li v-for="s in free" :key="s.id">
            <button type="button" class="flex w-full items-center gap-3 px-3 py-1.5 text-left text-sm hover:bg-elevated" @click="pick(s)">
              <UIcon name="i-lucide-plus" class="shrink-0 text-muted" />
              <span class="font-mono">{{ s.barcode }}</span>
              <span class="min-w-0 flex-1 truncate">{{ s.source }}</span>
              <span class="text-xs text-muted">{{ s.sampleType }}</span>
            </button>
          </li>
          <li v-if="!free.length" class="px-3 py-3 text-sm text-muted">{{ t('disposals.noCandidates') }}</li>
        </ul>
        <UFormField :label="t('referrals.destination')" required><UInput v-model="form.destination" :maxlength="200" class="w-full" /></UFormField>
        <div v-if="options?.destinations.length" class="-mt-2 flex flex-wrap gap-1">
          <UButton v-for="d in options.destinations.slice(0, 6)" :key="d" size="xs" color="neutral" variant="soft" :label="d" @click="form.destination = d" />
        </div>
        <UFormField :label="t('referrals.tests')" :help="t('referrals.testsHint')"><USelectMenu v-model="form.testIds" :items="testItems" value-key="value" multiple virtualize class="w-full" /></UFormField>
        <UFormField :label="t('referrals.request')"><UInput v-model="form.request" :maxlength="500" class="w-full" /></UFormField>
        <USwitch v-model="form.doneHere" :label="t('referrals.doneHere')" :description="t('referrals.doneHereHint')" />
        <div class="grid gap-3 sm:grid-cols-3">
          <UFormField :label="t('referrals.sentAt')" required><UInput v-model="form.sentAt" type="datetime-local" class="w-full" /></UFormField>
          <UFormField :label="t('referrals.dueOn')" required><UInput v-model="form.dueOn" type="date" :min="form.sentAt.slice(0, 10)" class="w-full" /></UFormField>
          <UFormField :label="t('referrals.carriedBy')"><UInput v-model="form.carriedBy" :maxlength="200" class="w-full" /></UFormField>
        </div>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton icon="i-lucide-send" :loading="saving" :disabled="!valid" :label="t('referrals.sendButton')" @click="save" />
      </div>
    </template>
  </UModal>
</template>
