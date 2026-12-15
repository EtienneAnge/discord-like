<script setup lang="ts">
import { RouterLink } from 'vue-router'
import UserAvatar from './UserAvatar.vue'

defineProps<{
  username: string
  avatarUrl: string | null
}>()

const emit = defineEmits<{ logout: [] }>()
</script>

<template>
  <div>
    <RouterLink to="/profile" aria-label="Mon profil">
      <UserAvatar :username="username || '?'" :avatar-url="avatarUrl" size="2.75rem" />
      <span>{{ username }}</span>
    </RouterLink>
    <RouterLink to="/friends" class="friends">Amis</RouterLink>
    <button type="button" title="Se déconnecter" aria-label="Se déconnecter" @click="emit('logout')">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
        <path d="M16 17l5-5-5-5" />
        <path d="M21 12H9" />
      </svg>
    </button>
  </div>
</template>

<style scoped>
div {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  padding: 0.75rem 1rem;
  border-top: 1px solid var(--color-border);
  border-right: 1px solid var(--color-border);
  background: var(--color-background);
  font-size: 1.1rem;
}

a {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  color: inherit;
  text-decoration: none;
}

a.friends {
  flex: none;
  font-size: 0.9rem;
}

a:hover {
  opacity: 0.7;
}

span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

button {
  flex: none;
  display: grid;
  place-items: center;
  padding: 0.4rem;
  border: none;
  border-radius: 4px;
  background: none;
  color: inherit;
  cursor: pointer;
}

button:hover {
  background: var(--color-background-mute);
}
</style>
