import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  Clock,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Maximize2,
  MessageSquare,
  Minimize2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  AI_PERSONA_PRESETS,
  BOT_AVATAR_COLORS,
  createDefaultAiBot,
  fetchAiModels,
  requestAiChat,
  requestAiImage,
  type AiBotConfig,
  type AiPersonaPreset,
  type GroupReplyMode,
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
    triggerProactiveNow,
    consolidateBotMemoryNow,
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
  const [triggeringProactive, setTriggeringProactive] = useState(false);
  const [consolidatingMemory, setConsolidatingMemory] = useState(false);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const isPromptDraggingRef = useRef(false);
  const lastPromptScrollTopRef = useRef(0);

  useEffect(() => {
    const onMouseUp = () => {
      isPromptDraggingRef.current = false;
    };
    window.addEventListener('mouseup', onMouseUp);
    return () => window.removeEventListener('mouseup', onMouseUp);
  }, []);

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

  const buildCleanedDraft = (): AiBotConfig => {
    const minM = Math.max(5, Math.min(1440, Number(draft.proactiveMinMinutes) || 45));
    const maxM = Math.max(minM, Math.min(1440, Number(draft.proactiveMaxMinutes) || 150));
    const startH = Math.max(0, Math.min(23, Math.floor(Number(draft.proactiveStartHour) || 0)));
    const endH = Math.max(0, Math.min(23, Math.floor(Number(draft.proactiveEndHour) || 23)));
    return {
      ...draft,
      name: draft.name.trim().slice(0, 24),
      baseUrl: draft.baseUrl.trim(),
      apiKey: draft.apiKey.trim(),
      model: draft.model.trim(),
      imageBaseUrl: draft.imageBaseUrl.trim(),
      imageApiKey: draft.imageApiKey.trim(),
      imageModel: draft.imageModel.trim(),
      imageSize: draft.imageSize.trim() || '1024x1024',
      groupOtherReplyChance: Math.max(0, Math.min(100, Number(draft.groupOtherReplyChance) ?? 100)),
      botToBotMaxRounds: Math.max(0, Math.min(5, Math.floor(Number(draft.botToBotMaxRounds) ?? 2))),
      proactiveMinMinutes: minM,
      proactiveMaxMinutes: maxM,
      proactiveStartHour: startH,
      proactiveEndHour: endH,
    };
  };

  const applyPersonaPreset = (preset: AiPersonaPreset) => {
    setDraft((prev) => ({
      ...prev,
      avatarColor: preset.avatarColor,
      temperature: preset.temperature,
      humanStyleEnabled: preset.humanStyleEnabled,
      groupOtherReplyChance: preset.groupOtherReplyChance,
      systemPrompt: preset.systemPrompt,
    }));
    showToast(`已套用人设「${preset.label}」，可继续微调后保存`);
  };

  const handleTriggerProactiveTest = async () => {
    if (!selectedBotId) {
      showToast('请先点击右下角「保存机器人」后再测试');
      return;
    }
    if (!draft.name.trim() || !draft.baseUrl.trim() || !draft.model.trim()) {
      showToast('请先填写名称、Base URL 和对话模型');
      return;
    }
    setTriggeringProactive(true);
    try {
      const cleaned = buildCleanedDraft();
      await saveAiBot(cleaned);
      setDraft(cleaned);
      const ok = await triggerProactiveNow(cleaned.id);
      if (ok) {
        showToast(`「${cleaned.name}」已主动发出一条消息`);
      }
    } finally {
      setTriggeringProactive(false);
    }
  };

  const handleConsolidateMemory = async () => {
    if (!selectedBotId) {
      showToast('请先点击右下角「保存机器人」后再整理记忆');
      return;
    }
    setConsolidatingMemory(true);
    try {
      const cleaned = buildCleanedDraft();
      await saveAiBot(cleaned);
      const updated = await consolidateBotMemoryNow(cleaned.id);
      if (updated !== null) {
        setDraft((p) => ({ ...p, memoryNotes: updated }));
      }
    } finally {
      setConsolidatingMemory(false);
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
      const cleaned = buildCleanedDraft();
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
        className="w-full max-w-[780px] h-[86vh] max-h-[760px] bg-white rounded-2xl shadow-[0_24px_60px_rgba(15,23,42,0.2)] border border-[var(--wf-border)] overflow-hidden flex flex-col"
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
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-medium text-[var(--wf-text-muted)] inline-flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-[var(--wf-accent)]" />
                      内置人设模板（点击一键套用，可继续修改）
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mb-3">
                    {AI_PERSONA_PRESETS.map((preset) => {
                      const isMatch = draft.systemPrompt.trim() === preset.systemPrompt.trim();
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyPersonaPreset(preset)}
                          className={`p-2 rounded-xl border text-left cursor-pointer transition-colors ${
                            isMatch
                              ? 'border-[var(--wf-accent)] bg-[var(--wf-mine-bg)]/45'
                              : 'border-[var(--wf-border)] bg-white hover:bg-[var(--wf-sidebar)]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: preset.avatarColor }}
                            />
                            <span className="text-[11px] font-semibold text-[var(--wf-text)] truncate">
                              {preset.label}
                            </span>
                          </div>
                          <div className="text-[10px] text-[var(--wf-accent)] truncate">
                            {preset.tag}
                          </div>
                          <div className="text-[10px] text-[var(--wf-text-faint)] line-clamp-2 mt-0.5 leading-tight">
                            {preset.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] text-[var(--wf-text-muted)]">
                      系统提示词（System Prompt）
                    </label>
                    <div className="flex items-center gap-2.5 text-[11px]">
                      <span className="text-[var(--wf-text-faint)]">
                        {draft.systemPrompt.length} 字
                      </span>
                      <button
                        type="button"
                        onClick={() => setPromptExpanded((v) => !v)}
                        className="text-[var(--wf-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        {promptExpanded ? (
                          <>
                            <Minimize2 className="w-3 h-3" />
                            还原高度
                          </>
                        ) : (
                          <>
                            <Maximize2 className="w-3 h-3" />
                            放大编辑
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={promptExpanded ? 14 : 7}
                    value={draft.systemPrompt}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, systemPrompt: e.target.value }))
                    }
                    onMouseDown={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const isOnScrollbar = e.clientX >= rect.right - 14;
                      isPromptDraggingRef.current = !isOnScrollbar;
                      lastPromptScrollTopRef.current = e.currentTarget.scrollTop;
                    }}
                    onScroll={(e) => {
                      const el = e.currentTarget;
                      if (isPromptDraggingRef.current) {
                        const delta = el.scrollTop - lastPromptScrollTopRef.current;
                        if (Math.abs(delta) > 10) {
                          el.scrollTop =
                            lastPromptScrollTopRef.current + Math.sign(delta) * 10;
                        }
                      }
                      lastPromptScrollTopRef.current = el.scrollTop;
                    }}
                    onBlur={() => {
                      isPromptDraggingRef.current = false;
                    }}
                    placeholder="可在这里设定机器人人设、说话风格、回复规则等..."
                    className={`w-full px-3 py-2.5 text-xs leading-6 bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none resize-y overscroll-contain ${
                      promptExpanded
                        ? 'min-h-[300px] max-h-[480px]'
                        : 'min-h-[160px] max-h-[360px]'
                    }`}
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

              {/* Human-like Rhythm & Proactive Messaging */}
              <div className="pt-4 border-t border-[var(--wf-border)] space-y-3">
                <div className="text-xs font-semibold text-[var(--wf-text)] inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                  活人感与主动发消息
                </div>

                <label className="flex items-start gap-2 text-xs text-[var(--wf-text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.humanStyleEnabled}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, humanStyleEnabled: e.target.checked }))
                    }
                    className="accent-[var(--wf-accent)] cursor-pointer mt-0.5"
                  />
                  <span>
                    <span className="font-medium">拟人发言节奏</span>
                    <span className="block text-[11px] text-[var(--wf-text-muted)]">
                      日常聊天像真人一样拆成多条短气泡并显示“正在输入…”；问代码或长解答自动保持单条完整输出
                    </span>
                  </span>
                </label>

                <div className="rounded-xl border border-[var(--wf-border)] bg-[var(--wf-sidebar)]/40 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--wf-text)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.proactiveEnabled}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, proactiveEnabled: e.target.checked }))
                        }
                        className="accent-[var(--wf-accent)] cursor-pointer"
                      />
                      开启主动发消息（后台挂机时按随机间隔找你聊天）
                    </label>
                    <button
                      type="button"
                      disabled={triggeringProactive}
                      onClick={() => void handleTriggerProactiveTest()}
                      className="h-7 px-2.5 rounded-lg border border-[var(--wf-border)] bg-white hover:bg-[var(--wf-sidebar)] text-[11px] font-medium text-[var(--wf-text)] cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {triggeringProactive ? '发送中...' : '立即主动发一条测试'}
                    </button>
                  </div>

                  {draft.proactiveEnabled && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center gap-4 text-[11px] text-[var(--wf-text)]">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.proactivePrivate}
                            onChange={(e) =>
                              setDraft((p) => ({ ...p, proactivePrivate: e.target.checked }))
                            }
                            className="accent-[var(--wf-accent)] cursor-pointer"
                          />
                          私聊主动找我
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.proactiveGroup}
                            onChange={(e) =>
                              setDraft((p) => ({ ...p, proactiveGroup: e.target.checked }))
                            }
                            className="accent-[var(--wf-accent)] cursor-pointer"
                          />
                          已接入群聊偶尔冒泡
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                            随机间隔（分钟，最小 5）
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={5}
                              max={1440}
                              value={draft.proactiveMinMinutes}
                              onChange={(e) =>
                                setDraft((p) => ({
                                  ...p,
                                  proactiveMinMinutes: Number(e.target.value) || 45,
                                }))
                              }
                              className="w-full h-8 px-2.5 text-xs bg-white border border-[var(--wf-border)] rounded-lg focus:outline-none focus:border-[var(--wf-accent)]"
                            />
                            <span className="text-[11px] text-[var(--wf-text-muted)]">~</span>
                            <input
                              type="number"
                              min={5}
                              max={1440}
                              value={draft.proactiveMaxMinutes}
                              onChange={(e) =>
                                setDraft((p) => ({
                                  ...p,
                                  proactiveMaxMinutes: Number(e.target.value) || 150,
                                }))
                              }
                              className="w-full h-8 px-2.5 text-xs bg-white border border-[var(--wf-border)] rounded-lg focus:outline-none focus:border-[var(--wf-accent)]"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] text-[var(--wf-text-muted)] mb-1">
                            活跃时段（0-23 点，其余时间免打扰）
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              max={23}
                              value={draft.proactiveStartHour}
                              onChange={(e) =>
                                setDraft((p) => ({
                                  ...p,
                                  proactiveStartHour: Math.max(
                                    0,
                                    Math.min(23, Number(e.target.value) || 0),
                                  ),
                                }))
                              }
                              className="w-full h-8 px-2.5 text-xs bg-white border border-[var(--wf-border)] rounded-lg focus:outline-none focus:border-[var(--wf-accent)]"
                            />
                            <span className="text-[11px] text-[var(--wf-text-muted)]">至</span>
                            <input
                              type="number"
                              min={0}
                              max={23}
                              value={draft.proactiveEndHour}
                              onChange={(e) =>
                                setDraft((p) => ({
                                  ...p,
                                  proactiveEndHour: Math.max(
                                    0,
                                    Math.min(23, Number(e.target.value) || 23),
                                  ),
                                }))
                              }
                              className="w-full h-8 px-2.5 text-xs bg-white border border-[var(--wf-border)] rounded-lg focus:outline-none focus:border-[var(--wf-accent)]"
                            />
                          </div>
                        </div>
                      </div>
                      <p className="text-[10px] text-[var(--wf-text-faint)]">
                        到点后会先结合当前时间与最近聊天判断是否有由头；无合适话题或已连发 2 条未回时会自动跳过，不机械打卡。
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Long-term Memory Notebook */}
              <div className="pt-4 border-t border-[var(--wf-border)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[var(--wf-text)] inline-flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-[var(--wf-accent)]" />
                    长期记忆小本本
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <label className="inline-flex items-center gap-1 text-[var(--wf-text-muted)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.memoryAutoUpdate}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, memoryAutoUpdate: e.target.checked }))
                        }
                        className="accent-[var(--wf-accent)] cursor-pointer"
                      />
                      自动提炼记忆
                    </label>
                    <button
                      type="button"
                      disabled={consolidatingMemory}
                      onClick={() => void handleConsolidateMemory()}
                      className="h-6 px-2 rounded-lg border border-[var(--wf-border)] bg-white hover:bg-[var(--wf-sidebar)] text-[var(--wf-text)] cursor-pointer disabled:opacity-50"
                    >
                      {consolidatingMemory ? '整理中...' : '从聊天整理'}
                    </button>
                    {draft.memoryNotes.trim() && (
                      <button
                        type="button"
                        onClick={() => setDraft((p) => ({ ...p, memoryNotes: '' }))}
                        className="h-6 px-2 rounded-lg border border-[var(--wf-border)] bg-white hover:text-[#DC2626] text-[var(--wf-text-muted)] cursor-pointer"
                      >
                        清空
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  rows={4}
                  value={draft.memoryNotes}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, memoryNotes: e.target.value }))
                  }
                  placeholder="记录用户偏好、作息习惯、近况或约定（开启“自动提炼记忆”后会在对话中逐步自动补充，也可手动编辑）"
                  className="w-full px-3 py-2 text-xs leading-5 bg-[var(--wf-input-bg)] border border-[var(--wf-border)] focus:bg-white focus:border-[var(--wf-accent)] rounded-xl focus:outline-none resize-y overscroll-contain min-h-[88px]"
                />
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
                  接入群聊与回复方式
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      {
                        id: 'auto',
                        label: '自动回复群消息（无需每次 @）',
                      },
                      {
                        id: 'mention_only',
                        label: `仅 @${draft.name || '机器人'} 时回复`,
                      },
                    ] as Array<{ id: GroupReplyMode; label: string }>
                  ).map((modeOpt) => (
                    <button
                      key={modeOpt.id}
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({ ...p, groupReplyMode: modeOpt.id }))
                      }
                      className={`py-2 px-3 rounded-xl border text-[11px] font-medium text-left cursor-pointer transition-colors ${
                        draft.groupReplyMode === modeOpt.id
                          ? 'border-[var(--wf-accent)] bg-[var(--wf-mine-bg)]/45 text-[var(--wf-mine-text)]'
                          : 'border-[var(--wf-border)] bg-white text-[var(--wf-text-muted)]'
                      }`}
                    >
                      {modeOpt.label}
                    </button>
                  ))}
                </div>
                {draft.groupReplyMode === 'auto' && (
                  <div className="rounded-xl border border-[var(--wf-border)] bg-[var(--wf-sidebar)]/40 p-3 space-y-2.5">
                    <label className="inline-flex items-center gap-2 text-xs text-[var(--wf-text)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.groupOwnerAlwaysReply}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            groupOwnerAlwaysReply: e.target.checked,
                          }))
                        }
                        className="accent-[var(--wf-accent)] cursor-pointer"
                      />
                      <span>我发的消息必回（关闭后我也按下方概率触发）</span>
                    </label>

                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="text-[var(--wf-text-muted)]">
                          其他群友消息插话概率
                        </span>
                        <span className="font-semibold text-[var(--wf-accent)]">
                          {draft.groupOtherReplyChance}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={draft.groupOtherReplyChance}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            groupOtherReplyChance: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-[var(--wf-accent)] cursor-pointer"
                      />
                      <div className="text-[10px] text-[var(--wf-text-faint)]">
                        被 @机器人 时始终 100% 回复；调低插话概率可避免在群里每句都硬接。
                      </div>
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-[var(--wf-border)] bg-white p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[var(--wf-text)]">
                      群内多 AI 互相接话上限
                    </span>
                    <div className="flex items-center gap-1">
                      {[0, 1, 2, 3].map((rounds) => (
                        <button
                          key={rounds}
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({ ...p, botToBotMaxRounds: rounds }))
                          }
                          className={`px-2 py-0.5 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                            draft.botToBotMaxRounds === rounds
                              ? 'border-[var(--wf-accent)] bg-[var(--wf-mine-bg)]/50 text-[var(--wf-mine-text)] font-semibold'
                              : 'border-[var(--wf-border)] bg-white text-[var(--wf-text-muted)]'
                          }`}
                        >
                          {rounds === 0 ? '禁止互聊' : `${rounds} 轮`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="text-[10px] text-[var(--wf-text-faint)]">
                    允许不同成员接入的 AI 在群里互相拌嘴最多几轮后自动停下，防止死循环刷屏。
                  </div>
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
