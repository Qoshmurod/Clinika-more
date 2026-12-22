import { MAX_UPLOAD_BYTES } from '~/utils/constants'

/**
 * multipart/form-data requests (files + text fields) with useApi's auth header, token refresh and error toasts.
 * The browser sets the multipart boundary itself.
 */
export function useUpload() {
  const api = useApi()
  const toast = useToast()
  const { t } = useI18n()
  const uploading = ref(false)

  /** False (and a toast) when a selected file is over the 15 MB limit. */
  function checkSize(...files: (File | null | undefined)[]): boolean {
    const big = files.find((f) => f && f.size > MAX_UPLOAD_BYTES)
    if (big) toast.add({ title: t('errors.PAYLOAD_TOO_LARGE'), description: big.name, color: 'warning', icon: 'i-lucide-file-warning' })
    return !big
  }

  async function upload<T>(path: string, form: FormData): Promise<T> {
    uploading.value = true
    try {
      return (await api.request<T>(path, { method: 'POST', body: form })).data
    } finally {
      uploading.value = false
    }
  }

  return { upload, uploading, checkSize }
}
