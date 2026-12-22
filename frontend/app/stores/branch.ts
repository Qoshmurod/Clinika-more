import { defineStore } from 'pinia'
import type { Branch } from '~/types/api'
import { STORAGE_KEYS } from '~/utils/constants'

/** Value of the X-Branch-Id header (and of the switcher) that means "all branches together". */
export const ALL_BRANCHES = 'all'

/** The tab's own choice wins over the last choice in this browser, so a reload never moves a tab to another branch. */
function readChoice(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEYS.branch) ?? localStorage.getItem(STORAGE_KEYS.branch)
  } catch {
    return null
  }
}

function writeChoice(value: string) {
  try {
    sessionStorage.setItem(STORAGE_KEYS.branch, value)
    localStorage.setItem(STORAGE_KEYS.branch, value)
  } catch {
    // storage unavailable (private mode): the choice lasts until a reload
  }
}

/**
 * The branch this tab works in. A branch employee always works in their own branch; the head office chooses one,
 * or "all branches" (read only). The backend enforces the same rules: this store only decides what to ask for.
 */
export const useBranchStore = defineStore('branch', () => {
  const auth = useAuthStore()
  const branches = ref<Branch[]>([])
  const loadedFor = ref<string | null>(null)
  const choice = ref<string | null>(readChoice())

  const active = computed(() => branches.value.filter((b) => b.isActive))
  const byId = computed(() => new Map(branches.value.map((b) => [b.id, b])))

  /** Branch id, or 'all'. */
  const selected = computed<string>(() => {
    if (auth.user?.branchId) return auth.user.branchId
    if (choice.value && active.value.some((b) => b.id === choice.value)) return choice.value
    if (choice.value === ALL_BRANCHES && active.value.length > 1) return ALL_BRANCHES
    return active.value.length === 1 ? active.value[0]!.id : ALL_BRANCHES
  })
  const current = computed<Branch | null>(() => byId.value.get(selected.value) ?? null)
  /** All branches together: nothing can be registered or changed until one is chosen. */
  const isAll = computed(() => loadedFor.value !== null && selected.value === ALL_BRANCHES)
  /** More than one branch exists, so names are worth showing. */
  const isNetwork = computed(() => branches.value.length > 1)
  const canSwitch = computed(() => auth.isHeadOffice && active.value.length > 1)
  /** Header for the API; branch employees send none, their account decides. */
  const header = computed<string | null>(() => (auth.isHeadOffice && loadedFor.value !== null ? selected.value : null))

  const nameOf = (id: string | null | undefined) => (id ? (byId.value.get(id)?.name ?? '—') : '—')

  async function load(): Promise<void> {
    const userId = auth.user?.id
    if (!userId) return
    branches.value = await useApi().get<Branch[]>('/branches')
    loadedFor.value = userId
  }

  /** Before the first page of a session: the list decides which branch the pages load. */
  async function ensure(): Promise<void> {
    if (!auth.user || loadedFor.value === auth.user.id) return
    await load().catch(() => undefined) // the pages show the connection error themselves
  }

  /** Every page, cache and socket room belongs to the old branch, so the app starts again in the new one. */
  function choose(id: string) {
    if (id === selected.value) return
    writeChoice(id)
    const route = useRouter().currentRoute.value
    // A record of the old branch does not exist in the new one
    const leaves = id !== ALL_BRANCHES && Object.keys(route.params).length > 0
    window.location.assign(leaves ? auth.homePath : route.path)
  }

  return { branches, active, selected, current, isAll, isNetwork, canSwitch, header, nameOf, load, ensure, choose }
})
