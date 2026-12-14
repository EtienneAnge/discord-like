import { ref, watch, type Ref } from 'vue'
import { useSessionStore, authUrl, communityUrl } from '../stores/session'

interface Member {
  id: string
  username: string
  avatarUrl: string | null
  online: boolean
}

export function useMembers(communityId: Ref<string>) {
  const session = useSessionStore()
  const members = ref<Member[]>([])
  const error = ref('')

  async function get(url: string) {
    const response = await session.authFetch(url)
    if (!response.ok) throw new Error('Chargement impossible.')
    return response.json()
  }

  async function load(id: string) {
    error.value = ''
    if (!id) {
      members.value = []
      return
    }
    try {
      const ids: string[] = await get(`${communityUrl}/communities/${id}/members`)
      const profiles = await Promise.all(ids.map((userId) => get(`${authUrl}/users/${userId}`)))
      members.value = profiles.map((profile) => ({
        id: profile.id,
        username: profile.username,
        avatarUrl: profile.avatarUrl,
        online: profile.id === session.userId,
      }))
    } catch (e) {
      const offline = e instanceof TypeError || e instanceof SyntaxError
      error.value = offline ? 'Service indisponible.' : (e as Error).message
    }
  }

  watch(communityId, load, { immediate: true })

  return { members, error }
}
