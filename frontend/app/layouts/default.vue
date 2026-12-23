<script setup lang="ts">
import { STORAGE_KEYS } from '~/utils/constants'

const auth = useAuthStore()
const { t } = useI18n()
const open = ref(false)
const collapsed = useLocalStorage(STORAGE_KEYS.sidebarCollapsed, false)

const settingsStore = useSettingsStore()
onMounted(() => {
  if (auth.isAuthenticated) settingsStore.loadContactPanel()
})

const menu = useNavMenu(() => {
  open.value = false
})

const { warning: idleWarning, secondsLeft: idleSeconds, stay: idleStay, logoutNow: idleLogout } = useIdleLogout()
</script>

<template>
  <div class="fixed inset-0 flex flex-col">
    <ContactPanel v-if="settingsStore.contactPanel" :panel="settingsStore.contactPanel" />
    <UpdateBanner v-if="auth.canShared('SYSTEM_UPDATE')" />
    <CriticalBanner v-if="auth.can('LAB_CRITICAL_ACKNOWLEDGE') || auth.hasRole('DOCTOR')" />
    <UDashboardGroup class="relative! inset-auto! min-h-0 flex-1" unit="rem" storage="local" storage-key="shifoxona-dashboard">
    <UDashboardSidebar
      id="main"
      v-model:open="open"
      v-model:collapsed="collapsed"
      collapsible
      resizable
      :min-size="14"
      :default-size="16"
      :max-size="20"
      class="bg-elevated/30"
      :ui="{ footer: 'lg:border-t lg:border-default' }"
    >
      <template #header="{ collapsed: isCollapsed }">
        <NuxtLink :to="auth.homePath" class="min-w-0" :aria-label="t('nav.home')">
          <AppLogo :collapsed="isCollapsed" />
        </NuxtLink>
      </template>

      <template #default="{ collapsed: isCollapsed }">
        <BranchSwitcher :collapsed="isCollapsed" />
        <nav :aria-label="t('nav.main')" class="flex flex-col gap-1">
          <template v-for="(group, gi) in menu" :key="gi">
            <USeparator v-if="gi > 0" class="my-1.5" />
            <UNavigationMenu :collapsed="isCollapsed" :items="group" orientation="vertical" tooltip popover />
          </template>
        </nav>
      </template>

      <template #footer="{ collapsed: isCollapsed }">
        <UserMenu :collapsed="isCollapsed" />
      </template>
    </UDashboardSidebar>

    <BranchGate><slot /></BranchGate>
    </UDashboardGroup>
    <UModal :open="idleWarning" :dismissible="false" :title="t('idle.title')" :description="t('idle.description', { s: idleSeconds })">
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" icon="i-lucide-log-out" :label="t('idle.logout')" @click="idleLogout()" />
          <UButton icon="i-lucide-mouse-pointer-click" :label="t('idle.stay')" @click="idleStay()" />
        </div>
      </template>
    </UModal>
  </div>
</template>
