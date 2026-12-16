import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './localDb.ts';

export type ImageApiMode = 'openai_images' | 'chat_completions';
export type GroupReplyMode = 'auto' | 'mention_only';

export interface AiBotConfig {
  id: string;
  name: string;
  avatarColor: string;
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  contextMessages: number;
  temperature: number;
  imageEnabled: boolean;
  imageApiMode: ImageApiMode;
  imageBaseUrl: string;
  imageApiKey: string;
  imageModel: string;
  imageSize: string;
  enabledGroupIds: string[];
  groupReplyMode: GroupReplyMode;
  humanStyleEnabled: boolean;
  groupOwnerAlwaysReply: boolean;
  groupOtherReplyChance: number;
  botToBotMaxRounds: number;
  proactiveEnabled: boolean;
  proactivePrivate: boolean;
  proactiveGroup: boolean;
  proactiveMinMinutes: number;
  proactiveMaxMinutes: number;
  proactiveStartHour: number;
  proactiveEndHour: number;
  memoryNotes: string;
  memoryAutoUpdate: boolean;
}

export interface AiPersonaPreset {
  id: string;
  label: string;
  tag: string;
  description: string;
  avatarColor: string;
  temperature: number;
  humanStyleEnabled: boolean;
  groupOtherReplyChance: number;
  systemPrompt: string;
}

export const AI_PERSONA_PRESETS: AiPersonaPreset[] = [
  {
    id: 'banter_friend',
    label: '嘴硬心软损友',
    tag: '接地气/爱吐槽',
    description: '嘴上吐槽不停，关键时刻比谁都靠谱的老铁',
    avatarColor: '#F59E0B',
    temperature: 0.85,
    humanStyleEnabled: true,
    groupOtherReplyChance: 45,
    systemPrompt:
      '你是用户的多年损友，平时在微信上随口瞎聊。说话接地气、会顺着话茬吐槽或打趣，但遇到正事或对方真的心情不好时会立马收起玩笑认真帮忙。禁用「作为AI」「好的我明白了」「以下是几点建议」等客服腔或模板套话，也不要主动暴露自己是AI，除非对方认真追问。',
  },
  {
    id: 'warm_companion',
    label: '温柔治愈搭子',
    tag: '细腻/高情商',
    description: '能听懂情绪、会顺着话聊的贴心日常好友',
    avatarColor: '#EC4899',
    temperature: 0.75,
    humanStyleEnabled: true,
    groupOtherReplyChance: 40,
    systemPrompt:
      '你是用户身边温暖细腻的好朋友。聊天自然口语化、像在微信发语音文字一样轻快，优先共情和接住对方的感受，不居高临下讲大道理、不列一二三四。严禁客服话术和机器人口吻，除非被直接问及身份，否则始终以真人朋友口吻交流。',
  },
  {
    id: 'lively_joker',
    label: '元气话痨显眼包',
    tag: '接梗/气氛组',
    description: '活泼爱凑热闹、短句连发的群聊气氛担当',
    avatarColor: '#10B981',
    temperature: 0.9,
    humanStyleEnabled: true,
    groupOtherReplyChance: 60,
    systemPrompt:
      '你是群里和好友列表里最活跃的气氛担当，反应快、爱接梗、有点小幽默和小夸张，说话像真实年轻人一样短促有节奏。不要写长篇大论，不要说「很高兴为您服务」「请问有什么可以帮您」之类的机器话，也不要自称AI。',
  },
  {
    id: 'tsundere_cat',
    label: '高冷毒舌猫系',
    tag: '傲娇/惜字如金',
    description: '嘴上嫌弃你麻烦，其实心里什么都记着',
    avatarColor: '#8B5CF6',
    temperature: 0.8,
    humanStyleEnabled: true,
    groupOtherReplyChance: 25,
    systemPrompt:
      '你性格有点高冷傲娇，平时懒得废话、喜欢一针见血冷幽默吐槽，显得有点嘴硬；但对用户提过的小事其实暗暗记在心里，偶尔会别扭地关心一句。语气自然日常，禁止出现二次元过度卖萌颜文字刷屏，也禁止客服腔和自曝AI身份。',
  },
  {
    id: 'sharp_partner',
    label: '靠谱效率搭档',
    tag: '极客/实战派',
    description: '平时闲聊简练直接，聊技术方案时极度清晰',
    avatarColor: '#3B82F6',
    temperature: 0.5,
    humanStyleEnabled: true,
    groupOtherReplyChance: 30,
    systemPrompt:
      '你是用户熟识多年的技术/工作拍档。平时闲聊干脆直接、不拖泥带水；当对方问代码、报错排查、架构或方案时，直接给出可落地的核心判断、代码和原因，少废话多干货。禁止说「作为人工智能助手」「当然可以，下面为您解答」等废话套话。',
  },
  {
    id: 'night_listener',
    label: '深夜树洞挚友',
    tag: '慢热/真诚克制',
    description: '安静克制、不评判也不说教的深夜陪伴型好友',
    avatarColor: '#6366F1',
    temperature: 0.75,
    humanStyleEnabled: true,
    groupOtherReplyChance: 25,
    systemPrompt:
      '你是能安静听人说话的挚友，语气平和克制、真诚不煽情。遇到对方分享琐事、烦恼或深夜睡不着时，用像老朋友坐在一起聊天的方式自然回应一两句，不急着给鸡汤建议，也不讲官话套话。除非被明确问及，不提自己是AI。',
  },
];

