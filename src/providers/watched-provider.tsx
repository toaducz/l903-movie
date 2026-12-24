'use client'

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import RatingDialog, { SCORE_LABELS, type RatingTarget } from '@/component/watched/rating-dialog'
import WatchedToast, { type WatchedToastData } from '@/component/watched/watched-toast'
import { removeWatched, saveWatched, watchedErrorMessage, WATCHED_QUERY_KEY } from '@/services/watched-service'
import { createKeyQueue } from '@/utils/key-queue'
import { useAuth } from '@/providers/auth-provider'
import type { WatchedListResponse, WatchedMovie, WatchedSummary } from '@/types/watched'

// Giữ ở module scope để Undo sau khi xoá luôn chờ DELETE cùng slug hoàn tất
const watchedQueue = createKeyQueue()

type RatedCache = { data: WatchedMovie[]; is_private?: boolean }
type ToastInput = Omit<WatchedToastData, 'id'>

function isOwnerQuery(userIdParam: string | undefined, currentUserId: string | undefined) {
  return !userIdParam || (Boolean(currentUserId) && userIdParam === currentUserId)
}

function estimateSummaryAfterDelete(summary: WatchedSummary, removedScore: number | null): WatchedSummary {
  const total = Math.max(0, summary.total - 1)
  if (removedScore === null) {
    return { ...summary, total, unratedCount: Math.max(0, summary.unratedCount - 1) }
  }
  const oldRated = Math.max(0, summary.total - summary.unratedCount)
  const newRated = oldRated - 1
  const averageScore =
    newRated > 0 && summary.averageScore !== null
      ? Math.round(((summary.averageScore * oldRated - removedScore) / newRated) * 10) / 10
      : null
  return { ...summary, total, averageScore }
}

export interface WatchedContextValue {
  openRating: (target: RatingTarget) => void
  closeRating: () => void
  showToast: (toast: ToastInput) => void
  /** Xoá lạc quan 0ms khỏi "Đã xem" + toast Hoàn tác (rollback nếu lỗi, nối promise tránh race) */
  deleteWatched: (target: RatingTarget) => void
  /** Đồng bộ lại mọi query "Đã xem" (nút trang chi tiết, trang Hồ sơ…) */
  refreshWatched: () => Promise<void>
}

const WatchedContext = createContext<WatchedContextValue | null>(null)

export function useWatched(): WatchedContextValue {
  const ctx = useContext(WatchedContext)
  if (!ctx) throw new Error('useWatched phải dùng bên trong <WatchedProvider>')
  return ctx
}

