<script setup lang="ts">
import * as uiLocales from '@nuxt/ui/locale'

const { locale, t } = useI18n()
const route = useRoute()
const settings = useSettingsStore()

const uiLocale = computed(() => {
  // Nuxt UI has no Uzbek-Cyrillic pack, so uz-cyrl falls back to uz.
  const map = { ru: uiLocales.ru, en: uiLocales.en, tr: uiLocales.tr } as Record<string, typeof uiLocales.uz>
  return map[locale.value] ?? uiLocales.uz
})

useHead({
  htmlAttrs: { lang: () => locale.value },
  titleTemplate: (title) => (title ? `${title} · ${settings.hospitalName}` : settings.hospitalName),
  title: () => (route.meta.titleKey ? t(route.meta.titleKey) : ''),
})
</script>

<template>
  <UApp :locale="uiLocale" :toaster="{ position: 'top-right', duration: 4000 }">
    <NuxtLoadingIndicator color="var(--ui-primary)" />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
