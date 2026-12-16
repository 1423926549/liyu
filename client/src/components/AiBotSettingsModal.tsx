import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Eye,
  EyeOff,
  Image as ImageIcon,
  MessageSquare,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  BOT_AVATAR_COLORS,
  createDefaultAiBot,
  fetchAiModels,
  requestAiChat,
  requestAiImage,
  type AiBotConfig,
  type ImageApiMode,
} from '../services/aiBots.ts';
import { useApp } from '../stores/AppContext.tsx';
import { BotAvatar } from './Avatar.tsx';

export const AiBotSettingsModal: React.FC = () => {
  const {
    aiBots,
    aiSettingsBotId,
    groups,
    closeAiSettings,
    saveAiBot,
    deleteAiBot,
    showToast,
  } = useApp();

  const [selectedBotId, setSelectedBotId] = useState<string | null>(() => {
    if (aiSettingsBotId && aiBots.some((b) => b.id === aiSettingsBotId)) {
      return aiSettingsBotId;
    }
    return aiBots[0]?.id ?? null;
  });

  const [draft, setDraft] = useState<AiBotConfig>(() => {
    const found =
      (aiSettingsBotId && aiBots.find((b) => b.id === aiSettingsBotId)) || aiBots[0];
    return found ? { ...found } : createDefaultAiBot();
  });

  const [showKey, setShowKey] = useState(false);
  const [showImgKey, setShowImgKey] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testingChat, setTestingChat] = useState(false);
  const [testChatResult, setTestChatResult] = useState<string | null>(null);
  const [testingImage, setTestingImage] = useState(false);
  const [testImagePreview, setTestImagePreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAiSettings();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeAiSettings]);

  const selectBot = (bot: AiBotConfig) => {
    setSelectedBotId(bot.id);
    setDraft({ ...bot });
    setFetchedModels([]);
    setTestChatResult(null);
    setTestImagePreview(null);
  };

  const handleAddNewBot = () => {
    const created = createDefaultAiBot({
      name: aiBots.length === 0 ? 'Magpie 助手' : `AI 助手 ${aiBots.length + 1}`,
    });
    setSelectedBotId(null);
    setDraft(created);
    setFetchedModels([]);
    setTestChatResult(null);
    setTestImagePreview(null);
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    try {
      const models = await fetchAiModels(draft.baseUrl, draft.apiKey);
      setFetchedModels(models);
      if (models.length > 0 && !models.includes(draft.model)) {
        setDraft((prev) => ({ ...prev, model: models[0] }));
      }
      showToast(`已获取 ${models.length} 个模型`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '拉取模型列表失败');
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTestChat = async () => {
    setTestingChat(true);
    setTestChatResult(null);
    try {
      const reply = await requestAiChat(draft, [
        { role: 'user', content: '你好，请用一句话做自我介绍。' },
      ]);
      setTestChatResult(`连接成功：${reply}`);
    } catch (err) {
      setTestChatResult(
        `测试失败：${err instanceof Error ? err.message : '请求异常'}`,
      );
    } finally {
      setTestingChat(false);
    }
  };

  const handleTestImage = async () => {
    setTestingImage(true);
    setTestImagePreview(null);
    try {
      const res = await requestAiImage(
        draft,
        'a cute green pear character drinking bubble tea, clean flat illustration',
      );
      setTestImagePreview(res.dataBase64);
      showToast('生图测试成功');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '生图测试失败');
    } finally {
      setTestingImage(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) {
      showToast('请输入机器人名称');
      return;
    }
    if (!draft.baseUrl.trim()) {
      showToast('请输入接口地址 Base URL');
      return;
    }
    setSaving(true);
    try {
      const cleaned: AiBotConfig = {
        ...draft,
        name: draft.name.trim().slice(0, 24),
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim(),
        model: draft.model.trim(),
        imageBaseUrl: draft.imageBaseUrl.trim(),
        imageApiKey: draft.imageApiKey.trim(),
        imageModel: draft.imageModel.trim(),
        imageSize: draft.imageSize.trim() || '1024x1024',
      };
      await saveAiBot(cleaned);
      setSelectedBotId(cleaned.id);
      setDraft(cleaned);
      showToast(`已保存机器人「${cleaned.name}」`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedBotId) {
      handleAddNewBot();
      return;
    }
    await deleteAiBot(selectedBotId);
    const remaining = aiBots.filter((b) => b.id !== selectedBotId);
    if (remaining.length > 0) {
      selectBot(remaining[0]);
    } else {
      handleAddNewBot();
    }
  };

  const toggleGroup = (groupId: string) => {
    setDraft((prev) => {
      const next = new Set(prev.enabledGroupIds);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return { ...prev, enabledGroupIds: Array.from(next) };
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={closeAiSettings}
    >
      <div
        className="w-full max-w-[780px] h-[84vh] max-h-[680px] bg-white rounded-2xl shadow-[0_24px_60px_rgba(15,23,42,0.2)] border border-[var(--wf-border)] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[var(--wf-sidebar)] border-b border-[var(--wf-border)] px-6 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--wf-text)]">
                AI 机器人与本地模型配置
              </h3>
              <p className="text-[11px] text-[var(--wf-text-muted)]">
                支持本地 Magpie / OpenAI 兼容文本对话、生图接口，以及接入群聊
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAiSettings}
            className="w-7 h-7 rounded-lg text-[var(--wf-text-muted)] hover:text-[var(--wf-text)] hover:bg-black/5 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Bot selector sidebar */}
          <div className="w-[190px] bg-[var(--wf-sidebar)]/60 border-r border-[var(--wf-border)] p-3 flex flex-col gap-2 shrink-0">
            <button
              type="button"
              onClick={handleAddNewBot}
              className="w-full py-2 px-3 rounded-xl bg-white border border-[var(--wf-border)] hover:border-[var(--wf-accent)] text-xs font-semibold text-[var(--wf-text)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
              新建机器人
            </button>

            <div className="flex-1 overflow-y-auto space-y-1">
              {aiBots.length === 0 ? (
                <div className="px-2 py-6 text-center text-[11px] text-[var(--wf-text-faint)]">
                  尚未保存机器人，填写右侧配置后点击保存即可
                </div>
              ) : (
                aiBots.map((bot) => {
                  const active = selectedBotId === bot.id;
                  return (
                    <button
                      key={bot.id}
                      type="button"
                      onClick={() => selectBot(bot)}
                      className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-white shadow-sm border border-[var(--wf-border)]'
                          : 'hover:bg-white/60'
                      }`}
                    >
                      <BotAvatar color={bot.avatarColor} size="xs" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[var(--wf-text)] truncate">
                          {bot.name}
                        </div>
                        <div className="text-[10px] text-[var(--wf-text-faint)] truncate">
                          {bot.enabled ? bot.model || '已启用' : '已停用'}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Form area */}
          <form onSubmit={handleSave} className="flex-1 flex flex-col min-w-0">
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Basic Identity */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--wf-text)]">
                    基本信息
                  </span>
                  <label className="inline-flex items-center gap-2 text-xs text-[var(--wf-text-muted)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.enabled}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, enabled: e.target.checked }))
                      }
                      className="accent-[var(--wf-accent)] cursor-pointer"
                    />
                    启用该机器人
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                      机器人名称（群聊中通过 @名称 触发）
                    </label>
                    <input
                      type="text"
                      value={draft.name}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, name: e.target.value }))
                      }
                      placeholder="例如：Magpie 助手"
                      className="w-full h-9 px-3 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                      头像颜色
                    </label>
                    <div className="h-9 flex items-center gap-2">
                      {BOT_AVATAR_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({ ...p, avatarColor: c }))
                          }
                          className={`w-6 h-6 rounded-lg flex items-center justify-center cursor-pointer transition-transform ${
                            draft.avatarColor === c ? 'ring-2 ring-offset-1 ring-[var(--wf-accent)] scale-110' : ''
                          }`}
                          style={{ backgroundColor: c }}
                        >
                          {draft.avatarColor === c && (
                            <Check className="w-3.5 h-3.5 text-white" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Text Chat API */}
              <div className="pt-4 border-t border-[var(--wf-border)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--wf-text)] inline-flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                    文本对话接口（OpenAI 兼容）
                  </span>
                  <button
                    type="button"
                    disabled={testingChat}
                    onClick={() => void handleTestChat()}
                    className="h-7 px-3 rounded-lg border border-[var(--wf-border)] bg-white hover:bg-[var(--wf-sidebar)] text-[11px] font-medium text-[var(--wf-text)] cursor-pointer disabled:opacity-50"
                  >
                    {testingChat ? '测试中...' : '测试对话'}
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                    Base URL（例如 http://127.0.0.1:8000/v1）
                  </label>
                  <input
                    type="text"
                    value={draft.baseUrl}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, baseUrl: e.target.value }))
                    }
                    placeholder="http://127.0.0.1:8000/v1"
                    className="w-full h-9 px-3 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                      API Key（本地无鉴权可留空）
                    </label>
                    <div className="relative">
                      <input
                        type={showKey ? 'text' : 'password'}
                        value={draft.apiKey}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, apiKey: e.target.value }))
                        }
                        placeholder="sk-..."
                        className="w-full h-9 pl-3 pr-8 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        className="absolute right-2.5 top-2.5 text-[var(--wf-text-faint)] hover:text-[var(--wf-text)] cursor-pointer"
                      >
                        {showKey ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] text-[var(--wf-text-muted)]">
                        对话模型
                      </label>
                      <button
                        type="button"
                        disabled={fetchingModels}
                        onClick={() => void handleFetchModels()}
                        className="text-[11px] text-[var(--wf-accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${fetchingModels ? 'animate-spin' : ''}`}
                        />
                        拉取模型
                      </button>
                    </div>
                    <input
                      type="text"
                      list="liyu-ai-models"
                      value={draft.model}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, model: e.target.value }))
                      }
                      placeholder="输入或拉取模型名"
                      className="w-full h-9 px-3 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none"
                    />
                    {fetchedModels.length > 0 && (
                      <datalist id="liyu-ai-models">
                        {fetchedModels.map((m) => (
                          <option key={m} value={m} />
                        ))}
                      </datalist>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                    系统提示词（System Prompt）
                  </label>
                  <textarea
                    rows={2}
                    value={draft.systemPrompt}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, systemPrompt: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none resize-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                      携带上下文条数（1-40）
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={40}
                      value={draft.contextMessages}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          contextMessages: Math.max(
                            1,
                            Math.min(40, Number(e.target.value) || 12),
                          ),
                        }))
                      }
                      className="w-full h-9 px-3 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                      Temperature（0-2）
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={2}
                      value={draft.temperature}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          temperature: Math.max(
                            0,
                            Math.min(2, Number(e.target.value) || 0.7),
                          ),
                        }))
                      }
                      className="w-full h-9 px-3 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none"
                    />
                  </div>
                </div>

                {testChatResult && (
                  <div
                    className={`text-[11px] px-3 py-2 rounded-xl border whitespace-pre-wrap ${
                      testChatResult.startsWith('连接成功')
                        ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                        : 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]'
                    }`}
                  >
                    {testChatResult}
                  </div>
                )}
              </div>

              {/* Image Generation */}
              <div className="pt-4 border-t border-[var(--wf-border)] space-y-3">
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--wf-text)] cursor-pointer">
                    <ImageIcon className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                    <span>图片生成接口</span>
                    <input
                      type="checkbox"
                      checked={draft.imageEnabled}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, imageEnabled: e.target.checked }))
                      }
                      className="accent-[var(--wf-accent)] cursor-pointer"
                    />
                  </label>
                  {draft.imageEnabled && (
                    <button
                      type="button"
                      disabled={testingImage}
                      onClick={() => void handleTestImage()}
                      className="h-7 px-3 rounded-lg border border-[var(--wf-border)] bg-white hover:bg-[var(--wf-sidebar)] text-[11px] font-medium text-[var(--wf-text)] cursor-pointer disabled:opacity-50"
                    >
                      {testingImage ? '生成中...' : '测试生图'}
                    </button>
                  )}
                </div>

                {draft.imageEnabled && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                        接口协议模式
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            {
                              id: 'openai_images',
                              label: 'OpenAI 标准 (/images/generations)',
                            },
                            {
                              id: 'chat_completions',
                              label: '对话多模态 (/chat/completions)',
                            },
                          ] as Array<{ id: ImageApiMode; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setDraft((p) => ({ ...p, imageApiMode: opt.id }))
                            }
                            className={`py-2 px-3 rounded-xl border text-[11px] font-medium text-left cursor-pointer transition-colors ${
                              draft.imageApiMode === opt.id
                                ? 'border-[var(--wf-accent)] bg-[var(--wf-mine-bg)]/45 text-[var(--wf-mine-text)]'
                                : 'border-[var(--wf-border)] bg-white text-[var(--wf-text-muted)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                          生图 Base URL（留空则复用上方地址）
                        </label>
                        <input
                          type="text"
                          value={draft.imageBaseUrl}
                          onChange={(e) =>
                            setDraft((p) => ({ ...p, imageBaseUrl: e.target.value }))
                          }
                          placeholder="留空复用文本对话 Base URL"
                          className="w-full h-9 px-3 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                          生图 API Key（留空复用上方 Key）
                        </label>
                        <div className="relative">
                          <input
                            type={showImgKey ? 'text' : 'password'}
                            value={draft.imageApiKey}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                imageApiKey: e.target.value,
                              }))
                            }
                            placeholder="留空复用文本对话 Key"
                            className="w-full h-9 pl-3 pr-8 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowImgKey((v) => !v)}
                            className="absolute right-2.5 top-2.5 text-[var(--wf-text-faint)] hover:text-[var(--wf-text)] cursor-pointer"
                          >
                            {showImgKey ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                          生图模型名称
                        </label>
                        <input
                          type="text"
                          list="liyu-ai-models"
                          value={draft.imageModel}
                          onChange={(e) =>
                            setDraft((p) => ({ ...p, imageModel: e.target.value }))
                          }
                          placeholder="例如：flux / dall-e-3 / gemini-image"
                          className="w-full h-9 px-3 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                          图片尺寸（OpenAI 模式）
                        </label>
                        <input
                          type="text"
                          value={draft.imageSize}
                          onChange={(e) =>
                            setDraft((p) => ({ ...p, imageSize: e.target.value }))
                          }
                          placeholder="1024x1024"
                          className="w-full h-9 px-3 text-xs bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none"
                        />
                      </div>
                    </div>

                    <p className="text-[11px] text-[var(--wf-text-faint)]">
                      私聊或群聊中发送 <code className="px-1 bg-[var(--wf-sidebar)] rounded">/画 提示词</code>（或点击私聊输入框「生图模式」）即可生成图片。
                    </p>

                    {testImagePreview && (
                      <div className="bg-[var(--wf-sidebar)] p-2 rounded-xl inline-block border border-[var(--wf-border)]">
                        <img
                          src={testImagePreview}
                          alt="生图测试结果"
                          className="max-w-[180px] max-h-[180px] rounded-lg object-cover"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Group Integration */}
              <div className="pt-4 border-t border-[var(--wf-border)] space-y-2.5">
                <div className="text-xs font-semibold text-[var(--wf-text)] inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                  接入群聊（当群内有人 @{draft.name || '机器人'} 时自动回复）
                </div>
                {groups.length === 0 ? (
                  <div className="text-[11px] text-[var(--wf-text-faint)]">
                    当前暂无群聊，创建或加入群聊后可在此勾选中枢接入
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {groups.map((grp) => {
                      const checked = draft.enabledGroupIds.includes(grp.id);
                      return (
                        <button
                          key={grp.id}
                          type="button"
                          onClick={() => toggleGroup(grp.id)}
                          className={`px-3 py-2 rounded-xl border flex items-center justify-between text-xs text-left cursor-pointer transition-colors ${
                            checked
                              ? 'border-[var(--wf-accent)] bg-[var(--wf-mine-bg)]/45 text-[var(--wf-text)] font-medium'
                              : 'border-[var(--wf-border)] bg-white text-[var(--wf-text-muted)] hover:bg-[var(--wf-sidebar)]'
                          }`}
                        >
                          <span className="truncate">{grp.name}</span>
                          {checked && (
                            <Check className="w-3.5 h-3.5 text-[var(--wf-accent)] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 border-t border-[var(--wf-border)] bg-[#FAFBFD] flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="px-3 py-1.5 text-xs font-medium text-[var(--wf-text-muted)] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {selectedBotId ? '删除此机器人' : '重置表单'}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeAiSettings}
                  className="px-3.5 py-1.5 text-xs font-medium text-[var(--wf-text-muted)] hover:bg-[var(--wf-sidebar)] rounded-xl cursor-pointer"
                >
                  关闭
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 bg-[var(--wf-accent)] hover:bg-[var(--wf-accent-hover)] disabled:opacity-45 text-[var(--wf-accent-text)] text-xs font-semibold rounded-xl cursor-pointer"
                >
                  {saving ? '保存中...' : '保存机器人'}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
