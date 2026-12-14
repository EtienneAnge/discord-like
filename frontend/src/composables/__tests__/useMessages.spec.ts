import { describe, expect, it } from 'vitest'
import { mergeMessages, PAGE_SIZE, type Message } from '../useMessages'

// Ids sort like UUIDv7: a higher number is a newer message
const message = (n: number, content = `message ${n}`): Message => ({
  id: `0190a8f0-0000-7000-8000-${String(n).padStart(12, '0')}`,
  channelId: 'channel',
  authorId: 'author',
  content,
  createdAt: '2026-12-14T10:00:00Z',
  editedAt: null,
})
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => message(from + i))
const ids = (list: Message[]) => list.map((m) => Number(m.id.slice(-12)))

describe('mergeMessages', () => {
  it('shows messages oldest first, whatever order the API sends them in', () => {
    expect(ids(mergeMessages([], [message(3), message(1), message(2)], true))).toEqual([1, 2, 3])
  })

  it('adds new messages and updates edited ones', () => {
    const merged = mergeMessages(range(1, 2), [message(1), message(2, 'edited'), message(3)], true)
    expect(ids(merged)).toEqual([1, 2, 3])
    expect(merged[1]!.content).toBe('edited')
  })

  it('removes a message deleted from a channel that fits in one page', () => {
    expect(ids(mergeMessages(range(1, 3), [message(1), message(3)], true))).toEqual([1, 3])
  })

  it('removes every message when the channel became empty', () => {
    expect(mergeMessages(range(1, 3), [], true)).toEqual([])
  })

  it('keeps older pages loaded before the latest page', () => {
    const latest = range(11, 10 + PAGE_SIZE)
    expect(ids(mergeMessages(range(1, 10 + PAGE_SIZE), latest, true))).toEqual(
      ids(range(1, 10 + PAGE_SIZE)),
    )
  })

  it('does not remove anything when adding an older page', () => {
    expect(ids(mergeMessages(range(5, 6), [message(1)]))).toEqual([1, 5, 6])
  })
})
