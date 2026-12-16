import { defineShortcutsSetup } from '@slidev/types'
import { styleSuivant } from '../styles/style'

export default defineShortcutsSetup((_nav, base) => [
  ...base,
  { name: 'style_suivant', key: 's', fn: styleSuivant, autoRepeat: false },
])
