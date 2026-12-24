import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  MessageSquare,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiRouterMode,
  ChatAttachment,
  ChatMessage,
  ChatSession,
  ConnectorConfig,
  GeminiChatModelId,
  SandboxFile,
  ThinkingMode,
} from '../types/studio';
import {
  calculateThinkingScore,
  GEMINI_CHAT_MODELS,
  runCrossCheckVerification,
} from '../lib/studioLogic';
import { useBreakpoint } from '../lib/useBreakpoint';
import { useLocalAi } from '../lib/LocalAiContext';
import { apiFetch, isStandaloneOfflineMode } from '../lib/standaloneWorkspace';
import { copyTextSafely, safeParseJsonResponse } from '../lib/browserUtils';

interface ChatStudioViewProps {
  chats: ChatSession[];
  connectors: ConnectorConfig[];
  sandboxFiles: SandboxFile[];
  draftPrompt?: string;
  onClearDraftPrompt?: () => void;
  onSaveSession: (session: ChatSession) => void;
  onDeleteSession: (id: string) => void;
  onToast: (message: string) => void;
}

const ROLE_PRESETS = [
  {
    label: 'Lokal Studio Assistant',
    instruction:
      'You are Lokal Studio, an AI assistant focused on clear, accurate copywriting, engineering, and verifiable workspace reasoning.',
  },
  {
    label: 'Campaign Copy Director',
    instruction:
      'You are an executive campaign copywriter. Craft punchy subject lines, clear value propositions, and persuasive body copy tailored to audience segments.',
  },
  {
    label: 'Senior Systems Architect',
    instruction:
      'You are a Principal Full-Stack & AI Systems Architect. Provide runnable code, diagnose root causes thoroughly, and verify edge cases.',
  },
  {
    label: 'Document & RAG Analyst',
    instruction:
      'Use attached local workspace files as the primary ground truth. If information is missing from uploaded files, state that clearly without inventing facts.',
  },
];

