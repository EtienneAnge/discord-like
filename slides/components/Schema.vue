<script setup lang="ts">
import { useId } from 'vue'

// Schéma fait de boîtes et de flèches, placées à la main dans un repère de `l` × `h` pixels.
// Les couleurs viennent du style choisi (styles/base.css).
export interface Boite {
  x: number
  y: number
  l: number
  h: number
  titre: string
  sous?: string
  base?: boolean // dessinée en cylindre
  ton?: 'fort' | 'alerte'
}
export interface Lien {
  d: string // tracé SVG
  texte?: string
  tx?: number
  ty?: number
  ancre?: 'start' | 'middle' | 'end'
  ton?: 'fort' | 'alerte'
  pointille?: boolean
}
defineProps<{ l: number; h: number; titre: string; boites: Boite[]; liens: Lien[] }>()

// Plusieurs slides sont dans la page en même temps : les flèches ont besoin d'un id unique
const id = useId()
const tons = ['', 'fort', 'alerte']

const cylindre = ({ x, y, l, h }: Boite) =>
  `M${x} ${y + 9} a${l / 2} 9 0 0 1 ${l} 0 v${h - 18} a${l / 2} 9 0 0 1 ${-l} 0 z` +
  `M${x} ${y + 9} a${l / 2} 9 0 0 0 ${l} 0`
const milieu = (b: Boite) => b.y + b.h / 2 + (b.base ? 6 : 0)
</script>

<template>
  <svg class="schema" :viewBox="`0 0 ${l} ${h}`" role="img" :aria-label="titre">
    <defs>
      <marker
        v-for="ton in tons" :id="`${id}-${ton}`" :key="ton" viewBox="0 0 10 10" refX="9" refY="5"
        markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto-start-reverse"
      >
        <path d="M0 0 L10 5 L0 10 z" class="pointe" :class="ton" />
      </marker>
    </defs>
    <template v-for="(lien, i) in liens" :key="i">
      <path
        :d="lien.d" class="lien" :class="[lien.ton, { pointille: lien.pointille }]"
        :marker-end="`url(#${id}-${lien.ton ?? ''})`"
      />
      <text v-if="lien.texte" class="legende" :x="lien.tx" :y="lien.ty" :text-anchor="lien.ancre ?? 'middle'">
        {{ lien.texte }}
      </text>
    </template>
    <g v-for="b in boites" :key="b.titre + b.x + b.y">
      <path v-if="b.base" :d="cylindre(b)" class="boite" :class="b.ton" />
      <rect v-else :x="b.x" :y="b.y" :width="b.l" :height="b.h" class="boite" :class="b.ton" />
      <text class="titre" text-anchor="middle" :x="b.x + b.l / 2" :y="milieu(b) + (b.sous ? -4 : 7)">{{ b.titre }}</text>
      <text v-if="b.sous" text-anchor="middle" :x="b.x + b.l / 2" :y="milieu(b) + 19">{{ b.sous }}</text>
    </g>
  </svg>
</template>
