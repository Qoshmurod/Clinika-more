/** Contract PDF: download it, or print it through a hidden iframe (no new tab, auth handled by useApi). */
export function useContractPdf() {
  const api = useApi()
  const busy = ref(false)
  const fileName = (contractNumber: string) => `shartnoma-${contractNumber.replace(/\//g, '-')}.pdf`

  async function download(id: string, contractNumber: string) {
    busy.value = true
    try {
      await api.download(`/patient-contracts/${id}/pdf`, undefined, fileName(contractNumber))
    } finally {
      busy.value = false
    }
  }

  async function print(id: string) {
    busy.value = true
    try {
      const url = URL.createObjectURL(await api.blob(`/patient-contracts/${id}/pdf`))
      const frame = document.createElement('iframe')
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
      frame.src = url
      frame.onload = () => {
        frame.contentWindow?.focus()
        frame.contentWindow?.print()
        setTimeout(() => {
          frame.remove()
          URL.revokeObjectURL(url)
        }, 60_000)
      }
      document.body.appendChild(frame)
    } finally {
      busy.value = false
    }
  }

  return { busy, download, print }
}
