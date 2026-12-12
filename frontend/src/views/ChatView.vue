<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useSessionStore, communityUrl } from '../stores/session'
import { useMembers } from '../composables/useMembers'
import MemberList from '../components/MemberList.vue'
import UserBadge from '../components/UserBadge.vue'

const session = useSessionStore()
const router = useRouter()

const communityId = ref('')
const { members, error } = useMembers(communityId)

async function disconnect() {
  await session.logout()
  router.push('/login')
}

onMounted(async () => {
  if (!(await session.loadProfile())) return disconnect()
  try {
    const response = await session.authFetch(`${communityUrl}/communities`)
    const communities = await response.json()
    communityId.value = communities[0]?.id ?? ''
  } catch {
    communityId.value = ''
  }
})
</script>

<template>
  <div class="page">
    <main>
      <h1>Bienvenue {{ session.username }}</h1>
      <p v-if="error" role="alert">{{ error }}</p>
    </main>

    <UserBadge :username="session.username" :avatar-url="session.avatarUrl" @logout="disconnect" />

    <MemberList :members="members" />
  </div>
</template>

<style scoped>
.page {
  position: fixed;
  inset: 0;
  display: grid;
  grid-template-columns: 1fr 14rem;
}

main {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  align-self: start;
  max-width: 20rem;
  margin: 2rem auto;
}

@media (max-width: 600px) {
  .page {
    grid-template-columns: 1fr;
  }
}

button {
  padding: 0.5rem;
  font: inherit;
}
</style>
