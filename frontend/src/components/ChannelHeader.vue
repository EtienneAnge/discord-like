<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import type { Channel } from '../composables/useCommunities'
import EditableTitle from './EditableTitle.vue'

const props = defineProps<{
  channel: Channel
  // Only the community owner can rename or delete a channel
  isOwner: boolean
  rename: (name: string) => Promise<unknown>
  remove: () => Promise<unknown>
}>()

const labels = computed(() => ({
  rename: 'Renommer le salon',
  input: 'Nouveau nom du salon',
  remove: 'Supprimer le salon',
  confirm: `Supprimer le salon # ${props.channel.name} et tous ses messages ?`,
}))
</script>

<template>
  <header>
    <RouterLink
      class="back"
      :to="{ name: 'chat', params: { communityId: channel.communityId } }"
      aria-label="Retour aux salons"
    >
      ←
    </RouterLink>
    <EditableTitle
      class="title"
      :name="channel.name"
      prefix="# "
      :level="1"
      :editable="isOwner"
      :rename="rename"
      :remove="remove"
      :labels="labels"
    />
  </header>
</template>

<style scoped>
header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding-bottom: 0.75rem;
  border-bottom: 1px solid var(--color-border);
}

.title {
  flex: 1;
}

.back {
  display: none;
  padding: 0 0.5rem;
  color: inherit;
  font-size: 1.3rem;
  text-decoration: none;
}

/* Phone: the channel list is hidden, the arrow leads back to it */
@media (max-width: 600px) {
  .back {
    display: block;
  }
}
</style>
