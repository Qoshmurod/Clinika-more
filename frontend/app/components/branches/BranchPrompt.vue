<script setup lang="ts">
const store = useBranchStore()
const { t } = useI18n()
</script>

<template>
  <EmptyState icon="i-lucide-hospital" :title="t('branches.chooseTitle')" :description="t('branches.chooseDescription')">
    <div class="flex max-w-xl flex-wrap justify-center gap-2">
      <UButton v-for="b in store.active" :key="b.id" color="neutral" variant="outline" icon="i-lucide-hospital" :label="b.name" @click="store.choose(b.id)" />
    </div>
  </EmptyState>
</template>
