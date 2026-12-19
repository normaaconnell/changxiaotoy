export interface RecordingSession {
  stop(): Promise<Blob>
}

function encodeWav(chunks: Float32Array[], sampleRate: number): Blob {
  const total = chunks.reduce((n, c) => n + c.length, 0)
  if (total === 0) return new Blob([], { type: 'audio/wav' })

  const pcm = new Float32Array(total)
  let offset = 0
  for (const chunk of chunks) {
    pcm.set(chunk, offset)
    offset += chunk.length
  }

  const buffer = new ArrayBuffer(44 + total * 2)
  const view = new DataView(buffer)
  const writeString = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i))
  }

  writeString(0, 'RIFF')
  view.setUint32(4, 36 + total * 2, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeString(36, 'data')
  view.setUint32(40, total * 2, true)

  for (let i = 0; i < total; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]))
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

/** 采集 16k 单声道 PCM，停止时返回 WAV（本地 SenseVoice 接口所需格式） */
export async function startLocalRecording(
  onFrame: (rms: number, seconds: number) => void,
  monitoring: () => boolean,
): Promise<RecordingSession> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  })
  let context: AudioContext | undefined
  const release = async () => {
    stream.getTracks().forEach((track) => track.stop())
    await context?.close().catch(() => {})
  }
  try {
    const ctx = new AudioContext({ sampleRate: 16000 })
    context = ctx
    await ctx.resume()
    const source = ctx.createMediaStreamSource(stream)
    const processor = ctx.createScriptProcessor(1024, 1, 1)
    const chunks: Float32Array[] = []
    processor.onaudioprocess = (e) => {
      const frame = new Float32Array(e.inputBuffer.getChannelData(0))
      if (monitoring() && chunks.length >= 8) chunks.shift()
      chunks.push(frame)
      const energy = frame.reduce((sum, x) => sum + x * x, 0)
      onFrame(Math.sqrt(energy / frame.length), frame.length / ctx.sampleRate)
    }
    source.connect(processor)
    processor.connect(ctx.destination)
    return {
      async stop() {
        processor.onaudioprocess = null
        processor.disconnect()
        source.disconnect()
        await release()
        return encodeWav(chunks, ctx.sampleRate)
      },
    }
  } catch (err) {
    await release()
    throw err
  }
}
