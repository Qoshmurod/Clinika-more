<script setup lang="ts">
import type { ContactPanel } from '~/types/api'
import { toInstagramUrl, toTelegramUrl, toTelUrl } from '~/utils/contact-links'

/** Thin contact strip (spec §9). `preview` shows it even when disabled (settings page). */
const props = defineProps<{ panel: ContactPanel; preview?: boolean }>()
const { t } = useI18n()

const links = computed(() => {
  const p = props.panel
  return [
    { key: 'telegram', icon: 'i-lucide-send', label: p.telegram.trim(), href: toTelegramUrl(p.telegram) },
    { key: 'instagram', icon: 'i-lucide-instagram', label: p.instagram.trim(), href: toInstagramUrl(p.instagram) },
    { key: 'phone', icon: 'i-lucide-phone', label: p.phone.trim(), href: toTelUrl(p.phone) },
  ].filter((l) => l.label)
})
const text = computed(() => props.panel.text.trim())
const visible = computed(() => (props.preview || props.panel.enabled) && (links.value.length > 0 || text.value !== ''))
</script>

<template>
  <div
    v-if="visible"
    role="complementary"
    :aria-label="t('contactPanel.ariaLabel')"
    class="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 border-b border-default bg-elevated/60 px-4 py-1 text-xs text-muted"
  >
    <span v-if="text" class="font-medium text-default">{{ text }}</span>
    <template v-for="link in links" :key="link.key">
      <a
        v-if="link.href"
        :href="link.href"
        :target="link.href.startsWith('https:') ? '_blank' : undefined"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-1 hover:text-primary hover:underline"
      >
        <UIcon :name="link.icon" class="size-3.5" />{{ link.label }}
      </a>
      <span v-else class="inline-flex items-center gap-1"><UIcon :name="link.icon" class="size-3.5" />{{ link.label }}</span>
    </template>
  </div>
</template>
