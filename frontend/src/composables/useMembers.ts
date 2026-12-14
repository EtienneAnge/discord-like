import { ref, watch, type Ref } from 'vue'
import { useSessionStore, authUrl, communityUrl, socialUrl } from '../stores/session'
import { apiRequest, errorMessage } from './api'

interface Member {
  id: string
  username: string
  avatarUrl: string | null
  online: boolean
}

interface Profile {
  id: string
  username: string
  avatarUrl: string | null
}

interface Status {
  userId: string
  status: 'ONLINE' | 'IDLE' | 'DND' | 'OFFLINE'
}

async function loadOnlineIds(ids: string[]) {
  const online = new Set<string>()
  try {
    for (let start = 0; start < ids.length; start += 100) {
      const batch = ids.slice(start, start + 100).join(',')
      const { statuses } = await apiRequest<{ statuses: Status[] }>(
        `${socialUrl}/status?userIds=${batch}`,
      )
      statuses
        .filter((s) => s.status !== 'OFFLINE')
        .forEach((s) => online.add(s.userId))
    }
  } catch {
    return online
  }
  return online
}

export function useMembers(communityId: Ref<string>) {
  const session = useSessionStore()
  const members = ref<Member[]>([])
  const error = ref('')

  async function load(id: string) {
    error.value = ''
    members.value = []
    if (!id) return
    try {
      await session.setStatus('ONLINE')
      const ids = await apiRequest<string[]>(`${communityUrl}/communities/${id}/members`)
      const [profiles, online] = await Promise.all([
        Promise.all(ids.map((userId) => apiRequest<Profile>(`${authUrl}/users/${userId}`))),
        loadOnlineIds(ids),
      ])
      if (id !== communityId.value) return
      members.value = profiles.map((profile) => ({
        id: profile.id,
        username: profile.username,
        avatarUrl: profile.avatarUrl,
        online: online.has(profile.id),
      }))
    } catch (e) {
      if (id === communityId.value) error.value = errorMessage(e)
    }
  }

  watch(communityId, load, { immediate: true })

  return { members, error }
}
