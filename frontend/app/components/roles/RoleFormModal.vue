<script setup lang="ts">
import type { FormError } from '@nuxt/ui'
import type { PermissionCatalogItem, PermissionCode, RoleItem } from '~/types/api'

const props = defineProps<{ role: RoleItem | null; catalog: PermissionCatalogItem[] }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [] }>()
const { t, locale } = useI18n()
const api = useApi()
const toast = useToast()
const lookups = useLookupOptions()
onMounted(() => void lookups.store.loadDepartments().catch(() => undefined))

const form = reactive({ name: '', description: '', permissions: [] as PermissionCode[], grantable: [] as PermissionCode[], departmentIds: [] as string[] })
const saving = ref(false)

watch(open, (v) => {
  if (!v) return
  form.name = props.role?.name ?? ''
  form.description = props.role?.description ?? ''
  form.permissions = [...(props.role?.permissions ?? [])]
  form.grantable = [...(props.role?.grantable ?? [])]
  form.departmentIds = [...(props.role?.departmentIds ?? [])]
})

// A code taken out of the role cannot stay grantable
watch(
  () => form.permissions,
  (codes) => {
    form.grantable = form.grantable.filter((c) => codes.includes(c))
  },
)

function setGrantable(code: PermissionCode, enabled: boolean) {
  form.grantable = enabled ? [...new Set([...form.grantable, code])] : form.grantable.filter((c) => c !== code)
}

function validate(): FormError[] {
  const e: FormError[] = []
  if (!form.name.trim()) e.push({ name: 'name', message: t('validation.required') })
  return e
}

async function save() {
  saving.value = true
  try {
    const body = { name: form.name.trim(), description: form.description.trim() || undefined, permissions: form.permissions, grantable: form.grantable, departmentIds: form.departmentIds }
    if (props.role) await api.patch(`/roles/${props.role.id}`, body)
    else await api.post('/roles', body)
    toast.add({ title: props.role ? t('toast.roleUpdated') : t('toast.roleCreated'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    emit('saved')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <USlideover v-model:open="open" :title="props.role ? t('roles.edit') : t('roles.create')" :ui="{ content: 'max-w-2xl' }">
    <template #body>
      <UForm id="role-form" :state="form" :validate="validate" class="space-y-5" @submit="save">
        <UFormField :label="t('roles.name')" name="name" required>
          <UInput v-model="form.name" maxlength="80" class="w-full" />
        </UFormField>
        <UFormField :label="t('common.description')" name="description">
          <UTextarea v-model="form.description" :rows="2" maxlength="300" class="w-full" />
        </UFormField>
        <UFormField :label="t('roles.departments')" name="departmentIds" :help="t('roles.departmentsHint')">
          <USelectMenu v-model="form.departmentIds" :items="lookups.departmentOptions.value" value-key="value" multiple :placeholder="t('staff.paymentDepartmentsNone')" class="w-full" />
        </UFormField>
        <UFormField :label="t('roles.permissions')" name="permissions" :help="t('roles.canGrantHint')">
          <PermissionChecklist v-model="form.permissions" :catalog="props.catalog" :lang="locale">
            <template #extra="{ code }">
              <USwitch
                v-if="form.permissions.includes(code)"
                size="sm"
                :model-value="form.grantable.includes(code)"
                :label="t('permissions.canGrant')"
                @update:model-value="(v: boolean) => setGrantable(code, v)"
              />
            </template>
          </PermissionChecklist>
        </UFormField>
      </UForm>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
        <UButton type="submit" form="role-form" :loading="saving" icon="i-lucide-save" :label="t('common.save')" />
      </div>
    </template>
  </USlideover>
</template>
