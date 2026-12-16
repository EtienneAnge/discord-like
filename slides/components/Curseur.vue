<script setup lang="ts">
// 36 messages du plus récent (à gauche) au plus ancien. La page demandée commence au 25e.
const cases = Array.from({ length: 36 }, (_, i) => i)
const debut = 24
const fin = 30
const lignes = [
  { titre: 'OFFSET 24', y: 0, lit: true, note: 'la base lit et jette tout ce qui précède' },
  { titre: 'id < curseur', y: 92, lit: false, note: "la base va droit à la page grâce à l’index" },
]
const classe = (i: number, lit: boolean) =>
  i >= debut && i < fin ? 'plein' : lit && i < debut ? 'lu' : 'vide'
</script>

<template>
  <svg class="schema" viewBox="0 0 1136 152" role="img" aria-label="Lignes lues avec OFFSET et avec un curseur">
    <g v-for="l in lignes" :key="l.titre" :transform="`translate(0 ${l.y})`">
      <text class="titre" x="0" y="26">{{ l.titre }}</text>
      <rect v-for="i in cases" :key="i" :x="180 + i * 26.6" y="4" width="20" height="30" :class="classe(i, l.lit)" />
      <text class="legende" x="180" y="57">{{ l.note }}</text>
    </g>
  </svg>
</template>
