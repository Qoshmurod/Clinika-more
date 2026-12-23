<script setup lang="ts">
/** Shown once: the server keeps only hashes. The person has to confirm that the codes are saved. */
const props = defineProps<{ codes: string[] }>()
const emit = defineEmits<{ done: [] }>()
const { t } = useI18n()
const toast = useToast()
const auth = useAuthStore()
const settings = useSettingsStore()
const saved = ref(false)

const text = () => [settings.hospitalName, `${t('auth.login')}: ${auth.user?.login ?? ''}`, t('twoFactor.codesTitle'), '', ...props.codes, ''].join('\r\n')

async function copy() {
  try {
    await navigator.clipboard.writeText(props.codes.join('\n'))
    toast.add({ title: t('twoFactor.copied'), color: 'success', icon: 'i-lucide-check' })
  } catch {
    toast.add({ title: t('twoFactor.copyFailed'), color: 'warning', icon: 'i-lucide-triangle-alert' })
  }
}

function download() {
  const url = URL.createObjectURL(new Blob([text()], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `recovery-codes-${auth.user?.login ?? ''}.txt`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
</script>

<template>
  <div class="space-y-4">
    <UAlert color="warning" variant="subtle" icon="i-lucide-life-buoy" :title="t('twoFactor.codesTitle')" :description="t('twoFactor.codesHint')" />
    <ul class="grid gap-x-6 gap-y-1.5 rounded-lg border border-default bg-elevated/50 p-4 font-mono text-sm text-highlighted sm:grid-cols-2">
      <li v-for="code in props.codes" :key="code" class="whitespace-nowrap">{{ code }}</li>
    </ul>
    <div class="flex flex-wrap gap-2">
      <UButton color="neutral" variant="outline" icon="i-lucide-copy" :label="t('twoFactor.copy')" @click="copy" />
      <UButton color="neutral" variant="outline" icon="i-lucide-download" :label="t('twoFactor.download')" @click="download" />
    </div>
    <UCheckbox v-model="saved" :label="t('twoFactor.codesSaved')" />
    <UButton block class="justify-center" :disabled="!saved" :label="t('twoFactor.finish')" @click="emit('done')" />
  </div>
</template>
