<script setup lang="ts">
import { RouterLink } from 'vue-router'
import type { Community } from '../composables/useCommunities'

defineProps<{
  communities: Community[]
  selectedId: string
}>()

const emit = defineEmits<{ add: [] }>()
</script>

<template>
  <nav aria-label="Communautés">
    <ul>
      <li v-for="community in communities" :key="community.id">
        <RouterLink
          :to="{ name: 'chat', params: { communityId: community.id } }"
          :title="community.name"
          :aria-label="community.name"
          :aria-current="community.id === selectedId ? 'page' : undefined"
        >
          {{ community.name.slice(0, 2).toUpperCase() }}
        </RouterLink>
      </li>
    </ul>
    <button
      type="button"
      title="Créer ou rejoindre une communauté"
      aria-label="Créer ou rejoindre une communauté"
      @click="emit('add')"
    >
      +
    </button>
  </nav>
</template>

<style scoped>
nav {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 0;
  border-right: 1px solid var(--color-border);
  background: var(--color-background-mute);
  overflow-y: auto;
}

ul {
  display: contents;
  list-style: none;
}

a,
button {
  flex: none;
  display: grid;
  place-items: center;
  width: 3rem;
  height: 3rem;
  border: none;
  border-radius: 50%;
  background: var(--color-background);
  color: inherit;
  font: inherit;
  font-weight: bold;
  text-decoration: none;
  cursor: pointer;
  transition: border-radius 0.15s;
}

a:hover,
a[aria-current='page'],
button:hover {
  border-radius: 30%;
}

a[aria-current='page'] {
  outline: 2px solid currentColor;
}

button {
  font-size: 1.5rem;
  font-weight: normal;
}
</style>
