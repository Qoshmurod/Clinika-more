<script setup lang="ts">
/** Pages with `branchRequired` in their meta work inside one branch: until it is chosen, ask for it instead. */
const route = useRoute()
const store = useBranchStore()
const { t } = useI18n()
const blocked = computed(() => route.meta.branchRequired === true && store.isAll)
</script>

<template>
  <div v-if="blocked && route.meta.layout === 'kiosk'" class="grid min-h-dvh place-items-center"><BranchPrompt /></div>
  <AppPage v-else-if="blocked" :title="route.meta.titleKey ? t(route.meta.titleKey) : t('branches.branch')">
    <BranchPrompt />
  </AppPage>
  <slot v-else />
</template>
