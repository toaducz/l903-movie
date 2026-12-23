/** Hàng đợi promise theo key: thao tác cùng 1 phim chạy tuần tự, phim khác chạy song song. */
export function createKeyQueue() {
  const pending = new Map<string, Promise<void>>()
  return {
    enqueue(key: string, task: () => Promise<void>): Promise<void> {
      const prev = pending.get(key) ?? Promise.resolve()
      const next = prev.then(task)
      // Lưu bản đã nuốt lỗi vào Map để cleanup không tạo UnhandledPromiseRejection
      const settled = next.catch(() => undefined)
      pending.set(key, settled)
      void settled.finally(() => {
        if (pending.get(key) === settled) pending.delete(key)
      })
      return next
    }
  }
}
