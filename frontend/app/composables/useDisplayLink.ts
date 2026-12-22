/** Link to the queue screen of the current branch (with a single branch the address needs no code). */
export function useDisplayLink() {
  const store = useBranchStore()
  return computed(() => ({ path: '/display', query: store.isNetwork && store.current ? { branch: store.current.code } : {} }))
}
