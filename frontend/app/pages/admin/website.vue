<script setup lang="ts">
import type { FormError, TableColumn } from '@nuxt/ui'
import type { Article, SiteContent, WebsiteLocale, WebsiteSettings } from '~/types/api'
import type { GalleryImage } from '~/components/website/WebsiteImagesField.vue'
import { WEBSITE_LOCALES } from '~/types/api'

definePageMeta({ permissions: ['WEBSITE_MANAGE', 'WEBSITE_SETTINGS'], shared: true, titleKey: 'nav.website' })

const { t } = useI18n()
const api = useApi()
const toast = useToast()
const { confirm } = useConfirm()
const { formatDateTime } = useDate()
const auth = useAuthStore()

// Website on/off and address come from Sozlamalar → Veb-sayt
const siteSettings = ref<WebsiteSettings | null>(null)
onMounted(async () => {
  siteSettings.value = await api.get<WebsiteSettings>('/website-admin/settings', undefined, { toastError: false }).catch(() => null)
})

// News and texts need WEBSITE_MANAGE, the settings tab WEBSITE_SETTINGS (both can be given in Roles / Permissions)
const canNews = computed(() => auth.canShared('WEBSITE_MANAGE'))
const canSettings = computed(() => auth.canShared('WEBSITE_SETTINGS'))
const tab = ref<'articles' | 'texts' | 'settings'>(canNews.value ? 'articles' : 'settings')
const tabs = computed(() => [
  ...(canNews.value
    ? [
        { label: t('website.tabs.articles'), value: 'articles', icon: 'i-lucide-newspaper' },
        { label: t('website.tabs.texts'), value: 'texts', icon: 'i-lucide-type' },
      ]
    : []),
  ...(canSettings.value ? [{ label: t('websiteSettings.tab'), value: 'settings', icon: 'i-lucide-settings' }] : []),
])

const localeLabel = (l: WebsiteLocale) => t(`website.locales.${l}`)
const localeOptions = computed(() => WEBSITE_LOCALES.map((l) => ({ value: l, label: localeLabel(l) })))
const statusOptions = computed(() => [
  { value: 'true', label: t('website.published') },
  { value: 'false', label: t('website.draft') },
])

// ───────────── articles ─────────────

const list = usePaginatedList<Article, { locale: string | undefined; isPublished: string | undefined }>('/website-admin/articles', {
  filters: { locale: undefined, isPublished: undefined },
  immediate: useAuthStore().can('WEBSITE_MANAGE'),
})
const sortHeader = useSortHeader(list)

const columns = computed<TableColumn<Article>[]>(() => [
  { accessorKey: 'title', header: sortHeader(t('website.titleLabel'), 'title') },
  { accessorKey: 'locale', header: t('website.language') },
  { accessorKey: 'isPublished', header: t('common.status') },
  { accessorKey: 'publishedAt', header: sortHeader(t('website.publishedAt'), 'publishedAt') },
  { accessorKey: 'expiresAt', header: t('website.expiry.column') },
  { accessorKey: 'createdAt', header: sortHeader(t('common.createdAt'), 'createdAt') },
  { id: 'actions', header: '' },
])

interface ArticleForm {
  title: string
  locale: WebsiteLocale
  slug: string
  excerpt: string
  content: string
  coverImage: string | null
  isPublished: boolean
  /** Preset ('1d' | '3d' | '7d' | '30d'), 'none', 'date' (custom) or 'keep' (leave the saved date as it is). */
  expiry: string
  expiryDate: string
}
const emptyForm = (): ArticleForm => ({ title: '', locale: 'uz', slug: '', excerpt: '', content: '', coverImage: null, isPublished: false, expiry: '3d', expiryDate: '' })

// ───────────── time on the site (per article) ─────────────

