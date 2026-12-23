<script setup lang="ts">
/** Opened instead of every other page until a mandatory authenticator app is connected. */
definePageMeta({ layout: 'auth', titleKey: 'twoFactor.title' })
const { t } = useI18n()
const auth = useAuthStore()
const logout = useLogout()
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <div class="flex items-center justify-between p-4 sm:p-6">
      <AppLogo />
      <div class="flex items-center gap-1">
        <LocaleSwitcher />
        <UColorModeButton />
      </div>
    </div>
    <div class="flex flex-1 items-center justify-center px-4 pb-16">
      <UCard class="w-full max-w-md">
        <div class="mb-6 flex items-start gap-3">
          <div class="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <UIcon name="i-lucide-shield-check" class="size-5" />
          </div>
          <div>
            <h1 class="text-lg font-semibold text-highlighted">{{ t('twoFactor.title') }}</h1>
            <p class="text-sm text-muted">{{ t('twoFactor.forcedHint') }}</p>
          </div>
        </div>
        <TwoFactorSetup @done="navigateTo(auth.homePath)" />
        <USeparator class="my-4" />
        <UButton color="neutral" variant="ghost" icon="i-lucide-log-out" :label="t('auth.logout')" block @click="logout()" />
      </UCard>
    </div>
  </div>
</template>
