<script setup lang="ts">
/**
 * Gallery of an article: several pictures, their order (picture 1, 2, …) and captions.
 * "[rasm N]" in the article text shows picture N at that place on the website; the rest form a gallery under the text.
 * New pictures are resized in the browser (2048 px + a 640 px preview) and uploaded when the article is saved: sync().
 */
export interface GalleryImage {
  id: string
  width: number
  height: number
  caption: string
}

interface Item {
  key: string
  /** Saved on the server; absent for a picture waiting to be uploaded. */
  id?: string
  full?: Blob
  thumb?: Blob
  preview: string
  width: number
  height: number
  caption: string
}

const MAX_PER_ARTICLE = 30
const FULL_SIDE = 2048
const THUMB_SIDE = 640

const props = defineProps<{ articleId?: string | null; initial: GalleryImage[] }>()
const emit = defineEmits<{
  insert: [n: number]
  /** After a move or removal: new number of each old picture (index = old number - 1), null = removed. */
  renumber: [map: (number | null)[]]
}>()
const { t } = useI18n()
const api = useApi()
const toast = useToast()

const items = ref<Item[]>([])
const removedIds = ref<string[]>([])
const busy = ref(false)
const progress = ref<{ done: number; total: number } | null>(null)
const input = ref<HTMLInputElement | null>(null)
let loadToken = 0

/** (Re)load the list when the form opens another article. Previews of saved pictures come with the login token. */
watch(
  () => [props.articleId, props.initial] as const,
  async ([articleId, initial]) => {
    const token = ++loadToken
    for (const it of items.value) URL.revokeObjectURL(it.preview)
    removedIds.value = []
    items.value = (initial ?? []).map((img) => ({ key: img.id, id: img.id, preview: '', width: img.width, height: img.height, caption: img.caption }))
    if (!articleId) return
    for (const it of items.value) {
      const blob = await api.blob(`/website-admin/articles/${articleId}/images/${it.id}/thumb`).catch(() => null)
      if (token !== loadToken) return
      if (blob) it.preview = URL.createObjectURL(blob)
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  for (const it of items.value) URL.revokeObjectURL(it.preview)
})

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('invalid image'))
    }
    img.src = url
  })
}

/** JPEG of at most `side` px on the long side (white behind transparent PNG parts). */
function resized(img: HTMLImageElement, side: number, quality: number): Promise<{ blob: Blob; width: number; height: number }> {
  const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('canvas unavailable'))
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve({ blob, width: canvas.width, height: canvas.height }) : reject(new Error('encode failed'))), 'image/jpeg', quality),
  )
}

async function onPick(e: Event) {
  const files = [...((e.target as HTMLInputElement).files ?? [])]
  if (input.value) input.value.value = ''
  const room = MAX_PER_ARTICLE - items.value.length
  if (files.length > room) toast.add({ title: t('website.gallery.tooMany', { max: MAX_PER_ARTICLE }), color: 'warning', icon: 'i-lucide-images' })
  busy.value = true
  let failed = 0
  for (const file of files.slice(0, Math.max(0, room))) {
    try {
      const img = await loadImage(file)
      const full = await resized(img, FULL_SIDE, 0.85)
      const thumb = await resized(img, THUMB_SIDE, 0.8)
      items.value.push({ key: crypto.randomUUID(), full: full.blob, thumb: thumb.blob, preview: URL.createObjectURL(thumb.blob), width: full.width, height: full.height, caption: '' })
    } catch {
      failed++
    }
  }
  busy.value = false
  if (failed) toast.add({ title: t('website.gallery.invalid', { n: failed }), color: 'error', icon: 'i-lucide-image-off' })
}

/** Tells the form where each picture went, so "[rasm N]" in the text keeps pointing at the same picture. */
function emitRenumber(before: string[]) {
  const after = items.value.map((it) => it.key)
  emit(
    'renumber',
    before.map((key) => {
      const i = after.indexOf(key)
      return i === -1 ? null : i + 1
    }),
  )
}

function move(index: number, by: -1 | 1) {
  const to = index + by
  if (to < 0 || to >= items.value.length) return
  const before = items.value.map((it) => it.key)
  const list = [...items.value]
  const [it] = list.splice(index, 1)
  list.splice(to, 0, it!)
  items.value = list
  emitRenumber(before)
}