const DAY_MS = 24 * 60 * 60 * 1000
const expiryOptions = computed(() => [
  ...(editing.value?.expiresAt ? [{ value: 'keep', label: t('website.expiry.keep', { date: formatDateTime(editing.value.expiresAt) }) }] : []),
  { value: '1d', label: t('website.expiry.days', { n: 1 }) },
  { value: '3d', label: t('website.expiry.days', { n: 3 }) },
  { value: '7d', label: t('website.expiry.days', { n: 7 }) },
  { value: '30d', label: t('website.expiry.days', { n: 30 }) },
  { value: 'date', label: t('website.expiry.custom') },
  { value: 'none', label: t('website.expiry.none') },
])
/** datetime-local value (local time, no seconds) */
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
function expiryValue(f: ArticleForm): string | null | undefined {
  if (f.expiry === 'keep') return undefined
  if (f.expiry === 'none') return null
  if (f.expiry === 'date') return f.expiryDate ? new Date(f.expiryDate).toISOString() : null
  return new Date(Date.now() + Number.parseInt(f.expiry, 10) * DAY_MS).toISOString()
}
const expirySoon = (iso: string | null) => !!iso && new Date(iso).getTime() - Date.now() < DAY_MS

// ───────────── video (MP4 / MOV, up to 10 minutes; uploaded in chunks after the article is saved) ─────────────

const VIDEO_MAX_SECONDS = 600
const VIDEO_MAX_BYTES = 4 * 1024 * 1024 * 1024
const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|avi|3gp|mts|m2ts|wmv|flv)$/i
const videoFile = ref<File | null>(null)
const videoPicked = ref<{ name: string; size: number; duration: number | null } | null>(null)
const videoError = ref('')
const removeVideoFlag = ref(false)
const uploadProgress = ref<number | null>(null)
const videoInput = ref<HTMLInputElement | null>(null)

const formatDuration = (sec: number | null | undefined) => {
  if (sec === null || sec === undefined) return '—'
  const s = Math.round(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const formatMb = (bytes: number | null | undefined) =>
  !bytes ? '' : bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
const qualityBadge = (a: Pick<Article, 'videoQualities'>) => {
  const best = a.videoQualities?.[0] ?? 0
  return best >= 2160 ? '4K' : best >= 1440 ? '2K' : best >= 1080 ? '1080p' : best ? `${best}p` : ''
}


function resetVideo() {
  videoFile.value = null
  videoPicked.value = null
  videoError.value = ''
  removeVideoFlag.value = false
  uploadProgress.value = null
  if (videoInput.value) videoInput.value.value = ''
}

/** Duration from the file's metadata, read by the browser (null when the browser cannot read this format). */
function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    const done = (d: number | null) => {
      URL.revokeObjectURL(url)
      resolve(d)
    }
    v.preload = 'metadata'
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null)
    v.onerror = () => done(null)
    setTimeout(() => done(null), 15000)
    v.src = url
  })
}

async function onVideoPicked(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  videoError.value = ''
  if (!file) return
  const okType = file.type.startsWith('video/') || VIDEO_EXT.test(file.name)
  if (!okType) {
    videoError.value = t('website.video.typeRule')
    return
  }
  if (file.size > VIDEO_MAX_BYTES) {
    videoError.value = t('website.video.sizeRule')
    return
  }
  const duration = await readDuration(file)
  if (duration !== null && duration > VIDEO_MAX_SECONDS + 1) {
    videoError.value = t('website.video.durationRule', { duration: formatDuration(duration) })
    return
  }
  videoFile.value = file
  videoPicked.value = { name: file.name, size: file.size, duration }
  removeVideoFlag.value = false
}

async function uploadVideo(articleId: string) {
  const file = videoFile.value
  if (!file) return
  uploadProgress.value = 0
  const { uploadId, chunkSize } = await api.post<{ uploadId: string; chunkSize: number }>(`/website-admin/articles/${articleId}/video`, { size: file.size })
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const body = new FormData()
    body.append('chunk', file.slice(offset, offset + chunkSize), 'chunk')
    for (let attempt = 1; ; attempt++) {
      try {
        await api.put(`/website-admin/articles/${articleId}/video/${uploadId}`, body, { query: { offset }, toastError: attempt >= 3 })
        break
      } catch (err) {
        if (attempt >= 3) throw err
        await new Promise((r) => setTimeout(r, 1500 * attempt))
      }
    }
    uploadProgress.value = Math.min(99, Math.round(((offset + chunkSize) / file.size) * 100))
  }
  await api.post(`/website-admin/articles/${articleId}/video/${uploadId}/finish`)
  uploadProgress.value = 100
}

