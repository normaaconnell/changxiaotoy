<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  state: 'idle' | 'recording' | 'thinking' | 'talking'
  level?: number
  cancelling?: boolean
}>()

const haloStyle = computed(() => ({
  '--level': props.state === 'recording' && !props.cancelling ? (props.level ?? 0).toFixed(3) : '0',
}))
</script>

<template>
  <button
    class="mascot"
    :class="['state-' + state, { cancelling }]"
    :style="haloStyle"
    :aria-label="state === 'recording' ? '结束录音' : state === 'talking' ? '打断朗读并提问' : state === 'thinking' ? '中止回答' : '点击或按住开始说话'"
    :aria-pressed="state === 'recording'"
  >
    <span class="voice-halo" aria-hidden="true"></span>
    <svg viewBox="0 0 200 200" role="img" aria-label="小风车">
      <defs>
        <radialGradient id="g-body" cx="40%" cy="28%" r="80%">
          <stop offset="0%" stop-color="#FFF9E0" />
          <stop offset="45%" stop-color="#FFE9A0" />
          <stop offset="100%" stop-color="#F6BE45" />
        </radialGradient>
        <linearGradient id="g-limb" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FFEDB0" />
          <stop offset="100%" stop-color="#F9CB5A" />
        </linearGradient>
      </defs>

      <!-- 脚（身体后面，踝部为轴） -->
      <g class="m-foot-l"><ellipse cx="77" cy="184" rx="22" ry="10.5" fill="url(#g-limb)" /></g>
      <g class="m-foot-r"><ellipse cx="119" cy="184" rx="22" ry="10.5" fill="url(#g-limb)" /></g>

      <!-- 手臂（三指小手） -->
      <g class="m-arm-l">
        <ellipse cx="15" cy="115" rx="13.5" ry="9" fill="url(#g-limb)" transform="rotate(-18 15 115)" />
        <circle cx="5.5" cy="110" r="3.4" fill="url(#g-limb)" />
        <circle cx="3.5" cy="116" r="3.4" fill="url(#g-limb)" />
        <circle cx="5.5" cy="122" r="3.4" fill="url(#g-limb)" />
      </g>
      <g class="m-arm-r">
        <ellipse cx="185" cy="114" rx="13.5" ry="9" fill="url(#g-limb)" transform="rotate(18 185 114)" />
        <circle cx="194.5" cy="109" r="3.4" fill="url(#g-limb)" />
        <circle cx="196.5" cy="115" r="3.4" fill="url(#g-limb)" />
        <circle cx="194.5" cy="121" r="3.4" fill="url(#g-limb)" />
      </g>

      <!-- 身体 + 脸 -->
      <g class="m-torso">
        <ellipse cx="93" cy="52" rx="16" ry="10" fill="url(#g-body)" />
        <path
          d="M 100 48 C 141 48 174 76 174 112 C 174 148 141 174 100 174 C 59 174 26 148 26 112 C 26 76 59 48 100 48 Z"
          fill="url(#g-body)"
        />
        <g class="m-face">
          <g class="m-eyes">
            <g class="m-eye">
              <g class="m-pupil">
                <ellipse cx="91" cy="99" rx="5" ry="5.4" fill="#3A2415" />
                <circle cx="89.4" cy="97.2" r="1.7" fill="#fff" />
              </g>
            </g>
            <g class="m-eye">
              <g class="m-pupil">
                <ellipse cx="121" cy="98" rx="5" ry="5.4" fill="#3A2415" />
                <circle cx="119.4" cy="96.2" r="1.7" fill="#fff" />
              </g>
            </g>
          </g>

          <!-- 雀斑 -->
          <g fill="#C8892B" opacity=".65">
            <circle cx="74" cy="107" r="1.15" /><circle cx="78" cy="105" r="1.15" /><circle cx="82" cy="107" r="1.15" />
            <circle cx="76" cy="111" r="1.15" /><circle cx="80" cy="110" r="1.15" />
            <circle cx="126" cy="105" r="1.15" /><circle cx="130" cy="107" r="1.15" /><circle cx="122" cy="107" r="1.15" />
            <circle cx="128" cy="110" r="1.15" /><circle cx="124" cy="111" r="1.15" />
          </g>

          <!-- 嘴巴：微笑线 / 张开 -->
          <g class="m-mouth">
            <path
              class="m-mouth-smile"
              d="M 80 114 Q 106 150 133 115"
              fill="none"
              stroke="#4A2A10"
              stroke-width="3"
              stroke-linecap="round"
            />
            <g class="m-mouth-open-g">
              <path class="m-mouth-open" d="M 80 114 Q 106 150 133 115 Q 106 127 80 114 Z" fill="#4A2A10" />
            </g>
          </g>
        </g>
      </g>

      <!-- 风车 -->
      <g class="m-pinwheel" transform="rotate(-12 77 28)">
        <g class="m-blades">
          <path d="M 77 28 L 77 -2 Q 93 6 87 26 Q 82 28 77 28 Z" fill="#35A9E0" />
          <path d="M 77 28 L 107 28 Q 99 44 79 38 Q 77 33 77 28 Z" fill="#9FDCF7" />
          <path d="M 77 28 L 77 58 Q 61 50 67 30 Q 72 28 77 28 Z" fill="#35A9E0" />
          <path d="M 77 28 L 47 28 Q 55 12 75 18 Q 77 23 77 28 Z" fill="#9FDCF7" />
        </g>
        <circle cx="77" cy="28" r="3.5" fill="#fff" />
      </g>
    </svg>
  </button>
