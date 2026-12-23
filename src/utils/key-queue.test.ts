import { describe, expect, it } from 'vitest'
import { createKeyQueue } from './key-queue'

const defer = () => {
  let resolve!: () => void
  let reject!: (err: Error) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('createKeyQueue', () => {
  it('runs tasks for the same key strictly in order even if an earlier task fails', async () => {
    const queue = createKeyQueue()
    const order: string[] = []
    const started = defer()
    const first = defer()

    const p1 = queue
      .enqueue('a_kkphim', async () => {
        order.push('start-1')
        started.resolve()
        try {
          await first.promise
        } finally {
          order.push('fail-1')
        }
      })
      .catch(() => undefined)

    const p2 = queue.enqueue('a_kkphim', async () => {
      order.push('run-2')
    })

    await started.promise
    expect(order).toEqual(['start-1'])

    first.reject(new Error('boom'))
    await Promise.all([p1, p2])
    expect(order).toEqual(['start-1', 'fail-1', 'run-2'])
  })

  it('runs tasks for different keys concurrently', async () => {
    const queue = createKeyQueue()
    const order: string[] = []
    const first = defer()

    const p1 = queue.enqueue('a_kkphim', async () => {
      order.push('start-a')
      await first.promise
      order.push('end-a')
    })

    const p2 = queue.enqueue('b_kkphim', async () => {
      order.push('run-b')
    })

    await p2
    expect(order).toEqual(['start-a', 'run-b'])

    first.resolve()
    await p1
    expect(order).toEqual(['start-a', 'run-b', 'end-a'])
  })
})
