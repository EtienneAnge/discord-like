<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useSessionStore, authUrl, type Status } from '../stores/session'
import { errorMessage } from '../composables/api'
import { STATUS_CHOICES, STATUS_LABELS, useStatus } from '../composables/useStatus'
import ThemePicker from '../components/ThemePicker.vue'
import UserAvatar from '../components/UserAvatar.vue'

const session = useSessionStore()
const router = useRouter()
const { changeStatus, goOnline } = useStatus()

const email = ref('')
const username = ref('')
const avatarUrl = ref('')
const message = ref('')
const failed = ref(false)
const loading = ref(false)

function show(text: string, isError = false) {
  message.value = text
  failed.value = isError
}

function fill(profile: { email: string; username: string; avatarUrl: string | null }) {
  email.value = profile.email
  username.value = profile.username
  avatarUrl.value = profile.avatarUrl ?? ''
}

async function disconnect() {
  await session.logout()
  router.push('/login')
}

onMounted(async () => {
  try {
    const response = await session.authFetch(`${authUrl}/users/me`)
    if (!response.ok) return disconnect()
    fill(await response.json())
    await goOnline()
  } catch (error) {
    show(errorMessage(error), true)
  }
})

async function pickStatus(event: Event) {
  const select = event.target as HTMLSelectElement
  show('')
  try {
    await changeStatus(select.value as Status)
    show('Statut enregistré.')
  } catch (error) {
    // Not saved: show the current status again
    select.value = session.status ?? ''
    show(errorMessage(error), true)
  }
}

async function save() {
  loading.value = true
  show('')
  try {
    const response = await session.authFetch(`${authUrl}/users/me`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/merge-patch+json' },
      body: JSON.stringify({ username: username.value, avatarUrl: avatarUrl.value || null }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.detail)
    fill(data)
    session.username = data.username
    session.avatarUrl = data.avatarUrl
    show('Profil enregistré.')
  } catch (error) {
    show(errorMessage(error), true)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main>
    <h1>Mon profil</h1>

    <UserAvatar class="big" :username="username || '?'" :avatar-url="avatarUrl || null" size="6rem" />

    <form @submit.prevent="save">
      <label>
        E-mail
        <input :value="email" disabled />
      </label>
      <label>
        Pseudo
        <input v-model="username" required minlength="3" maxlength="32" />
      </label>
      <label>
        Avatar (URL https)
        <input v-model="avatarUrl" type="url" maxlength="2048" />
      </label>
      <button :disabled="loading">Enregistrer</button>
    </form>

    <p :role="failed ? 'alert' : 'status'">{{ message }}</p>

    <section aria-labelledby="status">
      <h2 id="status">Statut</h2>
      <select
        aria-labelledby="status"
        :value="session.status"
        :disabled="!session.status"
        @change="pickStatus"
      >
        <option v-for="choice in STATUS_CHOICES" :key="choice" :value="choice">
          {{ STATUS_LABELS[choice] }}
        </option>
      </select>
    </section>

    <section aria-labelledby="appearance">
      <h2 id="appearance">Apparence</h2>
      <ThemePicker />
    </section>

    <button type="button" @click="router.push('/chat')">Retour</button>
    <button type="button" @click="disconnect">Se déconnecter</button>
  </main>
</template>

<style scoped>
main,
form,
label {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

main {
  max-width: 20rem;
  margin: 0 auto;
  gap: 1rem;
}

.big {
  align-self: center;
}

section {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 1rem;
  border-top: 1px solid var(--color-border);
}

h2 {
  font-size: 1rem;
  font-weight: bold;
}

input,
select,
button {
  padding: 0.5rem;
  font: inherit;
}
</style>
