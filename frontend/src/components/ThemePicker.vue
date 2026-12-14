<script setup lang="ts">
import { useTheme } from '../composables/useTheme'

const { theme, themes } = useTheme()
</script>

<template>
  <!-- Root is a div: a parent's scoped `label` style would otherwise reach this label -->
  <div>
    <label>
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" />
      </svg>
      <span class="visually-hidden">Thème</span>
      <select v-model="theme">
        <option v-for="option in themes" :key="option.value" :value="option.value">
          {{ option.label }}
        </option>
      </select>
    </label>
  </div>
</template>

<style scoped>
label {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}

select {
  padding: 0.2rem 0.3rem;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: var(--color-background);
  color: inherit;
  font: inherit;
  font-size: 0.85rem;
  cursor: pointer;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
