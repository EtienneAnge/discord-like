<script setup lang="ts">
import type { Boite, Lien } from './Schema.vue'

const boites: Boite[] = [
  { x: 0, y: 70, l: 230, h: 78, titre: 'Routes HTTP', sous: 'Express, validation Zod' },
  { x: 310, y: 70, l: 220, h: 78, titre: 'SocialService', sous: 'règles métier', ton: 'fort' },
  { x: 610, y: 70, l: 230, h: 78, titre: 'ISocialRepository', sous: 'interface' },
  { x: 946, y: 0, l: 190, h: 78, titre: 'PostgreSQL', sous: 'en service' },
  { x: 946, y: 140, l: 190, h: 78, titre: 'En mémoire', sous: 'dans les tests' },
]
const liens: Lien[] = [
  { d: 'M230 109 H310' },
  { d: 'M530 109 H610' },
  { d: 'M946 39 H893 V95 H840', pointille: true },
  { d: 'M946 179 H893 V123 H840', pointille: true },
]
</script>

<template>
  <Schema :l="1136" :h="220" titre="Couches du service social" :boites="boites" :liens="liens" />
</template>
