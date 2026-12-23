import { describe, expect, it } from 'vitest'
import { safeNextPath } from './safe-next-path'

describe('safeNextPath', () => {
  it('giữ path nội bộ', () => {
    expect(safeNextPath('/invite/abc')).toBe('/invite/abc')
    expect(safeNextPath('/room/1?x=1')).toBe('/room/1?x=1')
  })
  it('từ chối link ngoài / mơ hồ', () => {
    for (const raw of ['//evil.com', 'https://evil.com', '/\\evil.com', '/\tevil', '/a\\b', null, '', 'invite/abc']) {
      expect(safeNextPath(raw)).toBeNull()
    }
  })
  it('từ chối quá 512 ký tự', () => {
    expect(safeNextPath('/' + 'a'.repeat(512))).toBeNull()
  })
})
