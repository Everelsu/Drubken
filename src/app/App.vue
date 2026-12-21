<script setup lang="ts">
import TopNav from './shell/TopNav.vue'
</script>

<template>
  <div class="min-h-screen flex flex-col bg-surface-1 text-primary">
    <TopNav />
    <main class="flex-1">
      <RouterView />
    </main>
  </div>
</template>
