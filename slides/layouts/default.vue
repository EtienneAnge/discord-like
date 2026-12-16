<template>
  <div class="slidev-layout page">
    <slot />
    <footer>
      <span>{{ $frontmatter.qui ?? 'Annexe' }}</span>
      <span>{{ $page }}</span>
    </footer>
  </div>
</template>
