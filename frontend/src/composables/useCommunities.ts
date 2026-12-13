import { ref, watch, type Ref } from 'vue'
import { useSessionStore, communityUrl } from '../stores/session'

export interface Community {
  id: string
  name: string
  ownerId: string
  inviteCode: string
}

export interface Channel {
  id: string
  communityId: string
  name: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Route params are user input: only well-formed ids are ever put in a URL
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value)

export function errorMessage(error: unknown) {
  const offline = error instanceof TypeError || error instanceof SyntaxError
  return offline ? 'Service indisponible.' : (error as Error).message
}

export function useCommunities(communityId: Ref<string>) {
  const session = useSessionStore()
  const communities = ref<Community[]>([])
  const channels = ref<Channel[]>([])
  const error = ref('')

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await session.authFetch(`${communityUrl}${path}`, {
      ...init,
      headers: init.body ? { 'content-type': 'application/json' } : {},
    })
    const data = response.status === 204 ? null : await response.json()
    if (!response.ok) throw new Error(data?.detail ?? 'Erreur inattendue.')
    return data as T
  }

  const post = <T>(path: string, body: object) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body) })

  async function loadCommunities() {
    error.value = ''
    try {
      communities.value = await request<Community[]>('/communities')
    } catch (e) {
      error.value = errorMessage(e)
    }
  }

  async function loadChannels(id: string) {
    error.value = ''
    channels.value = []
    if (!id) return
    try {
      const list = await request<Channel[]>(`/communities/${id}/channels`)
      // Ignore the answer if the user switched community in the meantime
      if (id === communityId.value) channels.value = list
    } catch (e) {
      error.value = errorMessage(e)
    }
  }

  function add(community: Community) {
    if (!communities.value.some((c) => c.id === community.id)) communities.value.push(community)
    return community
  }

  async function createCommunity(name: string) {
    return add(await post<Community>('/communities', { name }))
  }

  async function joinCommunity(inviteCode: string) {
    return add(await post<Community>('/communities/join', { inviteCode }))
  }

  async function createChannel(name: string) {
    const channel = await post<Channel>(`/communities/${communityId.value}/channels`, { name })
    channels.value.push(channel)
    return channel
  }

  watch(communityId, loadChannels, { immediate: true })

  return {
    communities,
    channels,
    error,
    loadCommunities,
    createCommunity,
    joinCommunity,
    createChannel,
  }
}
