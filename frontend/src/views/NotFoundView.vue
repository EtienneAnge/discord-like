<script setup lang="ts">
import NotFound from '../components/NotFound.vue'
</script>

<template>
  <main>
    <NotFound
      title="Page introuvable"
      text="Cette page n'existe pas ou a été déplacée."
      back="/"
      back-label="Retour à l'accueil"
    />
  </main>
</template>

<style scoped>
main {
  display: flex;
  min-height: 80vh;
}
</style>