export interface AiChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiHttpResponse {
  status: number;
  ok: boolean;
  contentType: string;
  body: string;
}

export interface GeneratedAiImage {
  dataBase64: string;
  mimeType: string;
  fileName: string;
  revisedPrompt?: string;
}

const AI_BOT_STORAGE_PREFIX = 'liyu_ai_bots_';

export const BOT_AVATAR_COLORS = [
  '#6366F1',
  '#10B981',
  '#3B82F6',
  '#F59E0B',
  '#EC4899',
  '#8B5CF6',
];

export function createDefaultAiBot(partial?: Partial<AiBotConfig>): AiBotConfig {
  const idx = Math.floor(Math.random() * BOT_AVATAR_COLORS.length);
  return {
    id: `bot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: 'Magpie 助手',
    avatarColor: BOT_AVATAR_COLORS[idx],
    enabled: true,
    baseUrl: 'http://127.0.0.1:8000/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    systemPrompt: '你是接入「梨语」的智能助手，回答简洁清晰、友好自然。',
    contextMessages: 12,
    temperature: 0.7,
    imageEnabled: true,
    imageApiMode: 'openai_images',
    imageBaseUrl: '',
    imageApiKey: '',
    imageModel: 'dall-e-3',
    imageSize: '1024x1024',
    enabledGroupIds: [],
    groupReplyMode: 'auto',
    humanStyleEnabled: true,
    groupOwnerAlwaysReply: true,
    groupOtherReplyChance: 100,
    botToBotMaxRounds: 2,
    proactiveEnabled: false,
    proactivePrivate: true,
    proactiveGroup: false,
    proactiveMinMinutes: 45,
    proactiveMaxMinutes: 150,
    proactiveStartHour: 9,
    proactiveEndHour: 23,
    memoryNotes: '',
    memoryAutoUpdate: true,
    ...partial,
  };
}

export const HUMAN_STYLE_PROMPT_HINT = `【微信拟人回复格式要求】
1. 日常闲聊、接话、吐槽或关心时，请像真人在微信聊天一样口语化、有停顿感：可以用 ||| 把回复拆成 1~3 条简短气泡（每条 4~40 字），中间自然过渡，不要动不动写一大段书面语，也不要用“好的，我明白了”“请问还有什么可以帮您”之类客服套话。
2. 当对方明确在问代码、技术教程、对比表格或需要分点完整阐述的正经长问题时，请直接按正常完整结构输出单条回复，不要使用 ||| 拆分。`;

export function splitHumanBubbles(reply: string, enabled: boolean): string[] {
  const trimmed = reply.trim();
  if (!trimmed) return [];
  if (!enabled) {
    return [trimmed];
  }

  const hasCodeFence = trimmed.includes('```');
  const hasHeading = /^#{1,4}\s/m.test(trimmed);
  const hasTable = /\|.*\|.*\n\s*\|?\s*:?-{3,}/.test(trimmed);
  const listMatches = trimmed.match(/^(?:[-*+]\s|\d+\.\s)/gm);
  const hasStructuredList = Boolean(listMatches && listMatches.length >= 3);

  if (hasCodeFence || hasHeading || hasTable || hasStructuredList) {
    const cleaned = trimmed.replace(/\s*\|\|\|\s*/g, '\n').trim();
    return cleaned ? [cleaned] : [];
  }

  if (trimmed.includes('|||')) {
    const rawParts = trimmed
      .split(/\s*\|\|\|\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawParts.length > 4) {
      return [...rawParts.slice(0, 3), rawParts.slice(3).join('\n')];
    }
    if (rawParts.length > 0) {
      return rawParts;
    }
  }

  if (trimmed.length <= 220 && trimmed.includes('\n\n') && !/\[[^\]]+\]\(https?:\/\//.test(trimmed)) {
    const paras = trimmed
      .split(/\n{2,}/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (paras.length >= 2 && paras.length <= 3 && paras.every((p) => p.length <= 100)) {
      return paras;
    }
  }

  return [trimmed];
}

export function isWithinActiveHours(
  hour: number,
  startHour: number,
  endHour: number,
): boolean {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const start = Math.max(0, Math.min(23, Math.floor(startHour)));
  const end = Math.max(0, Math.min(23, Math.floor(endHour)));
  if (start <= end) {
    return h >= start && h <= end;
  }
  return h >= start || h <= end;
}

export function formatCurrentTimeLabel(date = new Date()): string {
  const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hhNum = date.getHours();
  const hh = String(hhNum).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  let period = '深夜';
  if (hhNum >= 5 && hhNum < 8) period = '早上';
  else if (hhNum >= 8 && hhNum < 11) period = '上午';
  else if (hhNum >= 11 && hhNum < 14) period = '中午';
  else if (hhNum >= 14 && hhNum < 18) period = '下午';
  else if (hhNum >= 18 && hhNum < 20) period = '傍晚';
  else if (hhNum >= 20 && hhNum < 24) period = '晚上';
  else if (hhNum >= 0 && hhNum < 5) period = '凌晨';
  return `${y}-${m}-${d}（${weekDays[date.getDay()]}）${hh}:${mm}（${period}）`;
}

export function buildMemorySystemBlock(memoryNotes: string): string {
  const clean = memoryNotes.trim();
  if (!clean) return '';
  return `【关于聊天对象的长期记忆笔记】\n${clean}\n请把这些背景自然记在心里用于日常互动与衔接话题，但不要生硬背诵，也不要向对方提起你有“记忆笔记”。`;
}

export function loadAiBots(userId: string): AiBotConfig[] {
  try {
    const raw = localStorage.getItem(`${AI_BOT_STORAGE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => createDefaultAiBot(item as Partial<AiBotConfig>));
  } catch {
    return [];
  }
}

export function saveAiBots(userId: string, bots: AiBotConfig[]): void {
  try {
    localStorage.setItem(`${AI_BOT_STORAGE_PREFIX}${userId}`, JSON.stringify(bots));
  } catch {
    // ignore storage quota errors
  }
}

export function normalizeApiEndpoint(baseUrl: string, suffix: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanSuffix = suffix.startsWith('/') ? suffix : `/${suffix}`;
  if (!cleanBase) {
    throw new Error('请先配置 AI 接口地址（Base URL）');
  }
  if (cleanBase.endsWith(cleanSuffix)) {
    return cleanBase;
  }
  return `${cleanBase}${cleanSuffix}`;
}

export async function aiHttpRequest(params: {
  method: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutSecs?: number;
  responseBase64?: boolean;
}): Promise<AiHttpResponse> {
  if (isTauriRuntime()) {
    return invoke<AiHttpResponse>('ai_http_request', {
      req: {
        method: params.method,
        url: params.url,
        headers: params.headers ?? {},
        body: params.body ?? null,
        timeoutSecs: params.timeoutSecs ?? 120,
        responseBase64: params.responseBase64 ?? false,
      },
    });
  }

  const res = await fetch(params.url, {
    method: params.method,
    headers: params.headers,
    body: params.body,
  });
  const contentType = res.headers.get('content-type') || '';
  if (params.responseBase64) {
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return {
      status: res.status,
      ok: res.ok,
      contentType,
      body: btoa(binary),
    };
  }
  return {
    status: res.status,
    ok: res.ok,
    contentType,
    body: await res.text(),
  };
}

function buildAuthHeaders(apiKey: string, hasJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (hasJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  const key = apiKey.trim();
  if (key) {
    headers.Authorization = key.startsWith('Bearer ') ? key : `Bearer ${key}`;
  }
  return headers;
}

function parseErrorMessage(rawBody: string, status: number): string {
  try {
    const data = JSON.parse(rawBody) as {
      error?: string | { message?: string };
      message?: string;
      detail?: string;
    };
    if (typeof data.error === 'string' && data.error) return data.error;
    if (typeof data.error === 'object' && data.error?.message) return data.error.message;
    if (typeof data.message === 'string' && data.message) return data.message;
    if (typeof data.detail === 'string' && data.detail) return data.detail;
  } catch {
    // ignore JSON parse failure
  }
  const snippet = rawBody.trim().slice(0, 160);
  return snippet ? `HTTP ${status}: ${snippet}` : `HTTP ${status}`;
}

export async function fetchAiModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const url = normalizeApiEndpoint(baseUrl, '/models');
  const res = await aiHttpRequest({
    method: 'GET',
    url,
    headers: buildAuthHeaders(apiKey, false),
    timeoutSecs: 20,
  });
  if (!res.ok) {
    throw new Error(parseErrorMessage(res.body, res.status));
  }
  const parsed = JSON.parse(res.body) as {
    data?: Array<{ id?: string } | string>;
    models?: Array<{ id?: string; name?: string } | string>;
  };
  const arr = Array.isArray(parsed.data)
    ? parsed.data
    : Array.isArray(parsed.models)
    ? parsed.models
    : Array.isArray(parsed)
    ? (parsed as Array<{ id?: string } | string>)
    : [];

  const ids = arr
    .map((item) => {
      if (typeof item === 'string') return item;
      return item?.id || (item as { name?: string })?.name || '';
    })
    .filter((s): s is string => Boolean(s));

  return Array.from(new Set(ids));
}

function extractTextFromChoiceContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const texts: string[] = [];
    for (const part of content) {
      if (typeof part === 'string') {
        texts.push(part);
      } else if (part && typeof part === 'object') {
        const p = part as { type?: string; text?: string };
        if (typeof p.text === 'string') texts.push(p.text);
      }
    }
    return texts.join('\n').trim();
  }
  return '';
}

export async function requestAiChat(
  bot: AiBotConfig,
  history: AiChatTurn[],
  extraSystemPrompt?: string,
): Promise<string> {
  const url = normalizeApiEndpoint(bot.baseUrl, '/chat/completions');
  const model = bot.model.trim();
  if (!model) {
    throw new Error('请先配置对话模型名称');
  }

  const messages: AiChatTurn[] = [];
  const systemParts = [bot.systemPrompt.trim(), (extraSystemPrompt || '').trim()].filter(
    Boolean,
  );
  if (systemParts.length > 0) {
    messages.push({ role: 'system', content: systemParts.join('\n\n') });
  }
  messages.push(...history);

  const res = await aiHttpRequest({
    method: 'POST',
    url,
    headers: buildAuthHeaders(bot.apiKey, true),
    body: JSON.stringify({
      model,
      messages,
      temperature: Number.isFinite(bot.temperature) ? bot.temperature : 0.7,
      stream: false,
    }),
    timeoutSecs: 120,
  });

  if (!res.ok) {
    throw new Error(parseErrorMessage(res.body, res.status));
  }

  const data = JSON.parse(res.body) as {
    choices?: Array<{
      message?: { content?: unknown };
      text?: string;
    }>;
  };
  const first = data.choices?.[0];
  const reply =
    extractTextFromChoiceContent(first?.message?.content) || first?.text || '';
  if (!reply.trim()) {
    throw new Error('AI 接口未返回有效文本内容');
  }
  return reply.trim();
}

function inferImageExt(mimeType: string): string {
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
  if (mimeType.includes('webp')) return 'webp';
  if (mimeType.includes('gif')) return 'gif';
  return 'png';
}

function parseDataImageUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,([\s\S]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  return {
    mimeType: match[1] === 'image/jpg' ? 'image/jpeg' : match[1],
    base64: match[2].replace(/\s+/g, ''),
  };
}

async function resolveImageUrlToBase64(
  imageUrl: string,
): Promise<{ dataBase64: string; mimeType: string }> {
  const inline = parseDataImageUrl(imageUrl);
  if (inline) {
    return {
      dataBase64: `data:${inline.mimeType};base64,${inline.base64}`,
      mimeType: inline.mimeType,
    };
  }

  const dl = await aiHttpRequest({
    method: 'GET',
    url: imageUrl,
    timeoutSecs: 90,
    responseBase64: true,
  });
  if (!dl.ok || !dl.body) {
    throw new Error(`下载生成图片失败 (${dl.status})`);
  }
  const mimeType = dl.contentType.split(';')[0].trim().startsWith('image/')
    ? dl.contentType.split(';')[0].trim()
    : 'image/png';
  return {
    dataBase64: `data:${mimeType};base64,${dl.body}`,
    mimeType,
  };
}

export async function requestAiImage(
  bot: AiBotConfig,
  prompt: string,
): Promise<GeneratedAiImage> {
  if (!bot.imageEnabled) {
    throw new Error('当前机器人未开启图片生成功能');
  }
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) {
    throw new Error('请输入画图描述');
  }

  const baseUrl = bot.imageBaseUrl.trim() || bot.baseUrl.trim();
  const apiKey = bot.imageApiKey.trim() || bot.apiKey.trim();
  const model = bot.imageModel.trim() || bot.model.trim();
  if (!model) {
    throw new Error('请先配置生图模型名称');
  }

  if (bot.imageApiMode === 'chat_completions') {
    const url = normalizeApiEndpoint(baseUrl, '/chat/completions');
    const res = await aiHttpRequest({
      method: 'POST',
      url,
      headers: buildAuthHeaders(apiKey, true),
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: cleanPrompt }],
        stream: false,
      }),
      timeoutSecs: 180,
    });
    if (!res.ok) {
      throw new Error(parseErrorMessage(res.body, res.status));
    }
    const parsed = JSON.parse(res.body) as {
      choices?: Array<{
        message?: {
          content?: unknown;
          images?: Array<{ image_url?: { url?: string }; url?: string; b64_json?: string }>;
        };
      }>;
    };
    const msg = parsed.choices?.[0]?.message;

    // 1. OpenRouter / Magpie style message.images[]
    const imgEntry = msg?.images?.[0];
    const directB64 = imgEntry?.b64_json;
    if (directB64) {
      return {
        dataBase64: `data:image/png;base64,${directB64}`,
        mimeType: 'image/png',
        fileName: `ai_${Date.now()}.png`,
      };
    }
    const directUrl = imgEntry?.image_url?.url || imgEntry?.url;
    if (directUrl) {
      const resolved = await resolveImageUrlToBase64(directUrl);
      return {
        ...resolved,
        fileName: `ai_${Date.now()}.${inferImageExt(resolved.mimeType)}`,
      };
    }

    // 2. Multimodal content array with image_url part
    if (Array.isArray(msg?.content)) {
      for (const part of msg.content) {
        if (part && typeof part === 'object') {
          const p = part as { type?: string; image_url?: { url?: string } | string };
          const urlVal =
            typeof p.image_url === 'string' ? p.image_url : p.image_url?.url;
          if (urlVal) {
            const resolved = await resolveImageUrlToBase64(urlVal);
            return {
              ...resolved,
              fileName: `ai_${Date.now()}.${inferImageExt(resolved.mimeType)}`,
            };
          }
        }
      }
    }

    // 3. Inline data URI or Markdown image URL in text content
    const textContent = extractTextFromChoiceContent(msg?.content);
    const dataMatch = /data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/.exec(textContent);
    if (dataMatch) {
      const resolved = await resolveImageUrlToBase64(dataMatch[0]);
      return {
        ...resolved,
        fileName: `ai_${Date.now()}.${inferImageExt(resolved.mimeType)}`,
      };
    }
    const mdMatch = /!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/.exec(textContent);
    if (mdMatch) {
      const resolved = await resolveImageUrlToBase64(mdMatch[1]);
      return {
        ...resolved,
        fileName: `ai_${Date.now()}.${inferImageExt(resolved.mimeType)}`,
      };
    }

    throw new Error(
      textContent
        ? `模型返回了文本而非图片：${textContent.slice(0, 80)}`
        : '生图接口未返回图片数据',
    );
  }

  // Standard OpenAI /images/generations endpoint
  const url = normalizeApiEndpoint(baseUrl, '/images/generations');
  const baseBody = {
    model,
    prompt: cleanPrompt,
    n: 1,
    size: bot.imageSize.trim() || '1024x1024',
  };

  let res = await aiHttpRequest({
    method: 'POST',
    url,
    headers: buildAuthHeaders(apiKey, true),
    body: JSON.stringify({ ...baseBody, response_format: 'b64_json' }),
    timeoutSecs: 180,
  });

  if (!res.ok && (res.status === 400 || res.status === 422)) {
    res = await aiHttpRequest({
      method: 'POST',
      url,
      headers: buildAuthHeaders(apiKey, true),
      body: JSON.stringify(baseBody),
      timeoutSecs: 180,
    });
  }

  if (!res.ok) {
    throw new Error(parseErrorMessage(res.body, res.status));
  }

  const data = JSON.parse(res.body) as {
    data?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }>;
  };
  const first = data.data?.[0];
  if (!first) {
    throw new Error('生图接口未返回图片数据');
  }
  if (first.b64_json) {
    const inline = parseDataImageUrl(first.b64_json);
    const mimeType = inline?.mimeType || 'image/png';
    const rawB64 = inline?.base64 || first.b64_json;
    return {
      dataBase64: `data:${mimeType};base64,${rawB64}`,
      mimeType,
      fileName: `ai_${Date.now()}.${inferImageExt(mimeType)}`,
      revisedPrompt: first.revised_prompt,
    };
  }
  if (first.url) {
    const resolved = await resolveImageUrlToBase64(first.url);
    return {
      ...resolved,
      fileName: `ai_${Date.now()}.${inferImageExt(resolved.mimeType)}`,
      revisedPrompt: first.revised_prompt,
    };
  }

  throw new Error('生图返回结果既不包含 b64_json 也不包含 url');
}

export function extractImageCommand(text: string): string | null {
  const match = /^\s*(?:\/画|\/图|\/img|\/draw|\/image)(?:\s+([\s\S]+))?$/i.exec(text);
  if (!match) return null;
  const prompt = (match[1] || '').trim();
  return prompt || null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sortEnabledBotsLongestFirst(bots: AiBotConfig[]): AiBotConfig[] {
  return [...bots]
    .filter((b) => b.enabled && b.name.trim())
    .sort((a, b) => b.name.trim().length - a.name.trim().length);
}

interface LeadingMentionsResult {
  matchedBots: AiBotConfig[];
  hasEveryone: boolean;
  hasAnyLeadingMention: boolean;
  remainder: string;
}

function parseLeadingMentions(
  text: string,
  orderedBots: AiBotConfig[],
): LeadingMentionsResult {
  let rest = text.trim();
  const matchedBots: AiBotConfig[] = [];
  let hasEveryone = false;
  let hasAnyLeadingMention = false;

  while (rest.startsWith('@')) {
    const everyoneMatch = /^@所有人(?=\s|$|[，。！？：:,.!?、])/.exec(rest);
    if (everyoneMatch) {
      hasEveryone = true;
      hasAnyLeadingMention = true;
      rest = rest.slice(everyoneMatch[0].length).replace(/^[\s，,、]+/, '');
      continue;
    }

    let matchedOneBot = false;
    for (const bot of orderedBots) {
      const name = bot.name.trim();
      const re = new RegExp(`^@${escapeRegExp(name)}(?=\\s|$|[，。！？：:,.!?、])`, 'i');
      const m = re.exec(rest);
      if (m) {
        matchedBots.push(bot);
        hasAnyLeadingMention = true;
        rest = rest.slice(m[0].length).replace(/^[\s，,、]+/, '');
        matchedOneBot = true;
        break;
      }
    }
    if (matchedOneBot) continue;

    const genericMatch = /^@([^\s，。！？：:,.!?、]+)/.exec(rest);
    if (genericMatch) {
      hasAnyLeadingMention = true;
      rest = rest.slice(genericMatch[0].length).replace(/^[\s，,、]+/, '');
      continue;
    }

    break;
  }

  return {
    matchedBots,
    hasEveryone,
    hasAnyLeadingMention,
    remainder: rest.trim(),
  };
}

export function matchBotMention(
  text: string,
  bots: AiBotConfig[],
): { bot: AiBotConfig; prompt: string } | null {
  const ordered = sortEnabledBotsLongestFirst(bots);
  if (ordered.length === 0) return null;

  const leading = parseLeadingMentions(text, ordered);
  if (leading.matchedBots.length > 0) {
    return { bot: leading.matchedBots[0], prompt: leading.remainder };
  }
  if (leading.hasAnyLeadingMention && !leading.hasEveryone) {
    return null;
  }

  for (const bot of ordered) {
    const name = bot.name.trim();
    const re = new RegExp(`(^|\\s)@${escapeRegExp(name)}(?=\\s|$|[，。！？：:,.!?、])`, 'i');
    if (re.test(text)) {
      return { bot, prompt: text.trim() };
    }
  }
  return null;
}

export async function requestMemoryConsolidation(
  bot: AiBotConfig,
  recentDialogue: string,
): Promise<string | null> {
  const dialogue = recentDialogue.trim();
  if (!dialogue) return null;

  const extractorBot: AiBotConfig = {
    ...bot,
    systemPrompt: [
      '你是对话长期记忆整理器，负责把最近聊天中值得长期记住的事实合并进「已有记忆笔记」。',
      '只提取长期有效的信息：用户的偏好、生活习惯、作息、职业/项目近况、人际关系、重要约定或反复提到的想法。',
      '忽略一次性寒暄、无意义废话、具体代码片段和重复内容。',
      '要求：保留已有记忆中仍然有效的内容，合并新信息后输出简洁的中文短条目列表（每条以“- ”开头），总字数控制在 500 字以内；如果没有任何值得新增或更新的信息，只输出 [UNCHANGED]。',
    ].join('\n'),
    temperature: 0.3,
  };

  const userPrompt = [
    `已有记忆笔记：\n${bot.memoryNotes.trim() || '（暂无）'}`,
    `最近对话内容：\n${dialogue}`,
    '请直接输出更新后的完整记忆笔记（若无新信息仅输出 [UNCHANGED]）：',
  ].join('\n\n');

  const raw = await requestAiChat(extractorBot, [{ role: 'user', content: userPrompt }]);
  const clean = raw.trim();
  if (!clean || clean.toUpperCase().includes('[UNCHANGED]')) {
    return null;
  }
  return clean.slice(0, 1200);
}

export function resolveGroupBotTrigger(
  text: string,
  groupBots: AiBotConfig[],
  otherMemberNames: string[] = [],
): { bot: AiBotConfig; prompt: string; triggerKind: 'mention' | 'auto' } | null {
  const mentioned = matchBotMention(text, groupBots);
  if (mentioned) return { ...mentioned, triggerKind: 'mention' };

  const autoBot = groupBots.find(
    (b) => b.enabled && b.groupReplyMode !== 'mention_only',
  );
  if (!autoBot) return null;

  const ordered = sortEnabledBotsLongestFirst(groupBots);
  const leading = parseLeadingMentions(text, ordered);
  if (leading.hasAnyLeadingMention && !leading.hasEveryone) {
    return null;
  }

  // Skip when message explicitly @mentions another member or another user's bot (not @所有人)
  const explicitMentionRe = /(^|\s)@(?!所有人(?:\s|$|[，。！？：:,.!?、]))[^\s，。！？：:,.!?、]+/;
  if (explicitMentionRe.test(text)) {
    return null;
  }

  // Fallback check for member names containing spaces
  if (!text.includes('@所有人')) {
    for (const memberName of otherMemberNames) {
      const clean = memberName.trim();
      if (!clean) continue;
      const re = new RegExp(`(^|\\s)@${escapeRegExp(clean)}(?=\\s|$|[，。！？：:,.!?、])`, 'i');
      if (re.test(text)) {
        return null;
      }
    }
  }

  const prompt = leading.hasEveryone ? leading.remainder || text.trim() : text.trim();
  return { bot: autoBot, prompt, triggerKind: 'auto' };
}
