import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from './localDb.ts';

export type ImageApiMode = 'openai_images' | 'chat_completions';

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
}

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
    ...partial,
  };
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
): Promise<string> {
  const url = normalizeApiEndpoint(bot.baseUrl, '/chat/completions');
  const model = bot.model.trim();
  if (!model) {
    throw new Error('请先配置对话模型名称');
  }

  const messages: AiChatTurn[] = [];
  if (bot.systemPrompt.trim()) {
    messages.push({ role: 'system', content: bot.systemPrompt.trim() });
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

export function matchBotMention(
  text: string,
  bots: AiBotConfig[],
): { bot: AiBotConfig; prompt: string } | null {
  const ordered = [...bots]
    .filter((b) => b.enabled && b.name.trim())
    .sort((a, b) => b.name.trim().length - a.name.trim().length);

  for (const bot of ordered) {
    const name = bot.name.trim();
    const re = new RegExp(`(^|\\s)@${escapeRegExp(name)}(?=\\s|$|[，。！？：:,.!?])`, 'i');
    if (re.test(text)) {
      const prompt = text.replace(re, ' ').replace(/\s+/g, ' ').trim();
      return { bot, prompt };
    }
  }
  return null;
}
