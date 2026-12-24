<script setup lang="ts">
import type { TelegramBotStatus } from '~/types/api'

/** One line of the settings page: whether a Telegram bot runs, and what to set when it does not. */
defineProps<{ title: string; bot: TelegramBotStatus; variable: string }>()
const { t } = useI18n()
</script>

<template>
  <div class="flex items-center gap-2 text-sm">
    <UIcon
      :name="bot.running ? 'i-lucide-circle-check' : bot.enabled ? 'i-lucide-loader' : 'i-lucide-circle-off'"
      :class="bot.running ? 'text-success' : 'text-muted'"
      class="size-4 shrink-0"
    />
    <span class="font-medium text-highlighted">{{ title }}:</span>
    <a v-if="bot.running && bot.username" :href="`https://t.me/${bot.username}`" target="_blank" rel="noopener" class="hover:text-primary">
      {{ t('settings.telegramBotRunning', { username: `@${bot.username}` }) }}
    </a>
    <span v-else class="text-muted">{{ bot.enabled ? t('settings.telegramBotConnecting') : t('settings.telegramBotOff', { variable }) }}</span>
  </div>
</template>
