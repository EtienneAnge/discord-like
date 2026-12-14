import { ref, watch } from 'vue'

export type Theme = 'system' | 'light' | 'dark'

export const THEMES: { value: Theme; label: string }[] = [
  { value: 'system', label: 'Système' },
  { value: 'light', label: 'Clair' },
  { value: 'dark', label: 'Sombre' },
]

const STORAGE_KEY = 'theme'
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

const stored = localStorage.getItem(STORAGE_KEY)
// Shared by every component: changing it anywhere changes the whole app
const theme = ref<Theme>(THEMES.some((t) => t.value === stored) ? (stored as Theme) : 'system')

// The CSS only knows light and dark (base.css): "system" is resolved here
function apply() {
  const dark = theme.value === 'dark' || (theme.value === 'system' && systemDark.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

// Called once in main.ts, before the app is mounted, so the page never flashes the wrong theme
export function initTheme() {
  apply()
  systemDark.addEventListener('change', apply)
  watch(theme, (value) => {
    localStorage.setItem(STORAGE_KEY, value)
    apply()
  })
}

export function useTheme() {
  return { theme, themes: THEMES }
}
