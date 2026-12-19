<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ChatMessage } from '../types'
import MessageBubble from './MessageBubble.vue'

const props = defineProps<{
  messages: ChatMessage[]
  streamingId?: string
  quickPrompts?: string[]
}>()

defineEmits<{
  (e: 'pick', text: string): void
}>()

const scroller = ref<HTMLDivElement | null>(null)
const lastLength = computed(() => props.messages[props.messages.length - 1]?.content.length ?? 0)

watch(
  [() => props.messages.length, lastLength],
  async () => {
    await nextTick()
    const el = scroller.value
    if (el) el.scrollTop = el.scrollHeight
  },
  { immediate: true },
)
</script>

<template>
  <div ref="scroller" class="chat">
    <div v-if="!messages.length" class="empty">
      <p class="empty-title">点一下小风车</p>
      <p class="empty-sub">和我说说话吧</p>
      <div v-if="quickPrompts?.length" class="quick-list" role="group" aria-label="推荐问题">
        <button
          v-for="(item, idx) in quickPrompts"
          :key="idx"
          type="button"
          class="quick-chip"
          @click="$emit('pick', item)"
        >
          {{ item }}
        </button>
      </div>
    </div>

    <TransitionGroup v-else name="msg" tag="div" class="list">
      <MessageBubble
        v-for="message in messages"
        :key="message.id"
        :message="message"
        :streaming="message.id === streamingId"
      />
    </TransitionGroup>
  </div>
</template>

<style scoped>
.chat {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 1rem 0.4rem 1.5rem;
  scrollbar-width: thin;
  scrollbar-color: rgba(140, 110, 60, 0.3) transparent;
  overscroll-behavior: contain;
}
.chat::-webkit-scrollbar {
  width: 0.45rem;
}
.chat::-webkit-scrollbar-thumb {
  background: rgba(140, 110, 60, 0.28);
  border-radius: 1rem;
}

.list {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  color: #8a7659;
  text-align: center;
  animation: rise 0.7s ease both;
}
.empty-title {
  font-size: 2.2rem;
  font-weight: 600;
  color: #5f4a2c;
  letter-spacing: 0.05em;
}
.empty-sub {
  font-size: 1.35rem;
  opacity: 0.8;
}

.quick-list {
  margin-top: 1.2rem;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.7rem;
  max-width: 44rem;
  padding: 0 0.5rem;
}
.quick-chip {
  border: 1px solid rgba(120, 90, 40, 0.2);
  background: rgba(255, 255, 255, 0.82);
  color: #5f4a2c;
  border-radius: 999px;
  padding: 0.65rem 1.25rem;
  font-size: 1.05rem;
  line-height: 1.35;
  cursor: pointer;
  box-shadow: 0 0.25rem 0.8rem rgba(120, 80, 20, 0.08);
  transition: transform 0.15s ease, border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}
.quick-chip:hover {
  border-color: #2b7fd4;
  color: #2b7fd4;
  background: #fff;
  transform: translateY(-1px);
}
.quick-chip:active {
  transform: scale(0.97);
}

.msg-enter-active {
  transition: opacity 0.35s ease, transform 0.35s ease;
}
.msg-enter-from {
  opacity: 0;
  transform: translateY(0.9rem) scale(0.98);
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(1rem);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
</style>
