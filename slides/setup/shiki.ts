import { defineShikiSetup } from '@slidev/types'
import { createCssVariablesTheme } from 'shiki'

// Les couleurs du code viennent des variables CSS du style choisi (styles/base.css)
const theme = createCssVariablesTheme({ name: 'css-variables', variablePrefix: '--shiki-' })

export default defineShikiSetup(() => ({ themes: { light: theme, dark: theme } }))
