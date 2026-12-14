<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useSessionStore, authUrl } from '../stores/session'
import ThemePicker from '../components/ThemePicker.vue'
import Avatar from '../components/Avatar.vue'

const session = useSessionStore()
const router = useRouter()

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
  } catch {
    show('Service indisponible.', true)
  }
})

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
    const offline = error instanceof TypeError || error instanceof SyntaxError
    show(offline ? 'Service indisponible.' : (error as Error).message, true)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main>
    <h1>Mon profil</h1>

    <Avatar class="big" :username="username || '?'" :avatar-url="avatarUrl || null" size="6rem" />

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
button {
  padding: 0.5rem;
  font: inherit;
}
</style>
