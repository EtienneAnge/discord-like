import { ref } from 'vue'
import { authUrl, socialUrl } from '../stores/session'
import { apiRequest, errorMessage } from './api'

export interface Person {
  id: string
  username: string
  avatarUrl: string | null
}

export type Friend = Person & { online: boolean }
export type IncomingRequest = Person & { requestId: string }

interface FriendSummary {
  userId: string
  status: 'ONLINE' | 'IDLE' | 'DND' | 'OFFLINE'
}

interface FriendRequest {
  id: string
  requesterId: string
}

const getPerson = (id: string) => apiRequest<Person>(`${authUrl}/users/${id}`)

export function sendFriendRequest(userId: string) {
  return apiRequest(`${socialUrl}/friends/requests`, {
    method: 'POST',
    body: JSON.stringify({ targetUserId: userId }),
  })
}

export function useFriends() {
  const friends = ref<Friend[]>([])
  const requests = ref<IncomingRequest[]>([])
  const error = ref('')
  const loading = ref(false)

  async function fetchAll() {
    const list = await apiRequest<{ friends: FriendSummary[] }>(`${socialUrl}/friends`)
    const incoming = await apiRequest<{ requests: FriendRequest[] }>(
      `${socialUrl}/friends/requests?direction=incoming`,
    )
    friends.value = await Promise.all(
      list.friends.map(async (friend) => ({
        ...(await getPerson(friend.userId)),
        online: friend.status !== 'OFFLINE',
      })),
    )
    requests.value = await Promise.all(
      incoming.requests.map(async (request) => ({
        ...(await getPerson(request.requesterId)),
        requestId: request.id,
      })),
    )
  }

  async function run(action?: () => Promise<unknown>) {
    loading.value = true
    error.value = ''
    try {
      await action?.()
      await fetchAll()
    } catch (e) {
      error.value = errorMessage(e)
    } finally {
      loading.value = false
    }
  }

  const answer = (requestId: string, choice: 'accept' | 'decline') =>
    run(() => apiRequest(`${socialUrl}/friends/requests/${requestId}/${choice}`, { method: 'POST' }))

  return {
    friends,
    requests,
    error,
    loading,
    load: () => run(),
    accept: (requestId: string) => answer(requestId, 'accept'),
    decline: (requestId: string) => answer(requestId, 'decline'),
    remove: (friendId: string) =>
      run(() => apiRequest(`${socialUrl}/friends/${friendId}`, { method: 'DELETE' })),
  }
}