</template>

<style scoped>
.mascot {
  position: relative;
  width: clamp(15rem, 31vh, 33rem);
  height: clamp(15rem, 31vh, 33rem);
  border: none;
  background: transparent;
  padding: 0;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  -webkit-tap-highlight-color: transparent;
  touch-action: none;
  outline: none;
}

/* 录音时随实时音量脉动的声纹光环 */
.voice-halo {
  position: absolute;
  inset: -0.6rem;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(220, 38, 38, 0.24) 45%, rgba(220, 38, 38, 0) 72%);
  opacity: 0;
  transform: scale(0.92);
  transition: transform 0.08s linear, opacity 0.12s linear, background 0.15s ease;
  pointer-events: none;
}
.mascot.state-recording .voice-halo {
  opacity: calc(0.18 + var(--level, 0) * 0.72);
  transform: scale(calc(0.94 + var(--level, 0) * 0.24));
}
.mascot.state-recording.cancelling .voice-halo {
  background: radial-gradient(circle, rgba(180, 83, 9, 0.28) 45%, rgba(180, 83, 9, 0) 72%);
  opacity: 0.65;
  transform: scale(0.96);
}
.mascot.state-recording.cancelling::before,
.mascot.state-recording.cancelling::after {
  border-color: rgba(180, 83, 9, 0.45);
}

/* 录音时向外扩散的双层波纹 */
.mascot::before,
.mascot::after {
  content: '';
  position: absolute;
  inset: -0.25rem;
  border-radius: 50%;
  border: 0.2rem solid rgba(220, 38, 38, 0.45);
  opacity: 0;
  pointer-events: none;
}
.mascot.state-recording::before {
  animation: rec-ring 1.6s ease-out infinite;
}
.mascot.state-recording::after {
  animation: rec-ring 1.6s 0.8s ease-out infinite;
}

.mascot svg {
  width: 100%;
  height: 100%;
  overflow: visible;
  display: block;
  filter: drop-shadow(0 0.6rem 1.4rem rgba(37, 99, 235, 0.25));
  transition: transform 0.15s, filter 0.3s;
  animation: settle 0.55s cubic-bezier(0.22, 1, 0.36, 1);
}
.mascot:hover svg {
  transform: scale(1.05);
}
.mascot:active svg {
  transform: scale(0.96);
}

.mascot.state-recording svg {
  animation:
    rec-pop 0.5s cubic-bezier(0.36, 0.07, 0.19, 0.97) both,
    bounce 0.5s 0.5s infinite alternate ease-in-out;
  filter: drop-shadow(0 0.6rem 1.4rem rgba(220, 38, 38, 0.35));
}
.mascot.state-thinking svg {
  animation: wiggle 1s infinite ease-in-out;
}
.mascot.state-talking svg {
  animation: bounce 0.35s infinite alternate ease-in-out;
}

/* ===== 部件动画 ===== */
.m-blades {
  transform-origin: 77px 28px;
  animation: m-spin 16s linear infinite;
}
.m-torso {
  transform-origin: 100px 176px;
  animation: m-breathe 3.4s ease-in-out infinite alternate;
}
.m-arm-l {
  transform-origin: 28px 115px;
  animation: m-sway-l 3.2s ease-in-out infinite alternate;
}
.m-arm-r {
  transform-origin: 172px 115px;
  animation: m-sway-r 3.2s ease-in-out infinite alternate;
}
.m-foot-l {
  transform-origin: 77px 176px;
}
.m-foot-r {
  transform-origin: 119px 176px;
}
.m-pupil {
  transform-box: fill-box;
  transform-origin: center;
  animation: m-blink 4.4s infinite;
}
.m-mouth-smile {
  transition: opacity 0.15s;
}
.m-mouth-open-g {
  opacity: 0;
  transition: opacity 0.15s;
}
.m-mouth-open {
  transform-origin: 106px 117px;
  transform: scaleY(0.4);
  transition: transform 0.18s ease;
}

/* 录音：风车加速、举手、双脚打拍、张嘴 */
.state-recording .m-blades {
  animation-duration: 6s;
}
.state-recording .m-arm-l {
  animation: m-arm-up-l 0.6s ease-in-out infinite alternate;
}
.state-recording .m-arm-r {
  animation: m-arm-up-r 0.6s ease-in-out infinite alternate;
}
.state-recording .m-foot-l {
  animation: m-kick-l 0.5s ease-in-out infinite alternate;
}
.state-recording .m-foot-r {
  animation: m-kick-r 0.5s -0.25s ease-in-out infinite alternate;
}
.state-recording .m-mouth-smile {
  opacity: 0;
}
.state-recording .m-mouth-open-g {
  opacity: 1;
}
.state-recording .m-mouth-open {
  transform: scaleY(calc(0.75 + var(--level, 0) * 0.45));
}

