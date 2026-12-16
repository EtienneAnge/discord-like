<script setup lang="ts">
import type { Boite, Lien } from './Schema.vue'

const boites: Boite[] = [
  { x: 40, y: 0, l: 190, h: 74, titre: 'auth', sous: 'clé privée', ton: 'fort' },
  { x: 40, y: 290, l: 190, h: 74, titre: 'Navigateur' },
  { x: 440, y: 130, l: 220, h: 100, titre: 'Autres services', sous: 'clé publique en cache' },
]
const liens: Lien[] = [
  { d: 'M100 290 V74', texte: 'connexion', tx: 90, ty: 188, ancre: 'end' },
  { d: 'M170 74 V290', texte: 'JWT, 5 min', tx: 182, ty: 188, ancre: 'start', ton: 'fort' },
  { d: 'M230 327 H550 V230', texte: 'requête + JWT', tx: 390, ty: 315 },
  { d: 'M550 130 V37 H230', texte: 'lecture du JWKS, une fois', tx: 390, ty: 25, pointille: true },
]
</script>

<template>
  <Schema :l="660" :h="366" titre="Vérification locale du JWT" :boites="boites" :liens="liens" />
</template>
