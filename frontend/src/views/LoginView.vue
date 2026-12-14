<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore, authUrl } from '../stores/session'
import ThemePicker from '../components/ThemePicker.vue'

const session = useSessionStore()
const router = useRouter()
const route = useRoute()

const registering = ref(false)
const username = ref('')
const email = ref('')
const password = ref('')
const message = ref('')
const failed = ref(false)
const loading = ref(false)

function show(text: string, isError = false) {
  message.value = text
  failed.value = isError
}

const googleErrors: Record<string, string> = {
  refused: 'Connexion avec Google annulée.',
  email_taken: 'Un compte existe déjà avec cet e-mail, connecte-toi avec ton mot de passe.',
}

function signInWithGoogle() {
  sessionStorage.setItem('google_sign_in', 'started')
  window.location.assign(`${authUrl}/auth/google/login`)
}

onMounted(async () => {
  const params = new URLSearchParams(route.hash.slice(1))
  const token = params.get('token')
  const refreshToken = params.get('refresh_token')
  const error = params.get('error')
  if (!token && !error) return

  const expected = sessionStorage.getItem('google_sign_in') === 'started'
  sessionStorage.removeItem('google_sign_in')
  await router.replace({ hash: '' })
  if (!expected) return

  if (token && refreshToken) {
    session.save({ token, refresh_token: refreshToken })
    await router.replace('/chat')
  } else {
    show(googleErrors[error ?? ''] ?? 'Connexion avec Google impossible.', true)
  }
})

async function submit() {
  loading.value = true
  show('')
  try {
    if (registering.value) {
      await session.register(username.value, email.value, password.value)
      registering.value = false
      show('Compte créé, tu peux te connecter.')
    } else {
      await session.login(email.value, password.value)
      password.value = ''
      router.push('/chat')
    }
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
    <ThemePicker class="theme" />
    <h1>{{ registering ? 'Inscription' : 'Connexion' }}</h1>

    <form @submit.prevent="submit">
      <label v-if="registering">
        Pseudo
        <input v-model="username" required minlength="3" maxlength="32" autocomplete="username" />
      </label>
      <label>
        E-mail
        <input v-model="email" type="email" required autocomplete="email" />
      </label>
      <label>
        Mot de passe
        <input
          v-model="password"
          type="password"
          required
          :minlength="registering ? 8 : 1"
          maxlength="128"
          :autocomplete="registering ? 'new-password' : 'current-password'"
        />
      </label>
      <button :disabled="loading">{{ registering ? "S'inscrire" : 'Se connecter' }}</button>
    </form>

    <button type="button" @click="signInWithGoogle">Se connecter avec Google</button>

    <p :role="failed ? 'alert' : 'status'">{{ message }}</p>

    <button type="button" @click="((registering = !registering), show(''))">
      {{ registering ? "J'ai déjà un compte" : 'Créer un compte' }}
    </button>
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

input,
button {
  padding: 0.5rem;
  font: inherit;
}

.theme {
  align-self: flex-end;
}
</style>
