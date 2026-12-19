<script setup lang="ts">
import { computed } from 'vue'
import type { ChatMessage } from '../types'
import { renderMarkdown } from '../services/markdown'

const props = defineProps<{
  message: ChatMessage
  streaming?: boolean
}>()

const html = computed(() => renderMarkdown(props.message.content))
</script>

<template>
  <article class="bubble" :class="[message.role, { error: message.error }]">
    <span class="who">{{ message.role === 'user' ? '我' : '小风车' }}</span>

    <div v-if="message.error" class="error-text">{{ message.content }}</div>
    <template v-else>
      <div v-if="message.role === 'user'" class="plain">{{ message.content }}</div>
      <div v-else-if="streaming && !message.content" class="typing" aria-label="正在输入">
        <i></i><i></i><i></i>
      </div>
      <div v-else class="md" v-html="html"></div>
      <span v-if="streaming && message.content" class="cursor"></span>
    </template>
  </article>
</template>

<style scoped>
.bubble {
  max-width: 82%;
  padding: 0.85rem 1.25rem 1rem;
  border-radius: 1.35rem;
  line-height: 1.68;
  font-size: 1.35rem;
  box-shadow: 0 0.35rem 1.2rem rgba(120, 80, 20, 0.08);
  word-break: break-word;
}

.who {
  display: block;
  font-size: 0.8rem;
  opacity: 0.65;
  margin-bottom: 0.2rem;
  letter-spacing: 0.04em;
}

.bubble.user {
  align-self: flex-end;
  background: linear-gradient(160deg, #3a8ee6, #2b6fc4);
  color: #fff;
  border-bottom-right-radius: 0.35rem;
}
.bubble.user .who {
  text-align: right;
}

.bubble.assistant {
  align-self: flex-start;
  background: rgba(255, 255, 255, 0.94);
  border: 1px solid rgba(120, 90, 40, 0.12);
  color: #2a2118;
  border-bottom-left-radius: 0.35rem;
}

.bubble.error {
  align-self: center;
  max-width: 88%;
  background: #fff4f2;
  border: 1px solid #f3c1ba;
  color: #b93b2c;
  font-size: 1.05rem;
}

.plain {
  white-space: pre-wrap;
}

.md :deep(p) {
  margin: 0.15rem 0;
}
.md :deep(h4) {
  margin: 0.5rem 0 0.15rem;
  font-size: 1.35rem;
}
.md :deep(ul),
.md :deep(ol) {
  margin: 0.2rem 0 0.2rem 1.3rem;
}
.md :deep(li) {
  margin: 0.1rem 0;
}
.md :deep(pre) {
  background: rgba(42, 33, 24, 0.06);
  border-radius: 0.6rem;
  padding: 0.6rem 0.8rem;
  overflow-x: auto;
  font-size: 1.05rem;
  margin: 0.3rem 0;
}
.md :deep(code) {
  background: rgba(42, 33, 24, 0.07);
  border-radius: 0.35rem;
  padding: 0.05rem 0.35rem;
  font-family: Consolas, monospace;
  font-size: 1.05rem;
}
.md :deep(pre code) {
  background: none;
  padding: 0;
}
.md :deep(a) {
  color: inherit;
}

.cursor {
  display: inline-block;
  width: 0.5rem;
  height: 1.15rem;
  margin-left: 0.15rem;
  vertical-align: -0.18rem;
  background: #b09a7a;
  animation: blink 0.8s infinite;
}

.typing {
  display: inline-flex;
  gap: 0.3rem;
  align-items: center;
  height: 1.6rem;
}
.typing i {
  width: 0.45rem;
  height: 0.45rem;
  border-radius: 50%;
  background: #c9b48f;
  animation: dot 1.1s infinite ease-in-out;
}
.typing i:nth-child(2) {
  animation-delay: 0.15s;
}
.typing i:nth-child(3) {
  animation-delay: 0.3s;
}

.error-text {
  white-space: pre-wrap;
}

@keyframes blink {
  50% {
    opacity: 0;
  }
}
@keyframes dot {
  0%,
  80%,
  100% {
    transform: translateY(0);
    opacity: 0.45;
  }
  40% {
    transform: translateY(-0.3rem);
    opacity: 1;
  }
}
</style>
