import { ref, watch } from 'vue'

// Le style affiché au lancement. Changer cette ligne pour fixer le choix du groupe.
const STYLE_PAR_DEFAUT: Style = 'nuit'

export const STYLES = ['nuit', 'affiche', 'plan', 'bulles'] as const
export type Style = (typeof STYLES)[number]

const CLE = 'discord-like-slides-style'
const estStyle = (valeur: string | null): valeur is Style => STYLES.includes(valeur as Style)

// Ordre de priorité : ?style=plan dans l'URL, puis dernier style choisi avec la touche S, puis défaut.
const demande = new URLSearchParams(location.search).get('style')
const memorise = localStorage.getItem(CLE)
export const style = ref<Style>(
  estStyle(demande) ? demande : estStyle(memorise) ? memorise : STYLE_PAR_DEFAUT,
)

watch(style, (valeur) => (document.documentElement.dataset.style = valeur), { immediate: true })

// La fenêtre du présentateur et celle du public changent de style ensemble.
addEventListener('storage', (e) => {
  if (e.key === CLE && estStyle(e.newValue)) style.value = e.newValue
})

export function styleSuivant() {
  style.value = STYLES[(STYLES.indexOf(style.value) + 1) % STYLES.length]!
  localStorage.setItem(CLE, style.value)
}