export const ChatStudioView: React.FC<ChatStudioViewProps> = ({
  chats,
  connectors,
  sandboxFiles,
  draftPrompt,
  onClearDraftPrompt,
  onSaveSession,
  onDeleteSession,
  onToast,
}) => {
  const { isPhone, isDesktop, isLandscape, height } = useBreakpoint();
  const {
    runtimeStatus,
    activeEngine,
    activeModel,
    enginePreference,
    loadProgressPct,
    loadStatusText,
    cpuThreadCap,
    activeContextWindow,
    kvOptimizationLabel,
    lastCompactedTurns,
    runLocalChat,
    stopGeneration,
    getDisplayRamGb,
    setQuickSelectorOpen,
    switchComputeBackend,
  } = useLocalAi();

  const [activeChatId, setActiveChatId] = useState<string>(chats[0]?.id ?? '');
  const [searchQuery, setSearchQuery] = useState('');
  const [inputText, setInputText] = useState('');
  const [systemDraft, setSystemDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showSystemDrawer, setShowSystemDrawer] = useState(false);
  const [showThreadSheet, setShowThreadSheet] = useState(false);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [expandedThinkIds, setExpandedThinkIds] = useState<Record<string, boolean>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const lastScrollTopRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const systemSaveTimerRef = useRef<number | null>(null);

  const activeChat = chats.find((c) => c.id === activeChatId) ?? chats[0];

  useEffect(() => {
    if (chats.length > 0 && !chats.some((c) => c.id === activeChatId)) {
      setActiveChatId(chats[0].id);
    }
  }, [chats, activeChatId]);

  useEffect(() => {
    if (draftPrompt && draftPrompt.trim()) {
      setInputText(draftPrompt);
      onClearDraftPrompt?.();
      textareaRef.current?.focus();
    }
  }, [draftPrompt, onClearDraftPrompt]);

  useEffect(() => {
    setSystemDraft(activeChat?.systemInstruction ?? '');
    if (systemSaveTimerRef.current !== null) {
      window.clearTimeout(systemSaveTimerRef.current);
      systemSaveTimerRef.current = null;
    }
  }, [activeChat?.id, activeChat?.systemInstruction]);

  useEffect(() => {
    return () => {
      if (systemSaveTimerRef.current !== null) {
        window.clearTimeout(systemSaveTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeChat?.messages.length, isSending, streamingText]);

  // Auto-grow textarea between 48px and 120px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 48), 120);
    el.style.height = `${nextHeight}px`;
  }, [inputText]);

  const filteredChats = chats.filter((c) =>
    c.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const liveScore = activeChat
    ? calculateThinkingScore(inputText, activeChat.attachments.length > 0)
    : null;

  async function persistSession(updated: ChatSession) {
    onSaveSession(updated);
    try {
      await apiFetch('/api/chat/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    } catch {
      onToast('Saved locally; unable to sync session to server.');
    }
  }

  function handleSystemInstructionChange(nextInstruction: string) {
    if (!activeChat) return;
    setSystemDraft(nextInstruction);
    const updated = { ...activeChat, systemInstruction: nextInstruction };
    onSaveSession(updated);
    if (systemSaveTimerRef.current !== null) {
      window.clearTimeout(systemSaveTimerRef.current);
    }
    systemSaveTimerRef.current = window.setTimeout(() => {
      systemSaveTimerRef.current = null;
      void apiFetch('/api/chat/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    }, 450);
  }

  async function handleNewChat() {
    const now = Date.now();
    const fresh: ChatSession = {
      id: `chat-${now}`,
      title: 'New Chat',
      folder: 'General',
      isPinned: false,
      aiMode: activeChat?.aiMode ?? (isStandaloneOfflineMode() ? 'Local' : 'Auto'),
      geminiModel: activeChat?.geminiModel ?? 'gemini-4-hydrogen',
      connectorId: null,
      systemInstruction: ROLE_PRESETS[0].instruction,
      thinkingMode: 'Auto',
      agentMode: 'Off',
      permissionMode: 'Ask',
      attachments: [],
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    await persistSession(fresh);
    setActiveChatId(fresh.id);
    setShowThreadSheet(false);
    setError(null);
  }

  async function executeLocalTurn(outgoing: string, targetChat: ChatSession) {
    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}-u`,
      role: 'user',
      content: outgoing,
      createdAt: Date.now(),
    };

    const queryTerms = outgoing
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 3);
    const matchedChunks: string[] = [];
    for (const att of targetChat.attachments) {
      for (const chunk of att.chunks) {
        const lowerChunk = chunk.toLowerCase();
        const hits = queryTerms.filter((t) => lowerChunk.includes(t)).length;
        if (hits > 0 || targetChat.attachments.length === 1) {
          matchedChunks.push(`[${att.fileName}]: ${chunk}`);
        }
      }
    }
    const ragContext = matchedChunks.slice(0, 4).join('\n\n');
    const systemContent = ragContext
      ? `${systemDraft || targetChat.systemInstruction}\n\nAttached Context:\n${ragContext}`
      : systemDraft || targetChat.systemInstruction;

    const historyMsgs = targetChat.messages
      .filter((m): m is ChatMessage & { role: 'user' | 'assistant' } =>
        m.role === 'user' || m.role === 'assistant'
      )
      .map((m) => ({ role: m.role, content: m.content }));

    const result = await runLocalChat({
      messages: [
        { role: 'system', content: systemContent },
        ...historyMsgs,
        { role: 'user', content: outgoing },
      ],
      onToken: (acc) => setStreamingText(acc),
    });

    const brainLabel = `${result.engineUsed} · ${result.modelLabel}`;
    const assistantMsg: ChatMessage = {
      id: `msg-${Date.now()}-a`,
      role: 'assistant',
      content: result.replyText || '(empty local response)',
      modelUsed: brainLabel,
      connectorId: null,
      tokensUsed: result.tokensUsed,
      costEstimate: 0,
      crossCheck: runCrossCheckVerification({
        claimsCount: 3,
        sandboxFiles,
        brainUsed: brainLabel,
        costUsd: 0,
      }),
      createdAt: Date.now(),
    };

    const nextTitle =
      targetChat.title === 'New Chat' || targetChat.title === 'Studio Assistant Session'
        ? outgoing.split(/\s+/).slice(0, 5).join(' ')
        : targetChat.title;

    await persistSession({
      ...targetChat,
      systemInstruction: systemDraft || targetChat.systemInstruction,
      title: nextTitle,
      messages: [...targetChat.messages, userMsg, assistantMsg],
      updatedAt: Date.now(),
    });
    setStreamingText('');
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeChat || !inputText.trim() || isSending) return;
    setError(null);
    setIsSending(true);
    setStreamingText('');
    const outgoing = inputText.trim();
    setInputText('');

    const standaloneOffline = isStandaloneOfflineMode();
    const useLocalRuntime =
      activeChat.aiMode === 'Local' ||
      (activeChat.aiMode === 'Auto' &&
        !activeChat.connectorId &&
        (activeEngine !== 'None' || standaloneOffline));

    if (useLocalRuntime) {
      try {
        await executeLocalTurn(outgoing, activeChat);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Local inference failed.';
        const isAbort =
          (err instanceof Error && err.name === 'AbortError') ||
          /generation stopped by user|aborted/i.test(msg);
        if (!isAbort) {
          setError(msg);
          setInputText(outgoing);
        }
      } finally {
        setIsSending(false);
      }
      return;
    }

    try {
      const res = await apiFetch('/api/chat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: activeChat.id,
          message: outgoing,
        }),
      });
      const data = await safeParseJsonResponse<{
        session?: ChatSession;
        error?: string;
        offlineFallbackRecommended?: boolean;
      }>(res);
      if (!res.ok) {
        if (
          activeChat.aiMode === 'Auto' &&
          (res.status === 503 || data?.offlineFallbackRecommended)
        ) {
          onToast('Cloud server unavailable — auto-booting On-Device Local AI.');
          await executeLocalTurn(outgoing, activeChat);
          return;
        }
        setError(data?.error || `Chat request failed (HTTP ${res.status}).`);
        setInputText(outgoing);
        return;
      }
      if (data?.session) {
        onSaveSession(data.session);
      }
    } catch (err) {
      if (activeChat.aiMode === 'Auto') {
        try {
          onToast('Network offline — routing automatically to On-Device Local AI.');
          await executeLocalTurn(outgoing, activeChat);
          return;
        } catch (localErr) {
          setError(localErr instanceof Error ? localErr.message : 'Local fallback failed.');
          setInputText(outgoing);
          return;
        }
      }
      setError(err instanceof Error ? err.message : 'Network error sending message.');
      setInputText(outgoing);
    } finally {
      setIsSending(false);
    }
  }

  async function handleFileAttach(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !activeChat) return;
    if (file.size > 20 * 1024 * 1024) {
      setError(`File ${file.name} exceeds the 20 MB local upload limit.`);
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      const chunks: string[] = [];
      const chunkSize = 2500;
      for (let i = 0; i < text.length; i += chunkSize) {
        chunks.push(text.slice(i, i + chunkSize));
      }
      const attachment: ChatAttachment = {
        id: `att-${Date.now()}`,
        fileName: file.name,
        sizeBytes: file.size,
        chunks: chunks.slice(0, 12),
      };
      await persistSession({
        ...activeChat,
        attachments: [...activeChat.attachments, attachment],
      });
      onToast(`Indexed ${file.name} into ${attachment.chunks.length} local RAG chunks.`);
    } catch {
      setError(`Unable to read attached file ${file.name}.`);
    } finally {
      e.target.value = '';
    }
  }

  function handleThreadScroll() {
    const el = threadScrollRef.current;
    if (!el || !isPhone) return;
    const st = el.scrollTop;
    const prev = lastScrollTopRef.current;
    // Collapse controls when user scrolls down past 36px; restore when scrolling up
    if (st - prev > 14 && st > 36 && el.scrollHeight > el.clientHeight + 80) {
      setControlsCollapsed(true);
    } else if (prev - st > 10 || st <= 16) {
      setControlsCollapsed(false);
    }
    lastScrollTopRef.current = st;
  }

  if (!activeChat) return null;

  const compactLandscape = isPhone && isLandscape && height < 500;
  const bubbleMaxWidthClass = isPhone
    ? 'max-w-[92%]'
    : !isDesktop
      ? 'max-w-[85%]'
      : 'max-w-[75%]';

  const isLocalActive =
    activeChat.aiMode === 'Local' ||
    (activeChat.aiMode === 'Auto' && !activeChat.connectorId && activeEngine !== 'None');

  const activeBrainSelectValue =
    activeChat.aiMode === 'Local'
      ? 'local-engine'
      : activeChat.connectorId
        ? `connector:${activeChat.connectorId}`
        : activeChat.geminiModel;

  const threadListContent = (
    <>
      <div className="p-3 border-b border-[#232C3B] space-y-2">
        <button
          type="button"
          onClick={handleNewChat}
          className="w-full min-h-[42px] flex items-center justify-center gap-2 px-3 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-[13px] font-semibold text-white transition-colors"
        >
          <Plus className="w-4 h-4" />
          New Chat
        </button>
        <div className="relative">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search threads..."
            className="w-full min-h-[40px] bg-[#090C10] border border-[#232C3B] rounded-xl pl-9 pr-3 text-[13px] text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#2563EB]"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[#232C3B]/60 p-2">
        {filteredChats.map((chat) => {
          const isSelected = chat.id === activeChat.id;
          return (
            <div
              key={chat.id}
              className={`min-h-[52px] flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                isSelected ? 'bg-[#171E29]' : 'hover:bg-[#171E29]/50'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setActiveChatId(chat.id);
                  setShowThreadSheet(false);
                  setError(null);
                }}
                className="flex-1 text-left min-w-0 min-h-[40px] flex flex-col justify-center"
              >
                <p className="text-[13px] font-medium text-[#F1F5F9] truncate">
                  {chat.title}
                </p>
                <p className="text-[11px] text-[#64748B] font-mono truncate mt-0.5">
                  {chat.aiMode === 'Local'
                    ? `Local · ${activeModel?.name ?? 'Qwen 3 0.5B'}`
                    : chat.connectorId
                      ? 'External'
                      : chat.geminiModel}{' '}
                  · {chat.messages.length} msgs
                </p>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch(`/api/chat/session/${chat.id}`, { method: 'DELETE' });
                  onDeleteSession(chat.id);
                }}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center text-[#64748B] hover:text-[#DC2626] shrink-0"
                title="Delete chat"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );

  return (
    <>
      {/* Flex-1 full-height grid (never fixed pixel height!) */}
      <div className="flex-1 min-h-0 h-full grid grid-cols-12 gap-4">
        {/* Left Thread Sidebar (visible on XL+ 1024px+ side-by-side) */}
        {isDesktop && (
          <div className="col-span-4 xl:col-span-3 h-full min-h-0 bg-[#11161F] border border-[#232C3B] rounded-2xl flex flex-col overflow-hidden">
            {threadListContent}
          </div>
        )}

        {/* Main Multi-Turn Thread Container: flex-1, takes all remaining vertical height */}
        <div
          className={`${
            isDesktop ? 'col-span-8 xl:col-span-9' : 'col-span-12'
          } h-full min-h-0 bg-[#11161F] border border-[#232C3B] rounded-xl min-[600px]:rounded-2xl flex flex-col overflow-hidden`}
        >
          {/* Compact Collapsible Top Controls Bar */}
          {controlsCollapsed ? (
            <div className="px-3 py-1.5 border-b border-[#232C3B] bg-[#171E29]/60 flex items-center justify-between gap-2 shrink-0">
              <span className="text-[12px] font-mono text-[#94A3B8] truncate">
                {isLocalActive
                  ? `Local: ${activeModel?.name} (${activeEngine})`
                  : activeChat.connectorId
                    ? connectors.find((c) => c.id === activeChat.connectorId)?.name ?? 'External'
                    : activeChat.geminiModel}{' '}
                · Think: {activeChat.thinkingMode}
              </span>
              <button
                type="button"
                onClick={() => setControlsCollapsed(false)}
                className="flex items-center gap-1 text-[12px] font-medium text-[#60A5FA] shrink-0"
              >
                <ChevronDown className="w-3.5 h-3.5" />
                Controls
              </button>
            </div>
          ) : (
            <div className="px-2.5 min-[600px]:px-3.5 py-1.5 border-b border-[#232C3B] bg-[#171E29]/40 flex flex-col min-[600px]:flex-row min-[600px]:flex-wrap min-[600px]:items-center justify-between gap-1.5 shrink-0">
              {/* Row 1: Threads + Model/Local Brain Selector */}
              <div className="flex items-center gap-1.5 min-w-0">
                {!isDesktop && (
                  <button
                    type="button"
                    onClick={() => setShowThreadSheet(true)}
                    className="h-8 flex items-center gap-1 px-2.5 rounded-lg bg-[#090C10] border border-[#232C3B] text-[12px] font-medium text-[#E2E8F0] whitespace-nowrap shrink-0"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-[#2563EB]" />
                    {chats.length}
                  </button>
                )}

                <select
                  value={activeBrainSelectValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'local-engine') {
                      void persistSession({
                        ...activeChat,
                        aiMode: 'Local',
                        connectorId: null,
                      });
                    } else if (val.startsWith('connector:')) {
                      const cId = val.replace('connector:', '');
                      void persistSession({
                        ...activeChat,
                        aiMode: 'External',
                        connectorId: cId,
                      });
                    } else {
                      void persistSession({
                        ...activeChat,
                        geminiModel: val as GeminiChatModelId,
                        connectorId: null,
                        aiMode: 'Auto',
                      });
                    }
                  }}
                  className="h-8 flex-1 min-w-0 max-w-full bg-[#090C10] border border-[#232C3B] rounded-lg px-2 text-[12px] font-medium text-[#F1F5F9] focus:outline-none focus:border-[#2563EB] truncate"
                >
                  <optgroup label="Local AI (Offline WebGPU / WASM / Localhost)">
                    <option value="local-engine">
                      Local: {activeModel?.name ?? 'Qwen 3 0.5B'} ({activeEngine === 'None' ? 'Auto-Boot' : activeEngine})
                    </option>
                  </optgroup>
                  <optgroup label="Built-in Gemini Cloud">
                    {GEMINI_CHAT_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.tierLabel})
                      </option>
                    ))}
                  </optgroup>
                  {connectors.length > 0 && (
                    <optgroup label="Universal Connectors">
                      {connectors.map((c) => (
                        <option key={c.id} value={`connector:${c.id}`}>
                          {c.name} ({c.modelName})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>

              {/* Row 2 (inline on >=600px): Think + Router + Role */}
              <div className="flex items-center justify-between min-[600px]:justify-end gap-1.5">
                <div className="flex items-center gap-0.5 p-0.5 bg-[#090C10] border border-[#232C3B] rounded-lg">
                  {(['Off', 'On', 'Auto'] as ThinkingMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => persistSession({ ...activeChat, thinkingMode: mode })}
                      className={`h-7 px-2 text-[11px] font-medium rounded-md whitespace-nowrap ${
                        activeChat.thinkingMode === mode
                          ? 'bg-[#2563EB] text-white'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {isPhone ? mode : `Think: ${mode}`}
                    </button>
                  ))}
                </div>

                <select
                  value={activeChat.aiMode}
                  onChange={(e) =>
                    persistSession({
                      ...activeChat,
                      aiMode: e.target.value as AiRouterMode,
                    })
                  }
                  className="h-8 bg-[#090C10] border border-[#232C3B] rounded-lg px-2 text-[12px] font-mono text-[#94A3B8] focus:outline-none"
                >
                  <option value="Local">Local</option>
                  <option value="Auto">Auto</option>
                  <option value="External">Cloud</option>
                </select>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowSystemDrawer((s) => !s)}
                    className={`h-8 flex items-center gap-1 px-2.5 rounded-lg border text-[12px] font-medium transition-colors whitespace-nowrap ${
                      showSystemDrawer
                        ? 'bg-[#2563EB] border-[#2563EB] text-white'
                        : 'bg-[#090C10] border-[#232C3B] text-[#CBD5E1] hover:border-[#334155]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Role
                  </button>
                  {isPhone && (
                    <button
                      type="button"
                      onClick={() => setControlsCollapsed(true)}
                      aria-label="Collapse controls"
                      className="h-8 w-8 flex items-center justify-center rounded-lg bg-[#090C10] border border-[#232C3B] text-[#94A3B8]"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Compact Local Runtime Telemetry & 1-Tap GPU/CPU Bar */}
          {(activeChat.aiMode === 'Local' || activeEngine !== 'None' || runtimeStatus === 'loading') && (
            <div className="px-3 py-1.5 border-b border-[#232C3B] bg-[#090C10]/70 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono shrink-0">
              <span className="text-[#86EFAC] truncate">
                {runtimeStatus === 'loading'
                  ? `${loadStatusText} (${loadProgressPct}%)`
                  : `${activeModel?.name} · ${getDisplayRamGb()}GB · ${
                      activeEngine === 'None' ? 'Standby' : activeEngine
                    } · ${activeContextWindow} ctx (${kvOptimizationLabel}) · ≤${cpuThreadCap}T${
                      lastCompactedTurns > 0 ? ` · Compacted ${lastCompactedTurns}` : ''
                    }`}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <div className="inline-flex items-center gap-0.5 p-0.5 rounded-md bg-[#11161F] border border-[#232C3B]">
                  {(
                    [
                      ['Auto', 'Auto'],
                      ['WebGPU', 'GPU'],
                      ['WASM', 'CPU'],
                    ] as const
                  ).map(([pref, label]) => (
                    <button
                      key={pref}
                      type="button"
                      disabled={runtimeStatus === 'loading' || runtimeStatus === 'inferring'}
                      onClick={() => void switchComputeBackend(pref)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold disabled:opacity-50 ${
                        enginePreference === pref
                          ? pref === 'WebGPU'
                            ? 'bg-[#16A34A] text-white'
                            : pref === 'WASM'
                              ? 'bg-[#0EA5E9] text-white'
                              : 'bg-[#2563EB] text-white'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setQuickSelectorOpen(true)}
                  className="text-[#60A5FA] hover:text-[#93C5FD] whitespace-nowrap shrink-0"
                >
                  Switch Model
                </button>
              </div>
            </div>
          )}

          {/* Collapsible System Instruction Drawer */}
          {showSystemDrawer && (
            <div className="px-3 py-2.5 bg-[#090C10] border-b border-[#232C3B] space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#CBD5E1]">
                  System Role Preset
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {ROLE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setSystemDraft(preset.instruction);
                        void persistSession({
                          ...activeChat,
                          systemInstruction: preset.instruction,
                        });
                      }}
                      className="px-2 py-1 rounded-md border border-[#232C3B] bg-[#11161F] hover:border-[#2563EB] text-[11px] text-[#CBD5E1]"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                value={systemDraft}
                onChange={(e) => handleSystemInstructionChange(e.target.value)}
                onBlur={() => {
                  if (systemSaveTimerRef.current !== null) {
                    window.clearTimeout(systemSaveTimerRef.current);
                    systemSaveTimerRef.current = null;
                    void persistSession({
                      ...activeChat,
                      systemInstruction: systemDraft,
                    });
                  }
                }}
                rows={2}
                className="w-full rounded-lg bg-[#11161F] border border-[#232C3B] px-2.5 py-1.5 text-[13px] text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          )}

          {/* Attached Files Bar */}
          {activeChat.attachments.length > 0 && (
            <div className="px-3 py-1.5 bg-[#090C10]/60 border-b border-[#232C3B] flex flex-wrap items-center gap-2 text-[12px] text-[#94A3B8] shrink-0">
              <span className="font-medium text-[#CBD5E1]">RAG:</span>
              {activeChat.attachments.map((att) => (
                <span key={att.id} className="font-mono text-[#CBD5E1]">
                  {att.fileName} ({att.chunks.length})
                </span>
              ))}
            </div>
          )}

          {/* Scrollable Message Thread: flex-1 min-h-0 fills >=55%-70%+ of screen! */}
          <div
            ref={threadScrollRef}
            onScroll={handleThreadScroll}
            className="flex-1 min-h-0 overflow-y-auto px-3 py-3 min-[1024px]:px-6 min-[1024px]:py-4"
          >
            <div className="max-w-[800px] mx-auto space-y-3">
              {activeChat.messages.length === 0 ? (
                <div className="py-12 flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-2">
                  <h3 className="text-[16px] font-bold text-[#F1F5F9]">
                    Hybrid Local &amp; Cloud AI Chat
                  </h3>
                  <p className="text-[14px] text-[#94A3B8] leading-relaxed">
                    Run <span className="font-mono text-[#86EFAC]">{activeModel?.name ?? 'Qwen 3 0.5B Instruct'}</span> offline via{' '}
                    <span className="font-mono text-[#E2E8F0]">WebGPU → WASM → Localhost</span>, or switch to Gemini Cloud &amp; Universal Connectors anytime.
                  </p>
                </div>
              ) : (
                activeChat.messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const isThinkOpen = Boolean(expandedThinkIds[msg.id]);
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`${bubbleMaxWidthClass} rounded-[18px] p-4 ${
                          isUser
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-[#171E29] border border-[#232C3B] text-[#F1F5F9]'
                        }`}
                      >
                        {msg.thinkingContent && (
                          <div className="mb-2.5 pb-2 border-b border-white/15">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedThinkIds((prev) => ({
                                  ...prev,
                                  [msg.id]: !prev[msg.id],
                                }))
                              }
                              className="flex items-center gap-1.5 text-[12px] font-mono text-[#CBD5E1] hover:text-white"
                            >
                              {isThinkOpen ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                              Reasoning Trace
                            </button>
                            {isThinkOpen && (
                              <pre className="mt-2 text-[13px] font-mono text-[#CBD5E1] whitespace-pre-wrap break-words leading-relaxed">
                                {msg.thinkingContent}
                              </pre>
                            )}
                          </div>
                        )}

                        <div className="text-[16px] leading-[1.6] whitespace-pre-wrap break-words">
                          {msg.content}
                        </div>

                        {!isUser && (
                          <div className="mt-2 pt-2 border-t border-[#232C3B] flex flex-wrap items-center justify-between gap-2 text-[12px] font-mono tabular-nums text-[#94A3B8]">
                            <div className="flex flex-wrap items-center gap-2">
                              <span>{msg.modelUsed}</span>
                              {msg.tokensUsed !== undefined && msg.tokensUsed > 0 && (
                                <span>· {msg.tokensUsed} tokens</span>
                              )}
                              {msg.crossCheck && (
                                <span className="inline-flex items-center gap-1 text-[#16A34A]">
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                  Cross-Check {msg.crossCheck.confidence}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await copyTextSafely(msg.content);
                                if (ok) {
                                  setCopiedMsgId(msg.id);
                                  window.setTimeout(() => setCopiedMsgId(null), 1500);
                                } else {
                                  onToast('Clipboard unavailable on this device.');
                                }
                              }}
                              className="inline-flex items-center gap-1 text-[#94A3B8] hover:text-[#F1F5F9]"
                            >
                              {copiedMsgId === msg.id ? (
                                <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              Copy
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              {streamingText && (
                <div className="flex flex-col items-start">
                  <div
                    className={`${bubbleMaxWidthClass} rounded-[18px] p-4 bg-[#171E29] border border-[#2563EB]/50 text-[#F1F5F9]`}
                  >
                    <div className="text-[16px] leading-[1.6] whitespace-pre-wrap break-words">
                      {streamingText}
                    </div>
                    <p className="mt-2 text-[11px] font-mono text-[#60A5FA]">
                      Streaming from {activeEngine} ({activeModel?.name})...
                    </p>
                  </div>
                </div>
              )}

              {isSending && !streamingText && (
                <div className="flex items-center gap-2 text-[13px] font-mono text-[#94A3B8]">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
                  {runtimeStatus === 'loading'
                    ? `${loadStatusText} (${loadProgressPct}%)`
                    : `Generating response with ${
                        isLocalActive
                          ? `${activeModel?.name} (${activeEngine === 'None' ? 'Auto-Boot' : activeEngine})`
                          : activeChat.connectorId
                            ? 'External Connector'
                            : activeChat.geminiModel
                      }...`}
                </div>
              )}
              <div ref={threadEndRef} />
            </div>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="mx-3 mb-1.5 flex flex-wrap items-start justify-between gap-2 p-2.5 rounded-xl bg-[#DC2626]/10 border border-[#DC2626]/40 text-xs text-[#FCA5A5] shrink-0">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setQuickSelectorOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-[#171E29] border border-[#232C3B] text-[#F1F5F9] whitespace-nowrap shrink-0"
              >
                Open Model Selector
              </button>
            </div>
          )}

          {/* Compact Input Area (<= 150px–180px max on phone) */}
          <form
            onSubmit={handleSendMessage}
            className="p-2.5 border-t border-[#232C3B] bg-[#090C10]/75 shrink-0"
          >
            <div className="max-w-[800px] mx-auto space-y-1.5">
              {/* Attach + New Chat compact row */}
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.csv,.json,.log"
                  onChange={handleFileAttach}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 flex items-center gap-1.5 px-3 rounded-lg border border-[#232C3B] bg-[#11161F] hover:border-[#334155] text-[13px] text-[#CBD5E1] whitespace-nowrap"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  Attach Local File
                </button>
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="h-9 flex items-center gap-1.5 px-3 rounded-lg border border-[#232C3B] bg-[#11161F] hover:border-[#334155] text-[13px] text-[#CBD5E1] whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Chat
                </button>
              </div>

              {/* Text field + 48x48 Send button on right */}
              <div className="flex items-end gap-2">
                <textarea
                  ref={textareaRef}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage(e);
                    }
                  }}
                  rows={1}
                  placeholder={
                    isLocalActive
                      ? `Message Local ${activeModel?.name ?? 'Qwen 3 0.5B'}...`
                      : 'Message Gemini, Local AI, or Connector...'
                  }
                  className={`flex-1 min-h-[48px] ${
                    compactLandscape ? 'max-h-[88px]' : 'max-h-[120px]'
                  } rounded-2xl bg-[#11161F] border border-[#232C3B] p-3 text-[15px] leading-snug text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#2563EB] resize-none overflow-y-auto`}
                />

                {isSending || runtimeStatus === 'inferring' ? (
                  <button
                    type="button"
                    onClick={() => stopGeneration()}
                    aria-label="Stop generation"
                    title="Stop generation"
                    className="w-12 h-12 rounded-2xl bg-[#DC2626] hover:bg-[#EF4444] text-white flex items-center justify-center shrink-0"
                  >
                    <Square className="w-4 h-4 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!inputText.trim()}
                    aria-label="Send message"
                    className="w-12 h-12 rounded-2xl bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-50 text-white flex items-center justify-center shrink-0"
                  >
                    <Send className="w-5 h-5" />
                  </button>
                )}
              </div>

              {activeChat.thinkingMode === 'Auto' && liveScore && (
                <div className="text-[11px] font-mono text-[#94A3B8] truncate mt-1">
                  Auto Thinking: {liveScore.score}/10 → {liveScore.decision}
                  {liveScore.reasons.length > 0
                    ? ` · ${liveScore.reasons[0]}`
                    : ''}
                </div>
              )}
            </div>
          </form>
        </div>
      </div>

      {/* Bottom Sheet / Drawer for Threads on < 1024px */}
      {!isDesktop && showThreadSheet && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end min-[600px]:justify-center min-[600px]:items-center">
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setShowThreadSheet(false)}
          />
          <div className="relative z-10 w-full min-[600px]:max-w-[520px] max-h-[80dvh] bg-[#11161F] border border-[#232C3B] rounded-t-2xl min-[600px]:rounded-2xl flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-[#232C3B] flex items-center justify-between">
              <span className="text-[15px] font-bold text-[#F1F5F9]">
                Chat Threads ({chats.length})
              </span>
              <button
                type="button"
                onClick={() => setShowThreadSheet(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {threadListContent}
          </div>
        </div>
      )}
    </>
  );
};

