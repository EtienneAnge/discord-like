import { ref, watch, type Ref } from 'vue'
import { authUrl, communityUrl, socialUrl, type Status } from '../stores/session'
import { apiRequest, errorMessage } from './api'
import { useStatus } from './useStatus'

export interface Member {
  id: string
  username: string
  avatarUrl: string | null
  status: Status
}

interface Profile {
  id: string
  username: string
  avatarUrl: string | null
}

interface UserStatus {
  userId: string
  status: Status
}

// If the social service fails, members are still listed, as offline
async function loadStatuses(ids: string[]) {
  const found = new Map<string, Status>()
  try {
    for (let start = 0; start < ids.length; start += 100) {
      const batch = ids.slice(start, start + 100).join(',')
      const { statuses } = await apiRequest<{ statuses: UserStatus[] }>(
        `${socialUrl}/status?userIds=${batch}`,
      )
      statuses.forEach((s) => found.set(s.userId, s.status))
    }
  } catch {
    return found
  }
  return found
}

export function useMembers(communityId: Ref<string>) {
  const { goOnline } = useStatus()
  const members = ref<Member[]>([])
  const error = ref('')
  const loading = ref(false)

  // Authors already looked up: someone who really left must not trigger a request per message
  const lookedUp = new Set<string>()

  async function fetchMembers(id: string): Promise<Member[]> {
    const ids = await apiRequest<string[]>(`${communityUrl}/communities/${id}/members`)
    const [profiles, statuses] = await Promise.all([
      Promise.all(ids.map((userId) => apiRequest<Profile>(`${authUrl}/users/${userId}`))),
      loadStatuses(ids),
    ])
    return profiles.map((profile) => ({
      id: profile.id,
      username: profile.username,
      avatarUrl: profile.avatarUrl,
      status: statuses.get(profile.id) ?? 'OFFLINE',
    }))
  }

  async function load(id: string) {
    error.value = ''
    lookedUp.clear()
    members.value = []
    loading.value = !!id
    if (!id) return
    try {
      await goOnline().catch(() => {})
      const list = await fetchMembers(id)
      if (id === communityId.value) members.value = list
    } catch (e) {
      if (id === communityId.value) error.value = errorMessage(e)
    } finally {
      if (id === communityId.value) loading.value = false
    }
  }

  // A message from someone missing from the list: they may have joined since it was loaded.
  // The list is reloaded in the background, without clearing what is on screen.
  async function ensureMembers(userIds: string[]) {
    const id = communityId.value
    if (!id || loading.value) return
    const known = new Set(members.value.map((member) => member.id))
    const missing = userIds.filter((userId) => !known.has(userId) && !lookedUp.has(userId))
    if (missing.length === 0) return
    missing.forEach((userId) => lookedUp.add(userId))
    try {
      const list = await fetchMembers(id)
      if (id !== communityId.value) return
      members.value = list
      error.value = ''
    } catch {
      // Not blocking: the list stays as it was, the next message tries again
      if (id === communityId.value) missing.forEach((userId) => lookedUp.delete(userId))
    }
  }

  watch(communityId, load, { immediate: true })

  return { members, error, loading, ensureMembers }
}