/* 思考：风车飞转、眼睛打量、抿嘴 */
.state-thinking .m-blades {
  animation-duration: 2.2s;
}
.state-thinking .m-eyes {
  animation: m-look 2.2s ease-in-out infinite alternate;
}
.state-thinking .m-mouth-smile {
  opacity: 0;
}
.state-thinking .m-mouth-open-g {
  opacity: 1;
}

/* 朗读：嘴巴开合、挥臂、双脚打拍 */
.state-talking .m-blades {
  animation-duration: 5s;
}
.state-talking .m-mouth-smile {
  opacity: 0;
}
.state-talking .m-mouth-open-g {
  opacity: 1;
}
.state-talking .m-mouth-open {
  animation: m-flap 0.24s ease-in-out infinite alternate;
}
.state-talking .m-arm-l {
  animation: m-wave-l 0.4s ease-in-out infinite alternate;
}
.state-talking .m-arm-r {
  animation: m-wave-r 0.4s ease-in-out infinite alternate;
}
.state-talking .m-foot-l {
  animation: m-kick-l 0.5s ease-in-out infinite alternate;
}
.state-talking .m-foot-r {
  animation: m-kick-r 0.5s -0.25s ease-in-out infinite alternate;
}

@keyframes bounce {
  from {
    transform: translateY(0) scale(1);
  }
  to {
    transform: translateY(-10px) scale(1.04);
  }
}
@keyframes wiggle {
  0%,
  100% {
    transform: rotate(-4deg);
  }
  50% {
    transform: rotate(4deg);
  }
}
@keyframes rec-pop {
  0% {
    transform: translateY(0) scale(1);
  }
  40% {
    transform: translateY(-14px) scale(1.1);
  }
  70% {
    transform: translateY(3px) scale(0.95, 1.05);
  }
  100% {
    transform: translateY(0) scale(1);
  }
}
@keyframes settle {
  0% {
    transform: translateY(-8px) scale(1.03, 0.97);
  }
  50% {
    transform: translateY(2px) scale(0.97, 1.03);
  }
  78% {
    transform: translateY(-1px) scale(1.01, 0.99);
  }
  100% {
    transform: translateY(0) scale(1);
  }
}
@keyframes rec-ring {
  0% {
    transform: scale(1);
    opacity: 0.75;
  }
  70%,
  100% {
    transform: scale(1.14);
    opacity: 0;
  }
}
@keyframes m-spin {
  to {
    transform: rotate(360deg);
  }
}
@keyframes m-breathe {
  from {
    transform: scaleY(1);
  }
  to {
    transform: scaleY(1.02) scaleX(0.995);
  }
}
@keyframes m-blink {
  0%,
  92%,
  100% {
    transform: scaleY(1);
  }
  95% {
    transform: scaleY(0.08);
  }
}
@keyframes m-sway-l {
  from {
    transform: rotate(3deg);
  }
  to {
    transform: rotate(-5deg);
  }
}
@keyframes m-sway-r {
  from {
    transform: rotate(-3deg);
  }
  to {
    transform: rotate(5deg);
  }
}
@keyframes m-arm-up-l {
  from {
    transform: rotate(30deg);
  }
  to {
    transform: rotate(38deg);
  }
}
@keyframes m-arm-up-r {
  from {
    transform: rotate(-30deg);
  }
  to {
    transform: rotate(-38deg);
  }
}
@keyframes m-wave-l {
  from {
    transform: rotate(16deg);
  }
  to {
    transform: rotate(42deg);
  }
}
@keyframes m-wave-r {
  from {
    transform: rotate(-16deg);
  }
  to {
    transform: rotate(-42deg);
  }
}
@keyframes m-kick-l {
  from {
    transform: rotate(7deg);
  }
  to {
    transform: rotate(-7deg);
  }
}
@keyframes m-kick-r {
  from {
    transform: rotate(-7deg);
  }
  to {
    transform: rotate(7deg);
  }
}
@keyframes m-look {
  from {
    transform: translateX(-2.5px);
  }
  to {
    transform: translateX(2.5px);
  }
}
@keyframes m-flap {
  from {
    transform: scaleY(1);
  }
  to {
    transform: scaleY(0.3);
  }
}

@media (prefers-reduced-motion: reduce) {
  .mascot svg,
  .mascot svg *,
  .mascot.state-recording svg,
  .mascot.state-thinking svg,
  .mascot.state-talking svg {
    animation: none !important;
  }
  .mascot.state-recording::before {
    animation: none;
    opacity: 0.6;
  }
  .mascot.state-recording::after {
    animation: none;
    opacity: 0;
  }
}
</style>
