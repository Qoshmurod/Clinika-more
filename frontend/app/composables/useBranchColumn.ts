import type { TableColumn } from '@nuxt/ui'

/** A "Branch" column for lists, present only while all branches are shown together. Spread it into the columns. */
export function useBranchColumn() {
  const store = useBranchStore()
  const { t } = useI18n()
  return <T extends { branchId?: string | null }>(): TableColumn<T>[] =>
    store.isAll ? [{ id: 'branch', header: t('branches.branch'), cell: ({ row }) => store.nameOf(row.original.branchId) }] : []
}
