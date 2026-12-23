'use client'

import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useWatched } from '@/providers/watched-provider'
import {
  getWatchedStatus,
  removeWatched,
  saveWatched,
  toWatchedInput,
  toWatchedInputFromHistory,
  watchedErrorMessage
} from '@/services/watched-service'
import { getMovieDetail } from '@/services/movie-service'
import { resolveMovieSource } from '@/utils/env'
import { saveViewHistory, saveWatchDuration, saveWatchProgress, type WatchingItem } from '@/utils/local-storage'
import { createKeyQueue } from '@/utils/key-queue'
import type { WatchedMovie } from '@/types/watched'

const continueKey = (item: WatchingItem) => `${item.slug}_${item.source ?? ''}`
export { continueKey }

// Giữ ở module scope để Undo sau khi xóa thẻ cuối (component unmount -> remount) vẫn chờ DELETE cũ
const historyQueue = createKeyQueue()

interface Options {
  /** Gỡ phim khỏi cache "Đang xem dở" ngay lập tức, trả về hàm rollback theo vị trí cũ */
  optimisticRemove: (item: WatchingItem) => () => void
  /** Đồng bộ xóa trên server + localStorage (chạy nền, throw khi lỗi) */
  syncRemove: (item: WatchingItem) => Promise<void>
  /** Tải lại hàng "Đang xem dở" khi cần đồng bộ lại sau lỗi hoàn tác */
  refreshContinue: () => void
  /** Trạng thái đăng nhập để chặn sớm thao tác "Đã xem" và tránh gọi API thừa cho khách */
  isAuthenticated?: boolean
}

// Khôi phục mục "Đang xem dở" với đúng tập + % cũ (localStorage + server nếu đã đăng nhập)
export async function restoreContinue(item: WatchingItem, isAuthenticated = true) {
  saveViewHistory({
    name: item.name,
    image: item.image,
    slug: item.slug,
    episodeName: item.episodeName,
    source: item.source
  })
  if (item.episodeName) {
    const key = `${item.slug}_${item.episodeName}`
    saveWatchProgress(key, item.progress)
    saveWatchDuration(key, item.duration)
  }
  if (!isAuthenticated) return
  const res = await fetch('/api/history', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slug: item.slug,
      name: item.name,
      image: item.image,
      episode_name: item.episodeName,
      progress: item.progress,
      duration: item.duration,
      source: item.source
    })
  })
  if (!res.ok && res.status !== 401) throw new Error(`HTTP ${res.status}`)
}

// Luồng "Đang xem dở":
// - Xoá (✕): Optimistic 0ms, không khoá hàng, rollback snapshot nếu lỗi + nối promise tránh race Undo
// - Đã xem (✓): Minh bạch (hiện "Đang lưu..." + khoá tạm đến khi mở modal), bỏ wait cứng & không chờ DELETE
export function useFinishFromContinue({
  optimisticRemove,
  syncRemove,
  refreshContinue,
  isAuthenticated = true
}: Options) {
  const queryClient = useQueryClient()
  const { openRating, closeRating, showToast, refreshWatched } = useWatched()
  const [savingKey, setSavingKey] = useState<string | null>(null)

  const finish = useCallback(
    async (item: WatchingItem) => {
      if (savingKey) return
      if (!isAuthenticated) {
        showToast({ variant: 'error', title: 'Chưa đánh dấu được', sub: 'Bạn cần đăng nhập' })
        return
      }
      const key = continueKey(item)
      const input = toWatchedInputFromHistory(item)
      const source = resolveMovieSource(item.source)
      setSavingKey(key)

      let previous: WatchedMovie | null = null
      let entry: WatchedMovie
      try {
        // Tuần tự GET -> POST để previous không đọc nhầm bản ghi vừa tạo
        previous = await queryClient.fetchQuery(getWatchedStatus(item.slug))
        entry = await saveWatched(input)
      } catch (err) {
        setSavingKey(null)
        showToast({ variant: 'error', title: 'Chưa đánh dấu được', sub: watchedErrorMessage(err) })
        return
      }

      const rollback = optimisticRemove(item)
      setSavingKey(null)
      refreshWatched()

      let undone = false
      openRating({
        input,
        mode: previous ? 'edit' : 'new',
        initialScore: entry.score,
        initialNote: entry.note ?? '',
        meta: item.episodeName
      })
      showToast({
        variant: 'move',
        title: 'Đã chuyển vào Đã xem',
        sub: item.name,
        onUndo: () => {
          undone = true
          closeRating()
          rollback()
          showToast({ variant: 'undone', title: 'Đã hoàn tác', sub: 'Phim quay lại Đang xem dở' })
          void historyQueue.enqueue(key, async () => {
            try {
              if (previous) await saveWatched({ ...input, score: previous.score })
              else await removeWatched(item.slug)
              await restoreContinue(item, isAuthenticated)
              refreshWatched()
            } catch {
              refreshContinue()
              refreshWatched()
              showToast({ variant: 'error', title: 'Chưa hoàn tác được', sub: item.name })
            }
          })
        }
      })

      // Gỡ khỏi /api/history chạy nền — không chặn modal chấm điểm
      void historyQueue.enqueue(key, async () => {
        try {
          await syncRemove(item)
        } catch (err) {
          console.error('Xóa khỏi danh sách đang xem thất bại:', err)
          if (!undone) {
            rollback()
            showToast({ variant: 'error', title: 'Chưa gỡ khỏi Đang xem', sub: item.name })
          }
        }
      })

      // Bổ sung thể loại / quốc gia / năm (mục "Đang xem dở" không có) để lọc ở tab Đã xem — chạy nền
      try {
        const detail = await queryClient.fetchQuery(getMovieDetail({ slug: item.slug, source }))
        if (!undone) await saveWatched(toWatchedInput(detail, source))
      } catch {
        // Không bắt buộc: thiếu thể loại/quốc gia chỉ ảnh hưởng bộ lọc
      }
    },
    [
      queryClient,
      openRating,
      closeRating,
      showToast,
      refreshWatched,
      optimisticRemove,
      syncRemove,
      refreshContinue,
      isAuthenticated,
      savingKey
    ]
  )

  const remove = useCallback(
    (item: WatchingItem) => {
      if (savingKey) return
      const key = continueKey(item)
      const rollback = optimisticRemove(item)
      let undone = false

      showToast({
        variant: 'delete',
        title: 'Đã xoá khỏi Đang xem',
        sub: item.name,
        onUndo: () => {
          undone = true
          rollback()
          showToast({ variant: 'undone', title: 'Đã hoàn tác', sub: 'Phim quay lại Đang xem dở' })
          void historyQueue.enqueue(key, async () => {
            try {
              await restoreContinue(item, isAuthenticated)
            } catch {
              refreshContinue()
              showToast({ variant: 'error', title: 'Chưa hoàn tác được', sub: item.name })
            }
          })
        }
      })

      void historyQueue.enqueue(key, async () => {
        try {
          await syncRemove(item)
        } catch (err) {
          console.error('Xóa khỏi danh sách đang xem thất bại:', err)
          if (!undone) {
            rollback()
            showToast({ variant: 'error', title: 'Chưa xoá được', sub: item.name })
          }
        }
      })
    },
    [optimisticRemove, syncRemove, refreshContinue, showToast, isAuthenticated, savingKey]
  )

  return { finish, remove, savingKey }
}
