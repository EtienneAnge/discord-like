<script setup lang="ts">
import { onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import PersonRow from '../components/PersonRow.vue'
import { STATUS_LABELS } from '../composables/useStatus'
import { useFriends } from '../composables/useFriends'

const { friends, requests, error, loading, load, accept, decline, remove } = useFriends()

onMounted(load)
</script>

<template>
  <main>
    <header>
      <h1>Amis</h1>
      <RouterLink to="/chat" class="back">Retour au chat</RouterLink>
    </header>

    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="loading" role="status">Chargement…</p>

    <section aria-labelledby="requests-title">
      <h2 id="requests-title">Demandes reçues ({{ requests.length }})</h2>
      <ul v-if="requests.length">
        <PersonRow
          v-for="person in requests"
          :key="person.requestId"
          :username="person.username"
          :avatar-url="person.avatarUrl"
        >
          <button type="button" :disabled="loading" @click="accept(person.requestId)">
            Accepter
          </button>
          <button type="button" :disabled="loading" @click="decline(person.requestId)">
            Refuser
          </button>
        </PersonRow>
      </ul>
      <p v-else class="empty">Aucune demande en attente.</p>
    </section>

    <section aria-labelledby="friends-title">
      <h2 id="friends-title">Mes amis ({{ friends.length }})</h2>
      <ul v-if="friends.length">
        <PersonRow
          v-for="friend in friends"
          :key="friend.id"
          :username="friend.username"
          :avatar-url="friend.avatarUrl"
          :detail="STATUS_LABELS[friend.status]"
        >
          <button type="button" :disabled="loading" @click="remove(friend.id)">Retirer</button>
        </PersonRow>
      </ul>
      <p v-else class="empty">Ajoute des amis avec le bouton + de la liste des membres.</p>
    </section>
  </main>
</template>

<style scoped>
main {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  max-width: 30rem;
  margin: 0 auto;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

h1 {
  font-size: 1.5rem;
  font-weight: bold;
}

h2 {
  margin-bottom: 0.5rem;
  font-size: 0.8rem;
  font-weight: bold;
  text-transform: uppercase;
  opacity: 0.7;
}

section {
  padding: 1rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-background-soft);
}

ul {
  padding: 0;
  list-style: none;
}

.empty {
  font-size: 0.9rem;
  opacity: 0.8;
}

.back,
button {
  padding: 0.3rem 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: var(--color-background);
  color: inherit;
  font: inherit;
  text-decoration: none;
  cursor: pointer;
}

.back:hover,
button:hover {
  background: var(--color-background-mute);
}

button:disabled {
  cursor: default;
  opacity: 0.5;
}
</style>
