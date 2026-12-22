import type { ServerToClientEvents } from '~/types/api'

/**
 * Subscribe to realtime events; handlers are removed automatically when the
 * calling component / effect scope is disposed.
 * Head office sockets hear all branches, so events of a branch other than the shown one are dropped here;
 * `branchId` overrides which one is shown (queue screen).
 */
export function useRealtime(options: { branchId?: () => string | undefined } = {}) {
  const store = useRealtimeStore()
  const branch = useBranchStore()
  const socket = store.connect()
  const shown = () => (options.branchId ? options.branchId() : branch.current?.id)

  function on<E extends keyof ServerToClientEvents>(event: E, handler: ServerToClientEvents[E]) {
    // socket.io's typed emitter needs the listener cast to its internal parameter type
    const listener = ((e: { branchId?: string }) => {
      const id = shown()
      if (id && e.branchId && e.branchId !== id) return
      ;(handler as (e: unknown) => void)(e)
    }) as Parameters<typeof socket.on<E>>[1]
    socket.on(event, listener)
    onScopeDispose(() => {
      socket.off(event, listener)
    })
  }

  function onReconnect(handler: () => void) {
    socket.io.on('reconnect', handler)
    onScopeDispose(() => {
      socket.io.off('reconnect', handler)
    })
  }

  return { connected: computed(() => store.connected), on, onReconnect }
}
