type Movie = {
  name: string
  image: string
  slug: string
  episodeName?: string
  source?: string
}

export type WatchingItem = Movie & {
  progress: number
  duration: number
  percent: number | null
}

type WatchingSource = Movie & {
  progress?: number
  duration?: number
}

/** Chuẩn hóa mục lịch sử thành item "Đang xem dở"; nguồn không đo được duration vẫn giữ nếu có episodeName. */
export function toWatchingItem(item: WatchingSource, options?: { maxPercent?: number }): WatchingItem | null {
  if (!item.episodeName) return null
  const progress = item.progress ?? 0
  const duration = item.duration ?? 0

  if (duration > 0) {
    const isMovie = item.episodeName.toLowerCase() === 'full' || /^tập\s*0?1$/i.test(item.episodeName)
    if (progress <= 30 && isMovie) return null
    const percent = Math.min(Math.round((progress / duration) * 100), 99)
    if (options?.maxPercent !== undefined && percent >= options.maxPercent) return null
    return { ...item, progress, duration, percent }
  }

  return { ...item, progress, duration, percent: null }
}

const STORAGE_KEY = 'viewHistory'
const EXPIRE_DAYS = 30

export function saveViewHistory(movie: Movie) {
  if (typeof window === 'undefined') return

  const now = Date.now()
  const expireAt = now + EXPIRE_DAYS * 24 * 60 * 60 * 1000

  let history: { data: Movie; expireAt: number }[] = []

  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      history = JSON.parse(stored)

      // lọc bỏ item hết hạn hoặc có dữ liệu rỗng
      history = history.filter(
        item =>
          item.expireAt > now &&
          item.data &&
          item.data.name.trim() !== '' &&
          item.data.image.trim() !== '' &&
          item.data.slug.trim() !== ''
      )
    }
  } catch (e) {
    console.error('Parse history failed', e)
  }

  // Xóa trùng theo (slug, source) và giữ lại episodeName cũ nếu lần mở trang chi tiết chưa chọn tập
  const existing = history.find(
    item => item.data.slug === movie.slug && (item.data.source ?? '') === (movie.source ?? '')
  )
  history = history.filter(
    item => !(item.data.slug === movie.slug && (item.data.source ?? '') === (movie.source ?? ''))
  )

  // thêm lại
  const mergedMovie = movie.episodeName ? movie : { ...movie, episodeName: existing?.data.episodeName }
  history.unshift({ data: mergedMovie, expireAt })

  // 50 cái
  if (history.length > 50) {
    history = history.slice(0, 50)
  }

  localStorage.setItem(STORAGE_KEY, JSON.stringify(history))
}

export function saveWatchProgress(key: string, time: number) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(`watchProgress_${key}`, String(time))
  } catch {}
}

export function getWatchProgress(key: string): number {
  if (typeof window === 'undefined') return 0
  try {
    return Number(localStorage.getItem(`watchProgress_${key}`)) || 0
  } catch {
    return 0
  }
}

export function clearWatchProgress(key: string) {
  if (typeof window === 'undefined') return
  try {
    localStorage.removeItem(`watchProgress_${key}`)
    localStorage.removeItem(`watchDuration_${key}`)
  } catch {}
}

export function saveWatchDuration(key: string, duration: number) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(`watchDuration_${key}`, String(duration))
  } catch {}
}

export function getWatchDuration(key: string): number {
  if (typeof window === 'undefined') return 0
  try {
    return Number(localStorage.getItem(`watchDuration_${key}`)) || 0
  } catch {
    return 0
  }
}

export function getWatchingInProgress(): WatchingItem[] {
  const history = getViewHistory()
  const result: WatchingItem[] = []

  for (const movie of history) {
    if (!movie.episodeName) continue
    const key = `${movie.slug}_${movie.episodeName}`
    const item = toWatchingItem(
      {
        ...movie,
        progress: getWatchProgress(key),
        duration: getWatchDuration(key)
      },
      { maxPercent: 95 }
    )
    if (item) result.push(item)
  }

  return result
}

export function removeFromViewHistory(slug: string, episodeName?: string, source?: string) {
  if (typeof window === 'undefined') return
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      const history: { data: Movie; expireAt: number }[] = JSON.parse(stored)
      const next = history.filter(item =>
        source
          ? !(item.data?.slug === slug && (item.data?.source ?? '') === source)
          : item.data?.slug !== slug
      )
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    }
  } catch (e) {
    console.error('Remove history failed', e)
  }
  if (episodeName) clearWatchProgress(`${slug}_${episodeName}`)
}

export function getViewHistory(): Movie[] {
  if (typeof window === 'undefined') return []

  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return []

    const now = Date.now()
    let history: { data: Movie; expireAt: number }[] = JSON.parse(stored)

    // lọc bỏ item hết hạn hoặc có dữ liệu rỗng
    history = history.filter(
      item =>
        item.expireAt > now &&
        item.data &&
        item.data.name.trim() !== '' &&
        item.data.image.trim() !== '' &&
        item.data.slug.trim() !== ''
    )

    localStorage.setItem(STORAGE_KEY, JSON.stringify(history))

    return history.map(item => item.data)
  } catch {
    return []
  }
}
