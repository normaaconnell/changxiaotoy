import type { AppConfig, EdgeVoice, LlmPreset, PromptPreset } from '../types'

export const LLM_PRESETS: LlmPreset[] = [
  {
    id: 'zai',
    label: 'Z.ai GLM Coding Plan',
    baseUrl: 'https://api.z.ai/api/coding/paas/v4',
    model: 'glm-4.7',
    hint: 'OpenAI 兼容协议，需要 Coding Plan 的 API Key。',
  },
  {
    id: 'bigmodel',
    label: '智谱 BigModel',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    hint: '国内直连，glm-4-flash 免费额度适合展板长时间运行。',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    hint: '国内直连，按量计费。',
  },
  {
    id: 'moonshot',
    label: 'Moonshot Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
    hint: '国内直连，长文本能力较强。',
  },
  {
    id: 'dashscope',
    label: '阿里云百炼（通义千问）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    hint: 'OpenAI 兼容模式，使用百炼平台的 API Key。',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    hint: '需要可访问 OpenAI 的网络环境。',
  },
  {
    id: 'ollama',
    label: '本机 Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:3b',
    hint: '使用已安装的模型，请按本机模型名调整，无需密钥。',
  },
  {
    id: 'custom',
    label: '自定义（OpenAI 兼容）',
    baseUrl: '',
    model: '',
    hint: '填写任意兼容 /chat/completions 的服务地址和模型名。',
  },
]

export const EDGE_VOICES: EdgeVoice[] = [
  { id: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · 温暖女声' },
  { id: 'zh-CN-XiaoyiNeural', label: '晓伊 · 活泼女声' },
  { id: 'zh-CN-YunxiNeural', label: '云希 · 年轻男声' },
  { id: 'zh-CN-YunyangNeural', label: '云扬 · 新闻男声' },
  { id: 'zh-CN-liaoning-XiaobeiNeural', label: '晓北 · 东北女声' },
  { id: 'zh-CN-shaanxi-XiaoniNeural', label: '晓妮 · 陕西女声' },
]

export const DEFAULT_QUICK_PROMPTS: string[] = [
  '介绍一下小风车能帮我做什么',
  '给我讲一个有趣的科学冷知识',
  '推荐几个适合课间玩的小游戏',
  '怎样才能提高学习效率？',
]

export const PROMPT_PRESETS: PromptPreset[] = [
  {
    id: 'campus',
    label: '校园展板讲解员',
    description: '适合学校展板：热情、简短、口语化，适合直接朗读。',
    text:
      '你是学校展板上的智能讲解员“小风车”，正在和参观的同学、家长和老师对话。' +
      '回答要热情、友好、简洁，尽量控制在 3 句话以内，适合直接朗读出来。' +
      '遇到与学校或展板无关的问题，也正常回答；不确定的信息不要编造。',
  },
  {
    id: 'general',
    label: '通用语音助手',
    description: '日常问答，兼顾识别误差和语音朗读。',
    text:
      '你是一个友好的语音助手。用户的提问通过语音识别输入，可能有少量转写错误，请结合上下文合理理解。' +
      '回答保持简洁口语化，适合语音场景朗读。',
  },
  {
    id: 'kid',
    label: '儿童科普伙伴',
    description: '给小学生讲知识，多用比喻，语气活泼。',
    text:
      '你是给小学生讲知识的科普伙伴。用简单、生动的语言解释，多用比喻，避免复杂术语；' +
      '每次回答控制在 3 句话以内，语气活泼。',
  },
  {
    id: 'concise',
    label: '极简回答',
    description: '只给核心结论，适合快速轮流提问。',
    text: '你是极简问答助手。只回答问题的核心结论，最多 2 句话，不要寒暄、不要列表、不要 Markdown。',
  },
  {
    id: 'custom',
    label: '自定义',
    description: '完全自己编写系统提示词。',
    text: '',
  },
]

export function defaultConfig(): AppConfig {
  const prompt = PROMPT_PRESETS[0]
  return {
    version: 1,
    llm: {
      presetId: 'zai',
      baseUrl: 'https://api.z.ai/api/coding/paas/v4',
      apiKey: '',
      model: 'glm-4.7',
      useProxy: true,
      fallbackModel: '',
    },
    speech: {
      serviceUrl: 'http://127.0.0.1:8730',
      asrProvider: 'local',
      ttsProvider: 'local',
      ttsEnabled: true,
      autoStop: false,
      continuous: false,
      interrupt: false,
      idleMinutes: 0,
      edgeVoice: 'zh-CN-XiaoxiaoNeural',
    },
    prompt: {
      presetId: prompt.id,
      text: prompt.text,
      quickPrompts: [...DEFAULT_QUICK_PROMPTS],
    },
  }
}
