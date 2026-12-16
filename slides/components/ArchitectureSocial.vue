<script setup lang="ts">
import type { Boite, Lien } from './Schema.vue'

const boites: Boite[] = [
  { x: 0, y: 124, l: 170, h: 72, titre: 'Gateway', sous: 'nginx + JWT' },
  { x: 380, y: 120, l: 260, h: 80, titre: 'social :3004', sous: 'Express, verifyJwt, Zod', ton: 'fort' },
  { x: 390, y: 0, l: 240, h: 68, titre: 'auth', sous: 'JWKS, clé publique' },
  { x: 390, y: 250, l: 240, h: 66, titre: 'Prometheus', sous: 'métriques & alertes' },
  { x: 866, y: 120, l: 270, h: 80, titre: 'Base social', sous: 'PostgreSQL, rôle dédié', base: true },
]

const liens: Lien[] = [
  { d: 'M170 160 H380', texte: '/friends, /status', tx: 275, ty: 148, ton: 'fort' },
  { d: 'M510 120 V68', texte: 'clé publique en cache', tx: 524, ty: 100, ancre: 'start', pointille: true },
  { d: 'M640 160 H866', texte: 'SQL paramétré', tx: 753, ty: 148, ton: 'fort' },
  { d: 'M510 250 V200', texte: 'GET /metrics', tx: 524, ty: 232, ancre: 'start', pointille: true },
]
</script>

<template>
  <Schema :l="1136" :h="318" titre="Architecture du microservice social" :boites="boites" :liens="liens" />
</template>
