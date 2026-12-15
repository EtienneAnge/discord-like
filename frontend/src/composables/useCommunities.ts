import { ref, watch, type Ref } from 'vue'
import { communityUrl } from '../stores/session'
import { apiRequest, errorMessage } from './api'

export { errorMessage }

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

export function useCommunities(communityId: Ref<string>) {
  const communities = ref<Community[]>([])
  const channels = ref<Channel[]>([])
  const error = ref('')
  // Until the lists arrive, an id missing from them may still exist: not "not found" yet
  const communitiesLoaded = ref(false)
  const channelsLoaded = ref(false)
  const channelsLoading = ref(false)

  const request = <T>(path: string, init: RequestInit = {}) =>
    apiRequest<T>(`${communityUrl}${path}`, init)

  const post = <T>(path: string, body: object) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body) })

  async function loadCommunities() {
    error.value = ''
    try {
      communities.value = await request<Community[]>('/communities')
      communitiesLoaded.value = true
    } catch (e) {
      error.value = errorMessage(e)
    }
  }

  async function loadChannels(id: string) {
    error.value = ''
    channels.value = []
    channelsLoaded.value = false
    channelsLoading.value = !!id
    if (!id) return
    try {
      const list = await request<Channel[]>(`/communities/${id}/channels`)
      // Ignore the answer if the user switched community in the meantime
      if (id === communityId.value) {
        channels.value = list
        channelsLoaded.value = true
      }
    } catch (e) {
      error.value = errorMessage(e)
    } finally {
      if (id === communityId.value) channelsLoading.value = false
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

  // The caller removes it from the list (forgetCommunity) once it has moved away from it
  async function leaveCommunity(id: string) {
    await request<null>(`/communities/${id}/leave`, { method: 'POST' })
  }

  async function renameCommunity(id: string, name: string) {
    const renamed = await request<Community>(`/communities/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    })
    communities.value = communities.value.map((c) => (c.id === id ? renamed : c))
  }

  // Like leaveCommunity: the caller calls forgetCommunity once it has moved away from it
  async function deleteCommunity(id: string) {
    await request<null>(`/communities/${id}`, { method: 'DELETE' })
  }

  function forgetCommunity(id: string) {
    communities.value = communities.value.filter((c) => c.id !== id)
  }

  async function renameChannel(id: string, name: string) {
    const renamed = await request<Channel>(`/channels/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    })
    channels.value = channels.value.map((c) => (c.id === id ? renamed : c))
  }

  // Like leaveCommunity: the caller calls forgetChannel once it has moved away from it
  async function deleteChannel(id: string) {
    await request<null>(`/channels/${id}`, { method: 'DELETE' })
  }

  function forgetChannel(id: string) {
    channels.value = channels.value.filter((c) => c.id !== id)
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
    communitiesLoaded,
    channelsLoaded,
    channelsLoading,
    loadCommunities,
    createCommunity,
    joinCommunity,
    leaveCommunity,
    renameCommunity,
    deleteCommunity,
    forgetCommunity,
    createChannel,
    renameChannel,
    deleteChannel,
    forgetChannel,
  }
}
