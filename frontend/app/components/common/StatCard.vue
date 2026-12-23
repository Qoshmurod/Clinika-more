<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    label: string
    value: string | number
    icon: string
    color?: 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'error' | 'neutral'
    hint?: string
    loading?: boolean
    to?: string
  }>(),
  { color: 'primary' },
)

// Resolved in setup: calling resolveComponent from the template leaves an unknown <nuxtlink> tag
const NuxtLink = resolveComponent('NuxtLink')

const tone: Record<NonNullable<typeof props.color>, string> = {
  primary: 'bg-primary/10 text-primary',
  secondary: 'bg-secondary/10 text-secondary',
  success: 'bg-success/10 text-success',
  info: 'bg-info/10 text-info',
  warning: 'bg-warning/10 text-warning',
  error: 'bg-error/10 text-error',
  neutral: 'bg-elevated text-muted',
}
</script>

<template>
  <component
    :is="props.to ? NuxtLink : 'div'"
    :to="props.to"
    class="@container group block rounded-xl border border-default bg-default p-4 transition hover:border-accented sm:p-5"
  >
    <div class="flex items-start justify-between gap-3">
      <p class="min-w-0 text-sm font-medium text-muted">{{ props.label }}</p>
      <div class="grid size-10 shrink-0 place-items-center rounded-lg" :class="tone[props.color]">
        <UIcon :name="props.icon" class="size-5" />
      </div>
    </div>
    <USkeleton v-if="props.loading" class="mt-1 h-8 w-24" />
    <!-- Money is never cut: a long amount goes to a second line -->
    <p v-else class="mt-1 text-xl font-semibold tracking-tight text-highlighted tabular sm:text-2xl">{{ props.value }}</p>
    <p v-if="props.hint && !props.loading" class="mt-1 truncate text-xs text-dimmed">{{ props.hint }}</p>
  </component>
</template>
