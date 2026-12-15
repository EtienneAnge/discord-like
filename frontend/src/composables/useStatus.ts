import { socialUrl, useSessionStore, type Status } from '../stores/session'
import { apiRequest } from './api'

export const STATUS_LABELS: Record<Status, string> = {
  ONLINE: 'En ligne',
  IDLE: 'Absent',
  DND: 'Ne pas déranger',
  OFFLINE: 'Hors ligne',
}

// OFFLINE is not a choice: it is set when the user logs out
export const STATUS_CHOICES: Status[] = ['ONLINE', 'IDLE', 'DND']

export function useStatus() {
  const session = useSessionStore()
  const url = `${socialUrl}/status/me`

  async function changeStatus(status: Status) {
    const updated = await apiRequest<{ status: Status }>(url, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    })
    session.status = updated.status
  }

  // Marks the user as online, unless they already chose another status (away, do not disturb)
  async function goOnline() {
    const current = await apiRequest<{ status: Status }>(url)
    if (current.status === 'OFFLINE') await changeStatus('ONLINE')
    else session.status = current.status
  }

  return { changeStatus, goOnline }
}