const open = ref(false)
const loadingArticle = ref(false)
const saving = ref(false)
const editing = ref<Article | null>(null)
const form = reactive<ArticleForm>(emptyForm())

// While a video is being made into qualities on the server, refresh the list (and the open form) every 5 s
let pollTimer: ReturnType<typeof setInterval> | undefined
const anyProcessing = computed(() => list.items.value.some((a) => a.videoStatus === 'processing') || editing.value?.videoStatus === 'processing')
watch(
  anyProcessing,
  (on) => {
    clearInterval(pollTimer)
    if (!on) return
    pollTimer = setInterval(async () => {
      void list.refresh()
      if (open.value && editing.value?.videoStatus === 'processing' && uploadProgress.value === null) {
        const fresh = await api.get<Article>(`/website-admin/articles/${editing.value.id}`, undefined, { toastError: false }).catch(() => null)
        if (fresh && editing.value) Object.assign(editing.value, { videoStatus: fresh.videoStatus, videoProgress: fresh.videoProgress, videoQualities: fresh.videoQualities, hasVideo: fresh.hasVideo })
      }
    }, 5000)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(pollTimer))

// ───────────── gallery (several pictures; "[rasm N]" in the text puts picture N there) ─────────────

type ArticleWithImages = Article & { images?: GalleryImage[] }
const gallery = ref<{ sync: (id: string) => Promise<void>; count: number } | null>(null)
// Set only when the form opens, so saving (which replaces `editing`) never reloads the list mid-upload
const galleryArticleId = ref<string | null>(null)
const galleryInitial = ref<GalleryImage[]>([])
const imageCount = (a: Article) => (a as ArticleWithImages).images?.length ?? 0

// Cursor position in the text, for "Matnga qo'yish"
const contentCursor = ref<number | null>(null)
function trackCursor(e: Event) {
  const el = e.target as HTMLTextAreaElement | null
  if (el && el.tagName === 'TEXTAREA') contentCursor.value = el.selectionStart
}
function insertImage(n: number) {
  const tag = `[rasm ${n}]`
  const text = form.content
  const at = contentCursor.value ?? text.length
  const before = text.slice(0, at).replace(/\s*$/, '')
  const after = text.slice(at).replace(/^\s*/, '')
  form.content = `${before}${before ? '\n\n' : ''}${tag}${after ? '\n\n' : ''}${after}`
  contentCursor.value = (before ? before.length + 2 : 0) + tag.length
  toast.add({ title: t('website.gallery.inserted', { tag }), color: 'success', icon: 'i-lucide-check' })
}

/** Keeps each "[rasm N]" on its picture after a move or removal; the tag of a removed picture is dropped. */
function renumberImages(map: (number | null)[]) {
  let dropped = false
  const text = form.content.replace(/\[rasm (\d+)\]/gi, (tag: string, n: string) => {
    const i = Number(n) - 1
    if (i < 0 || i >= map.length) return tag
    const to = map[i]
    if (!to) dropped = true
    return to ? `[rasm ${to}]` : ''
  })
  form.content = dropped ? text.replace(/\n{3,}/g, '\n\n').trim() : text
}

async function openForm(a: Article | null) {
  editing.value = a
  Object.assign(form, emptyForm())
  resetVideo()
  galleryArticleId.value = null
  galleryInitial.value = []
  contentCursor.value = null
  open.value = true
  if (!a) return
  loadingArticle.value = true
  try {
    // The list has no cover bytes: load the full article for editing
    const full = await api.get<Article>(`/website-admin/articles/${a.id}`)
    editing.value = full
    galleryInitial.value = (full as ArticleWithImages).images ?? []
    galleryArticleId.value = full.id
    Object.assign(form, {
      title: full.title,
      locale: full.locale,
      slug: full.slug,
      excerpt: full.excerpt ?? '',
      content: full.content,
      coverImage: full.coverImage ?? null,
      isPublished: full.isPublished,
      expiry: full.expiresAt ? 'keep' : 'none',
      expiryDate: full.expiresAt ? toLocalInput(new Date(full.expiresAt)) : '',
    })
  } catch {
    open.value = false
  } finally {
    loadingArticle.value = false
  }
}

function validate(s: ArticleForm): FormError[] {
  const e: FormError[] = []
  if (s.title.trim().length < 3) e.push({ name: 'title', message: t('website.titleRule') })
  // A post may be only pictures or a video: text is needed when there is nothing else to show
  const hasMedia = (gallery.value?.count ?? 0) > 0 || !!s.coverImage || !!videoFile.value || (!!editing.value?.videoStatus && !removeVideoFlag.value)
  if (!s.content.trim() && !hasMedia) e.push({ name: 'content', message: t('website.gallery.contentOrMedia') })
  if (s.slug.trim() && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.slug.trim())) e.push({ name: 'slug', message: t('website.slugRule') })
  if (s.expiry === 'date' && (!s.expiryDate || new Date(s.expiryDate).getTime() <= Date.now())) e.push({ name: 'expiryDate', message: t('website.expiry.futureRule') })
  return e
}

