import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { apiRequest } from '../api'
import { useMembers } from '../useMembers'

vi.mock('../api', () => ({
  apiRequest: vi.fn<(url: string) => Promise<unknown>>(),
  errorMessage: (error: Error) => error.message,
}))
vi.mock('../useStatus', () => ({ useStatus: () => ({ goOnline: async () => {} }) }))

let memberIds: string[]
let failing: boolean
const listRequests = () =>
  vi.mocked(apiRequest).mock.calls.filter(([url]) => url.endsWith('/members')).length

beforeEach(() => {
  memberIds = ['alice']
  failing = false
  vi.mocked(apiRequest).mockReset()
  vi.mocked(apiRequest).mockImplementation(async (url) => {
    if (failing) throw new Error('down')
    if (url.endsWith('/members')) return memberIds
    if (url.includes('/status?')) return { statuses: [] }
    const id = url.slice(url.lastIndexOf('/') + 1)
    return { id, username: id, avatarUrl: null }
  })
})

async function openCommunity() {
  const result = effectScope().run(() => useMembers(ref('community')))!
  await vi.waitFor(() => expect(result.loading.value).toBe(false))
  return result
}

describe('ensureMembers', () => {
  it('finds someone who joined after the list was loaded', async () => {
    const { members, ensureMembers } = await openCommunity()
    memberIds = ['alice', 'bob']

    await ensureMembers(['alice', 'bob'])

    expect(members.value.map((m) => m.username)).toEqual(['alice', 'bob'])
  })

  it('looks up a former member only once', async () => {
    const { ensureMembers } = await openCommunity()

    await ensureMembers(['gone'])
    await ensureMembers(['gone'])

    expect(listRequests()).toBe(2) // opening, then one lookup
  })

  it('keeps the list on failure and tries again at the next message', async () => {
    const { members, ensureMembers } = await openCommunity()
    memberIds = ['alice', 'bob']
    failing = true
    await ensureMembers(['bob'])
    expect(members.value).toHaveLength(1)

    failing = false
    await ensureMembers(['bob'])
    expect(members.value).toHaveLength(2)
  })
})