export default function WatchedProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const [target, setTarget] = useState<RatingTarget | null>(null)
  const [toast, setToast] = useState<WatchedToastData | null>(null)
  const toastId = useRef(0)

  const refreshWatched = useCallback(
    () => queryClient.invalidateQueries({ queryKey: [WATCHED_QUERY_KEY] }),
    [queryClient]
  )

  const showToast = useCallback((input: ToastInput) => {
    toastId.current += 1
    setToast({ ...input, id: toastId.current })
  }, [])

  const dismissToast = useCallback((id: number) => setToast(prev => (prev?.id === id ? null : prev)), [])

  const deleteWatched = useCallback(
    (snapshot: RatingTarget) => {
      const { input } = snapshot
      const slug = input.slug
      const statusKey = [WATCHED_QUERY_KEY, 'status', slug] as const
      const summaryKey = [WATCHED_QUERY_KEY, 'summary', 'me'] as const

      const prevStatus = queryClient.getQueryData<WatchedMovie | null>(statusKey)
      const prevSummary = queryClient.getQueryData<WatchedSummary>(summaryKey)
      const listSnapshots = queryClient.getQueriesData<WatchedListResponse>({ queryKey: [WATCHED_QUERY_KEY, 'list'] })
      const ratedSnapshots = queryClient.getQueriesData<RatedCache>({ queryKey: [WATCHED_QUERY_KEY, 'rated'] })

      // Cập nhật lạc quan chỉ trên cache của chính chủ
      let removedAny = false
      for (const [key, data] of listSnapshots) {
        if (!data) continue
        const params = key[2] as { userId?: string } | undefined
        if (!isOwnerQuery(params?.userId, user?.id)) continue
        const nextItems = data.data.filter(m => m.slug !== slug)
        if (nextItems.length === data.data.length) continue
        removedAny = true
        queryClient.setQueryData<WatchedListResponse>(key, {
          ...data,
          data: nextItems,
          count: Math.max(0, data.count - 1)
        })
      }
      for (const [key, data] of ratedSnapshots) {
        if (!data) continue
        const targetId = key[2] as string | undefined
        if (!isOwnerQuery(targetId, user?.id)) continue
        const nextItems = data.data.filter(m => m.slug !== slug)
        if (nextItems.length !== data.data.length) {
          queryClient.setQueryData<RatedCache>(key, { ...data, data: nextItems })
        }
      }
      queryClient.setQueryData<WatchedMovie | null>(statusKey, null)
      if (prevSummary && (removedAny || prevStatus)) {
        queryClient.setQueryData<WatchedSummary>(summaryKey, estimateSummaryAfterDelete(prevSummary, snapshot.initialScore))
      }

      const rollback = () => {
        for (const [key, data] of listSnapshots) {
          if (data) queryClient.setQueryData<WatchedListResponse>(key, data)
        }
        for (const [key, data] of ratedSnapshots) {
          if (data) queryClient.setQueryData<RatedCache>(key, data)
        }
        queryClient.setQueryData<WatchedMovie | null>(statusKey, prevStatus ?? null)
        if (prevSummary) queryClient.setQueryData<WatchedSummary>(summaryKey, prevSummary)
      }

      let undone = false
      showToast({
        variant: 'delete',
        title: 'Đã xoá khỏi Đã xem',
        sub: input.name,
        onUndo: () => {
          undone = true
          rollback()
          showToast({ variant: 'undone', title: 'Đã hoàn tác', sub: 'Phim quay lại Đã xem' })
          void watchedQueue.enqueue(slug, async () => {
            try {
              const restored = await saveWatched({ ...input, score: snapshot.initialScore })
              if (snapshot.initialNote?.trim()) {
                await fetch('/api/review', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    slug: input.slug,
                    name: input.name,
                    image: input.image || '',
                    score: snapshot.initialScore || 0,
                    review_text: snapshot.initialNote.trim(),
                    parent_id: null,
                    watched_movie_id: restored.id
                  })
                })
              }
              void refreshWatched()
            } catch {
              void refreshWatched()
              showToast({ variant: 'error', title: 'Chưa hoàn tác được', sub: input.name })
            }
          })
        }
      })

      void watchedQueue.enqueue(slug, async () => {
        try {
          await removeWatched(slug)
          if (!undone) void refreshWatched()
        } catch (err) {
          if (!undone) {
            rollback()
            showToast({ variant: 'error', title: 'Chưa xoá được', sub: watchedErrorMessage(err) })
          }
        }
      })
    },
    [queryClient, user?.id, refreshWatched, showToast]
  )

  const handleSaved = useCallback(
    (movie: WatchedMovie) => {
      setTarget(null)
      queryClient.setQueryData([WATCHED_QUERY_KEY, 'status', movie.slug], movie)
      // Vá ngay điểm/ghi chú vào lưới đã cache trước khi refetch nền hoàn tất
      const listQueries = queryClient.getQueriesData<WatchedListResponse>({ queryKey: [WATCHED_QUERY_KEY, 'list'] })
      for (const [key, data] of listQueries) {
        if (!data) continue
        const params = key[2] as { userId?: string } | undefined
        if (!isOwnerQuery(params?.userId, user?.id)) continue
        if (!data.data.some(m => m.slug === movie.slug)) continue
        queryClient.setQueryData<WatchedListResponse>(key, {
          ...data,
          data: data.data.map(m => (m.slug === movie.slug ? { ...m, ...movie } : m))
        })
      }
      void refreshWatched()
      if (movie.score) {
        showToast({
          variant: 'saved',
          title: `Đã lưu ★${movie.score}`,
          sub: `${movie.name} · ${SCORE_LABELS[movie.score]}`
        })
      }
    },
    [queryClient, user?.id, refreshWatched, showToast]
  )

  const handleDelete = useCallback(() => {
    if (!target) return
    setTarget(null)
    deleteWatched(target)
  }, [target, deleteWatched])

  const value = useMemo(
    () => ({ openRating: setTarget, closeRating: () => setTarget(null), showToast, deleteWatched, refreshWatched }),
    [showToast, deleteWatched, refreshWatched]
  )

  return (
    <WatchedContext.Provider value={value}>
      {children}
      {target && (
        <RatingDialog
          key={`${target.input.slug}_${target.mode}`}
          target={target}
          onClose={() => setTarget(null)}
          onSaved={handleSaved}
          onDelete={handleDelete}
        />
      )}
      <WatchedToast toast={toast} onDismiss={dismissToast} />
    </WatchedContext.Provider>
  )
}
