<script setup lang="ts">
const messages = [
  { x: 90, n: 1, direct: true },
  { x: 210, n: 2, direct: true },
  { x: 420, n: 3, direct: false },
  { x: 540, n: 4, direct: false },
  { x: 1010, n: 5, direct: true },
]
</script>

<template>
  <svg class="schema" viewBox="0 0 1136 196" role="img" aria-label="Messages reçus en direct, manqués, puis rattrapés">
    <path class="lien" d="M0 90 H1136" />
    <path class="lien alerte" d="M310 90 H660" />
    <path class="lien alerte" d="M310 62 V118 M660 62 V118" />
    <text class="titre" x="485" y="26" text-anchor="middle">Connexion coupée</text>
    <text class="titre" x="150" y="26" text-anchor="middle">En direct</text>
    <text class="titre" x="1010" y="26" text-anchor="middle">En direct</text>
    <g v-for="m in messages" :key="m.n">
      <circle :cx="m.x" cy="90" r="22" class="boite" :class="m.direct ? 'fort' : 'alerte'" />
      <text class="titre" :x="m.x" y="97" text-anchor="middle">{{ m.n }}</text>
    </g>
    <path class="lien fort" d="M790 62 V118" />
    <text class="titre" x="790" y="26" text-anchor="middle">Réabonné</text>
    <path class="lien fort" d="M790 118 V150 H420 V118 M540 150 V118" />
    <text class="legende" x="605" y="178" text-anchor="middle">GET de la dernière page : 3 et 4 reviennent de la base</text>
  </svg>
</template>