function remove(index: number) {
  const before = items.value.map((it) => it.key)
  const [it] = items.value.splice(index, 1)
  if (it?.id) removedIds.value.push(it.id)
  if (it) URL.revokeObjectURL(it.preview)
  emitRenumber(before)
}

const count = computed(() => items.value.length)
const dirty = computed(() => removedIds.value.length > 0 || items.value.some((it) => !it.id))

/** Called by the form after the article is saved: delete removed, upload new, then save order and captions. */
async function sync(articleId: string): Promise<void> {
  for (const id of removedIds.value) await api.del(`/website-admin/articles/${articleId}/images/${id}`).catch(() => undefined)
  removedIds.value = []
  const pending = items.value.filter((it) => !it.id)
  progress.value = pending.length ? { done: 0, total: pending.length } : null
  for (const it of pending) {
    const body = new FormData()
    body.append('file', it.full!, 'image.jpg')
    body.append('thumb', it.thumb!, 'thumb.jpg')
    body.append('width', String(it.width))
    body.append('height', String(it.height))
    if (it.caption.trim()) body.append('caption', it.caption.trim())
    const saved = await api.post<{ images?: GalleryImage[] }>(`/website-admin/articles/${articleId}/images`, body)
    it.id = saved.images?.[saved.images.length - 1]?.id
    it.full = undefined
    it.thumb = undefined
    if (progress.value) progress.value.done++
  }
  progress.value = null
  const order = items.value.filter((it) => it.id).map((it) => ({ id: it.id!, caption: it.caption }))
  if (order.length) await api.put(`/website-admin/articles/${articleId}/images`, { images: order })
}

defineExpose({ sync, count, dirty })
</script>

<template>
  <div class="space-y-3 rounded-lg border border-dashed border-default p-3">
    <div v-if="items.length" class="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <div v-for="(it, i) in items" :key="it.key" class="space-y-1.5">
        <div class="relative aspect-square overflow-hidden rounded-lg bg-elevated ring-1 ring-default">
          <img v-if="it.preview" :src="it.preview" :alt="it.caption || t('website.gallery.picture', { n: i + 1 })" class="size-full object-cover">
          <div v-else class="grid size-full place-items-center text-dimmed"><UIcon name="i-lucide-image" class="size-8" /></div>
          <span class="absolute top-1.5 left-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-xs font-semibold text-white tabular-nums">{{ i + 1 }}</span>
          <span v-if="!it.id" class="absolute top-1.5 right-1.5 rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-medium text-inverted">{{ t('website.gallery.new') }}</span>
        </div>
        <UInput v-model="it.caption" size="xs" :maxlength="300" :placeholder="t('website.gallery.caption')" class="w-full" />
        <div class="flex items-center justify-between gap-1">
          <div class="flex">
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-arrow-left" :disabled="i === 0 || !!progress" :aria-label="t('website.gallery.moveLeft')" @click="move(i, -1)" />
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-arrow-right" :disabled="i === items.length - 1 || !!progress" :aria-label="t('website.gallery.moveRight')" @click="move(i, 1)" />
          </div>
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-text-cursor-input" :label="t('website.gallery.insert')" @click="emit('insert', i + 1)" />
          <UButton size="xs" color="error" variant="ghost" icon="i-lucide-trash-2" :disabled="!!progress" :aria-label="t('common.remove')" @click="remove(i)" />
        </div>
      </div>
    </div>
    <UProgress v-if="progress" :model-value="progress.done" :max="progress.total" status />
    <p v-if="progress" class="text-xs text-muted">{{ t('website.gallery.uploading', { done: progress.done, total: progress.total }) }}</p>
    <div class="flex flex-wrap items-center gap-2">
      <input ref="input" type="file" accept="image/*" multiple class="hidden" @change="onPick">
      <UButton
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-images"
        :loading="busy"
        :disabled="count >= MAX_PER_ARTICLE || !!progress"
        :label="t('website.gallery.add')"
        @click="input?.click()"
      />
      <span class="text-xs text-muted tabular-nums">{{ t('website.gallery.count', { n: count, max: MAX_PER_ARTICLE }) }}</span>
    </div>
  </div>
</template>