async function save() {
  saving.value = true
  try {
    const body = {
      title: form.title.trim(),
      locale: form.locale,
      slug: form.slug.trim() || null,
      excerpt: form.excerpt.trim() || null,
      content: form.content,
      coverImage: form.coverImage,
      isPublished: form.isPublished,
      expiresAt: expiryValue(form),
    }
    const saved = editing.value
      ? await api.patch<Article>(`/website-admin/articles/${editing.value.id}`, body)
      : await api.post<Article>('/website-admin/articles', body)
    editing.value = saved
    if (removeVideoFlag.value && !videoFile.value) await api.del(`/website-admin/articles/${saved.id}/video`)
    try {
      await gallery.value?.sync(saved.id)
    } catch {
      // The article is saved; pictures that did not upload stay in the form and go up on the next save
      void list.refresh()
      return
    }
    if (videoFile.value) {
      try {
        await uploadVideo(saved.id)
      } catch {
        // The article itself is saved; the video can be uploaded again from the same form
        uploadProgress.value = null
        videoError.value = t('website.video.uploadFailed')
        void list.refresh()
        return
      }
    }
    toast.add({ title: editing.value ? t('website.toastUpdated') : t('website.toastCreated'), color: 'success', icon: 'i-lucide-check' })
    open.value = false
    void list.refresh()
  } finally {
    saving.value = false
  }
}

async function togglePublish(a: Article) {
  await api.patch(`/website-admin/articles/${a.id}`, { isPublished: !a.isPublished })
  toast.add({ title: a.isPublished ? t('website.toastHidden') : t('website.toastPublished'), color: 'success', icon: 'i-lucide-check' })
  void list.refresh()
}

async function remove(a: Article) {
  const r = await confirm({ title: t('website.deleteTitle', { title: a.title }), description: t('website.deleteDescription'), color: 'error', confirmLabel: t('common.remove') })
  if (!r.confirmed) return
  await api.del(`/website-admin/articles/${a.id}`)
  toast.add({ title: t('website.toastDeleted'), color: 'success', icon: 'i-lucide-check' })
  void list.refresh()
}

// ───────────── home page texts ─────────────

const textsLocale = ref<WebsiteLocale>('uz')
const textsLocaleTabs = computed(() => WEBSITE_LOCALES.map((l) => ({ label: localeLabel(l), value: l })))
const content = ref<SiteContent | null>(null)
const contentLoading = ref(false)
const contentError = ref(false)
const contentSaving = ref(false)

async function loadContent() {
  contentLoading.value = true
  contentError.value = false
  try {
    content.value = await api.get<SiteContent>('/website-admin/content')
  } catch {
    contentError.value = true
  } finally {
    contentLoading.value = false
  }
}

async function saveContent() {
  if (!content.value) return
  contentSaving.value = true
  try {
    content.value = await api.put<SiteContent>('/website-admin/content', content.value)
    toast.add({ title: t('website.toastTextsSaved'), color: 'success', icon: 'i-lucide-check' })
  } finally {
    contentSaving.value = false
  }
}

watch(tab, (v) => {
  if (v === 'texts' && !content.value) void loadContent()
})
</script>

