<script setup lang="ts">
import { RouterLink, type RouteLocationRaw } from 'vue-router'

defineProps<{
  title: string
  text: string
  back: RouteLocationRaw
  backLabel: string
}>()
</script>

<template>
  <section aria-labelledby="not-found-title">
    <p class="code" aria-hidden="true">404</p>
    <h1 id="not-found-title">{{ title }}</h1>
    <p>{{ text }}</p>
    <RouterLink :to="back">{{ backLabel }}</RouterLink>
  </section>
</template>

<style scoped>
section {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  margin: auto;
  padding: 2rem 1rem;
  text-align: center;
}

.code {
  font-size: 4rem;
  font-weight: bold;
  line-height: 1;
  opacity: 0.3;
}

h1 {
  font-size: 1.3rem;
  font-weight: bold;
}

a {
  padding: 0.4rem 1rem;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  color: inherit;
  text-decoration: none;
}

a:hover {
  background: var(--color-background-mute);
}
</style>