<template>
  <AppPage :title="t('nav.website')" :description="t('website.subtitle')">
    <template #actions>
      <UButton v-if="siteSettings?.siteUrl" :href="siteSettings.siteUrl" target="_blank" rel="noopener" color="neutral" variant="outline" icon="i-lucide-external-link" :label="t('websiteSettings.openSite')" />
    </template>
    <UAlert v-if="siteSettings && !siteSettings.enabled" color="warning" variant="subtle" icon="i-lucide-power-off" :title="t('websiteSettings.statusOff')" :description="t('websiteSettings.offOnNewsPage')" class="mb-4" />
    <UTabs v-model="tab" :items="tabs" :content="false" variant="link" class="mb-4" />

    <WebsiteSettingsPanel v-if="tab === 'settings'" />

    <template v-else-if="tab === 'articles'">
      <UAlert color="info" variant="subtle" icon="i-lucide-timer" :description="t('website.expiry.hint')" class="mb-4" />
      <ListToolbar v-model:search="list.search.value" :search-placeholder="t('website.searchPlaceholder')" :active-filters="list.activeFilterCount.value" @reset="list.resetFilters">
        <template #filters>
          <FilterSelect v-model="list.filters.locale" :items="localeOptions" icon="i-lucide-languages" />
          <FilterSelect v-model="list.filters.isPublished" :items="statusOptions" icon="i-lucide-eye" />
        </template>
        <template #actions>
          <UButton icon="i-lucide-plus" :label="t('website.create')" @click="openForm(null)" />
        </template>
      </ListToolbar>
      <DataTable
        v-model:page="list.page.value"
        v-model:limit="list.limit.value"
        :data="list.items.value"
        :columns="columns"
        :loading="list.loading.value"
        :error="list.error.value"
        :meta="list.meta.value"
        empty-icon="i-lucide-newspaper"
        @retry="list.refresh"
      >
        <template #title-cell="{ row }">
          <div class="flex items-center gap-2">
            <UIcon v-if="row.original.hasCover" name="i-lucide-image" class="size-4 shrink-0 text-dimmed" />
            <span v-if="imageCount(row.original)" class="inline-flex shrink-0 items-center gap-0.5 text-xs text-dimmed tabular-nums" :title="t('website.gallery.label')">
              <UIcon name="i-lucide-images" class="size-4" />{{ imageCount(row.original) }}
            </span>
            <UIcon v-if="row.original.hasVideo" name="i-lucide-video" class="size-4 shrink-0 text-dimmed" :title="`${formatDuration(row.original.videoDuration)} · ${qualityBadge(row.original)}`" />
            <div class="min-w-0">
              <p class="truncate font-medium text-highlighted">{{ row.original.title }}</p>
              <p class="truncate font-mono text-xs text-muted">/{{ row.original.slug }}</p>
            </div>
          </div>
        </template>
        <template #locale-cell="{ row }"><UBadge color="neutral" variant="soft">{{ localeLabel(row.original.locale) }}</UBadge></template>
        <template #isPublished-cell="{ row }">
          <div class="space-y-1">
            <UBadge :color="row.original.isPublished ? 'success' : 'neutral'" variant="subtle">
              {{ row.original.isPublished ? t('website.published') : t('website.draft') }}
            </UBadge>
            <p v-if="row.original.videoStatus === 'processing'" class="flex items-center gap-1 text-xs text-info">
              <UIcon name="i-lucide-loader-circle" class="size-3.5 animate-spin" />
              {{ t('website.video.processing', { percent: row.original.videoProgress ?? 0 }) }}
            </p>
            <p v-else-if="row.original.videoStatus === 'failed'" class="flex items-center gap-1 text-xs text-error">
              <UIcon name="i-lucide-circle-alert" class="size-3.5" />{{ t('website.video.failed') }}
            </p>
          </div>
        </template>
        <template #publishedAt-cell="{ row }">{{ row.original.publishedAt ? formatDateTime(row.original.publishedAt) : '—' }}</template>
        <template #expiresAt-cell="{ row }">
          <span v-if="row.original.expiresAt" class="inline-flex items-center gap-1" :class="expirySoon(row.original.expiresAt) ? 'text-warning' : ''">
            <UIcon name="i-lucide-timer" class="size-3.5" />{{ formatDateTime(row.original.expiresAt) }}
          </span>
          <span v-else class="text-dimmed">{{ t('website.expiry.none') }}</span>
        </template>
        <template #createdAt-cell="{ row }">{{ formatDateTime(row.original.createdAt) }}</template>
        <template #actions-cell="{ row }">
          <div class="flex justify-end gap-1">
            <UButton
              color="neutral"
              variant="ghost"
              :icon="row.original.isPublished ? 'i-lucide-eye-off' : 'i-lucide-send'"
              :aria-label="row.original.isPublished ? t('website.hide') : t('website.publish')"
              @click="togglePublish(row.original)"
            />
            <UButton color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="t('common.edit')" @click="openForm(row.original)" />
            <UButton color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="t('common.remove')" @click="remove(row.original)" />
          </div>
        </template>
      </DataTable>
    </template>

    <template v-else>
      <ErrorState v-if="contentError" @retry="loadContent" />
      <div v-else-if="contentLoading || !content" class="grid place-items-center py-16">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-dimmed" />
      </div>
      <PageSection v-else :title="t('website.textsTitle')" :description="t('website.textsHint')">
        <UTabs v-model="textsLocale" :items="textsLocaleTabs" :content="false" variant="pill" size="sm" class="mb-4" />
        <div class="grid gap-4">
          <UFormField :label="t('website.heroTitle')" :hint="`${content[textsLocale].heroTitle.length}/300`">
            <UInput v-model="content[textsLocale].heroTitle" maxlength="300" class="w-full" />
          </UFormField>
          <UFormField :label="t('website.heroText')" :hint="`${content[textsLocale].heroText.length}/300`">
            <UTextarea v-model="content[textsLocale].heroText" maxlength="300" :rows="2" class="w-full" />
          </UFormField>
          <UFormField :label="t('website.about')" :hint="`${content[textsLocale].about.length}/5000`">
            <UTextarea v-model="content[textsLocale].about" maxlength="5000" :rows="8" class="w-full" />
          </UFormField>
          <p class="text-xs text-dimmed">{{ t('website.contactsFromSettings') }}</p>
          <div class="flex justify-end">
            <UButton icon="i-lucide-save" :loading="contentSaving" :label="t('common.save')" @click="saveContent" />
          </div>
        </div>
      </PageSection>
    </template>

    <USlideover v-model:open="open" :title="editing ? t('website.edit') : t('website.create')" :ui="{ content: 'sm:max-w-2xl' }">
      <template #body>
        <div v-if="loadingArticle" class="grid place-items-center py-16">
          <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-dimmed" />
        </div>
        <UForm v-else id="article-form" :state="form" :validate="validate" class="grid gap-4 sm:grid-cols-2" @submit="save">
          <UFormField :label="t('website.titleLabel')" name="title" required class="sm:col-span-2">
            <UInput v-model="form.title" maxlength="200" class="w-full" />
          </UFormField>
          <UFormField :label="t('website.language')" name="locale" required>
            <USelect v-model="form.locale" :items="localeOptions" class="w-full" />
          </UFormField>
          <UFormField :label="t('website.slug')" name="slug" :help="t('website.slugHint')">
            <UInput v-model="form.slug" maxlength="120" class="w-full font-mono" placeholder="yangi-bolim-ochildi" />
          </UFormField>
          <UFormField :label="t('website.cover')" name="coverImage" class="sm:col-span-2">
            <AvatarUpload v-model="form.coverImage" wide :max-dimension="1600" :name="form.title" />
          </UFormField>
          <UFormField :label="t('website.video.label')" name="video" :help="t('website.video.help')" :error="videoError || undefined" class="sm:col-span-2">
            <div class="space-y-2 rounded-lg border border-dashed border-default p-3">
              <div v-if="videoPicked" class="flex items-center gap-3">
                <UIcon name="i-lucide-file-video" class="size-6 shrink-0 text-primary" />
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-medium text-highlighted">{{ videoPicked.name }}</p>
                  <p class="text-xs text-muted">{{ formatDuration(videoPicked.duration) }} · {{ formatMb(videoPicked.size) }} · {{ t('website.video.willUpload') }}</p>
                </div>
                <UButton color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('common.cancel')" :disabled="uploadProgress !== null" @click="resetVideo" />
              </div>
              <div v-else-if="(editing?.hasVideo || editing?.videoStatus) && !removeVideoFlag" class="flex items-center gap-3">
                <UIcon
                  :name="editing.videoStatus === 'processing' ? 'i-lucide-loader-circle' : editing.videoStatus === 'failed' ? 'i-lucide-circle-alert' : 'i-lucide-video'"
                  class="size-6 shrink-0"
                  :class="editing.videoStatus === 'processing' ? 'animate-spin text-info' : editing.videoStatus === 'failed' ? 'text-error' : 'text-primary'"
                />
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-medium text-highlighted">
                    {{
                      editing.videoStatus === 'processing'
                        ? t('website.video.processing', { percent: editing.videoProgress ?? 0 })
                        : editing.videoStatus === 'failed'
                          ? t('website.video.failed')
                          : t('website.video.attached')
                    }}
                  </p>
                  <p class="text-xs text-muted">
                    {{ formatDuration(editing.videoDuration) }}
                    <template v-if="editing.videoWidth"> · {{ editing.videoWidth }}×{{ editing.videoHeight }}</template>
                    · {{ formatMb(editing.videoSize) }}
                    <template v-if="editing.videoStatus === 'ready'"> · {{ editing.videoQualities.map((q) => `${q}p`).join(', ') }}</template>
                  </p>
                  <UProgress v-if="editing.videoStatus === 'processing'" :model-value="editing.videoProgress ?? 0" :max="100" size="xs" class="mt-1.5" />
                </div>
                <UButton color="error" variant="ghost" icon="i-lucide-trash-2" :label="t('common.remove')" @click="removeVideoFlag = true" />
              </div>
              <p v-else-if="removeVideoFlag" class="text-sm text-warning">{{ t('website.video.willRemove') }}</p>
              <UProgress v-if="uploadProgress !== null" :model-value="uploadProgress" :max="100" status />
              <div class="flex flex-wrap items-center gap-2">
                <input ref="videoInput" type="file" accept="video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.3gp,.mts" class="hidden" @change="onVideoPicked">
                <UButton color="neutral" variant="outline" size="sm" icon="i-lucide-upload" :disabled="uploadProgress !== null" :label="editing?.hasVideo || videoPicked ? t('website.video.replace') : t('website.video.choose')" @click="videoInput?.click()" />
              </div>
            </div>
          </UFormField>
          <UFormField :label="t('website.excerpt')" name="excerpt" :hint="t('website.excerptHint')" class="sm:col-span-2">
            <UTextarea v-model="form.excerpt" maxlength="500" :rows="2" class="w-full" />
          </UFormField>
          <UFormField :label="t('website.gallery.label')" name="images" :help="t('website.gallery.help')" class="sm:col-span-2">
            <WebsiteImagesField ref="gallery" :article-id="galleryArticleId" :initial="galleryInitial" @insert="insertImage" @renumber="renumberImages" />
          </UFormField>
          <UFormField :label="t('website.content')" name="content" class="sm:col-span-2">
            <div @click="trackCursor" @keyup="trackCursor" @select="trackCursor">
              <UTextarea v-model="form.content" :rows="14" class="w-full font-mono text-sm" />
            </div>
            <template #help>
              <span class="text-xs">{{ t('website.contentHelp') }} {{ t('website.gallery.contentHelp') }}</span>
            </template>
          </UFormField>
          <UFormField :label="t('website.expiry.label')" name="expiry" :help="t('website.expiry.help')">
            <USelect v-model="form.expiry" :items="expiryOptions" class="w-full" />
          </UFormField>
          <UFormField v-if="form.expiry === 'date'" :label="t('website.expiry.date')" name="expiryDate" required>
            <UInput v-model="form.expiryDate" type="datetime-local" :min="toLocalInput(new Date())" class="w-full" />
          </UFormField>
          <UFormField :label="t('common.status')" name="isPublished" class="sm:col-span-2">
            <USwitch v-model="form.isPublished" :label="form.isPublished ? t('website.publishedHint') : t('website.draftHint')" class="mt-1.5" />
          </UFormField>
        </UForm>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="open = false" />
          <UButton
            type="submit"
            form="article-form"
            :loading="saving"
            :disabled="loadingArticle"
            icon="i-lucide-save"
            :label="uploadProgress !== null && uploadProgress < 100 ? t('website.video.uploading', { percent: uploadProgress }) : t('common.save')"
          />
        </div>
      </template>
    </USlideover>
  </AppPage>
</template>
