import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Image as ImageIcon,
  Layers,
  Map,
  Menu,
  MessageSquare,
  MoreHorizontal,
  Plug,
  RefreshCw,
  Settings,
  ShieldAlert,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import type {
  AgentTask,
  CampaignBundle,
  ChatSession,
  ConnectorConfig,
  DeviceControlLogEntry,
  ModelRegistryEntry,
  PromptTemplate,
  WorkspaceSettings,
  WorkspaceSnapshot,
  WorkspaceView,
} from './types/studio';
import { useBreakpoint } from './lib/useBreakpoint';
import { LocalAiProvider, useLocalAi } from './lib/LocalAiContext';
import { apiFetch, isStandaloneOfflineMode } from './lib/standaloneWorkspace';
import { copyTextSafely, safeParseJsonResponse } from './lib/browserUtils';
import { QuickModelSelectorModal } from './components/QuickModelSelectorModal';
import { ErrorBoundary } from './components/ErrorBoundary';

const CampaignStudioView = lazy(() =>
  import('./components/CampaignStudioView').then((m) => ({ default: m.CampaignStudioView }))
);
const VisualStudioView = lazy(() =>
  import('./components/VisualStudioView').then((m) => ({ default: m.VisualStudioView }))
);
const ChatStudioView = lazy(() =>
  import('./components/ChatStudioView').then((m) => ({ default: m.ChatStudioView }))
);
const UniversalConnectorView = lazy(() =>
  import('./components/UniversalConnectorView').then((m) => ({
    default: m.UniversalConnectorView,
  }))
);
const ModelHubView = lazy(() =>
  import('./components/ModelHubView').then((m) => ({ default: m.ModelHubView }))
);
const TerminalView = lazy(() =>
  import('./components/TerminalView').then((m) => ({ default: m.TerminalView }))
);
const AgentDeviceView = lazy(() =>
  import('./components/AgentDeviceView').then((m) => ({ default: m.AgentDeviceView }))
);
const PromptLibraryView = lazy(() =>
  import('./components/PromptLibraryView').then((m) => ({ default: m.PromptLibraryView }))
);
const ReadMapsView = lazy(() =>
  import('./components/ReadMapsView').then((m) => ({ default: m.ReadMapsView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);

const NAV_ITEMS: Array<{
  id: WorkspaceView;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'campaign', label: 'Campaign Studio', shortLabel: 'Campaign', icon: Layers },
  { id: 'chat', label: 'Chat Studio', shortLabel: 'Chat', icon: MessageSquare },
  { id: 'visual', label: 'Visual Studio', shortLabel: 'Visual', icon: ImageIcon },
  { id: 'connector', label: 'Universal Connector', shortLabel: 'Connector', icon: Plug },
  { id: 'models', label: 'Model Hub', shortLabel: 'Models', icon: Cpu },
  { id: 'terminal', label: 'Terminal', shortLabel: 'Terminal', icon: TerminalIcon },
  { id: 'agent', label: 'Agent & Device', shortLabel: 'Agent', icon: ShieldAlert },
  { id: 'prompts', label: 'Prompt Library', shortLabel: 'Prompts', icon: BookOpen },
  { id: 'readmaps', label: 'Read Maps', shortLabel: 'ReadMaps', icon: Map },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiFetch('/api/workspace');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await safeParseJsonResponse<WorkspaceSnapshot>(res);
      if (!data) throw new Error('Workspace returned an unreadable response.');
      setWorkspace(data);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load workspace state.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [loadWorkspace]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3400);
  }, []);

  const handleModelsUpdated = useCallback((models: ModelRegistryEntry[]) => {
    setWorkspace((prev) => (prev ? { ...prev, models } : prev));
  }, []);

  const handleUpdateSettings = useCallback(async (patch: Partial<WorkspaceSettings>) => {
    try {
      const res = await apiFetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await safeParseJsonResponse<{ settings?: WorkspaceSettings; error?: string }>(res);
      if (!res.ok || !data?.settings) {
        showToast(data?.error || 'Failed to persist settings.');
        return;
      }
      setWorkspace((prev) => (prev ? { ...prev, settings: data.settings! } : prev));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Network error updating settings.');
    }
  }, [showToast]);

  if (loading) {
    return (
      <div className="h-full bg-[#090C10] text-[#F1F5F9] flex items-center justify-center p-4">
        <div className="flex items-center gap-3 text-sm font-mono text-[#94A3B8]">
          <RefreshCw className="w-4 h-4 animate-spin text-[#2563EB]" />
          Loading Lokal Studio workspace...
        </div>
      </div>
    );
  }

  if (loadError || !workspace) {
    return (
      <div className="h-full bg-[#090C10] text-[#F1F5F9] flex items-center justify-center p-4">
        <div className="bg-[#11161F] border border-[#232C3B] rounded-2xl p-6 max-w-md w-full space-y-4 text-center">
          <h1 className="text-base font-semibold">Workspace Connection Error</h1>
          <p className="text-xs text-[#94A3B8]">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-[#2563EB] text-sm font-medium text-white"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary panelName="Lokal Studio">
      <LocalAiProvider
        models={workspace.models}
        settings={workspace.settings}
        connectors={workspace.connectors}
        onModelsUpdated={handleModelsUpdated}
        onUpdateSettings={handleUpdateSettings}
        onToast={showToast}
      >
        <WorkspaceShell
          workspace={workspace}
          setWorkspace={setWorkspace}
          loadWorkspace={loadWorkspace}
          handleUpdateSettings={handleUpdateSettings}
          toastMessage={toastMessage}
          showToast={showToast}
        />
      </LocalAiProvider>
    </ErrorBoundary>
  );
}

interface WorkspaceShellProps {
  workspace: WorkspaceSnapshot;
  setWorkspace: React.Dispatch<React.SetStateAction<WorkspaceSnapshot | null>>;
  loadWorkspace: () => Promise<void>;
  handleUpdateSettings: (patch: Partial<WorkspaceSettings>) => Promise<void>;
  toastMessage: string | null;
  showToast: (msg: string) => void;
}

function WorkspaceShell({
  workspace,
  setWorkspace,
  loadWorkspace,
  handleUpdateSettings,
  toastMessage,
  showToast,
}: WorkspaceShellProps) {
  const { breakpoint, isPhone, isMedium } = useBreakpoint();
  const {
    runtimeStatus,
    activeEngine,
    activeModel,
    enginePreference,
    loadProgressPct,
    quickSelectorOpen,
    setQuickSelectorOpen,
    switchComputeBackend,
    getEffectiveTopBadge,
  } = useLocalAi();

  const [activeView, setActiveView] = useState<WorkspaceView>('campaign');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [railExpanded, setRailExpanded] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [campaignDraftPrompt, setCampaignDraftPrompt] = useState('');
  const [chatDraftPrompt, setChatDraftPrompt] = useState('');

  useEffect(() => {
    if (!isMedium) setRailExpanded(false);
    if (!isPhone) setMobileDrawerOpen(false);
  }, [isPhone, isMedium]);

  // Android hardware back button & Escape key handling
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (quickSelectorOpen) setQuickSelectorOpen(false);
        else if (mobileDrawerOpen) setMobileDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    let handlePromise: Promise<{ remove: () => Promise<void> }> | undefined;
    const capApp = window.Capacitor?.Plugins?.App;
    if (capApp?.addListener) {
      handlePromise = capApp.addListener('backButton', () => {
        if (quickSelectorOpen) {
          setQuickSelectorOpen(false);
        } else if (mobileDrawerOpen) {
          setMobileDrawerOpen(false);
        } else if (activeView !== 'campaign') {
          setActiveView('campaign');
        } else {
          void capApp.exitApp?.();
        }
      });
    }

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      void handlePromise?.then((h) => h.remove());
    };
  }, [activeView, mobileDrawerOpen, quickSelectorOpen, setQuickSelectorOpen]);

  async function handleSaveSandboxFile(
    filePath: string,
    content: string,
    taskId?: string
  ) {
    try {
      const res = await apiFetch('/api/sandbox/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath, content, taskId }),
      });
      const data = await safeParseJsonResponse<{ error?: string }>(res);
      if (!res.ok) {
        showToast(data?.error || 'Failed to save sandbox file.');
        return;
      }
      await loadWorkspace();
      showToast(`Saved ${filePath}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save file.');
    }
  }

  async function handleDeleteSandboxFile(filePath: string) {
    try {
      const res = await apiFetch('/api/sandbox/file', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath }),
      });
      if (res.ok) {
        await loadWorkspace();
        showToast(`Deleted ${filePath} (backup created).`);
      } else {
        const data = await safeParseJsonResponse<{ error?: string }>(res);
        showToast(data?.error || 'Failed to delete file.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete file.');
    }
  }

  async function handleRestoreBackup(backupId: string) {
    try {
      const res = await apiFetch('/api/sandbox/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupId }),
      });
      if (res.ok) {
        await loadWorkspace();
        showToast('Restored file from backup.');
      } else {
        const data = await safeParseJsonResponse<{ error?: string }>(res);
        showToast(data?.error || 'Backup restore failed.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Backup restore failed.');
    }
  }

  async function handleEmergencyStop() {
    try {
      const res = await apiFetch('/api/agent/emergency-stop', { method: 'POST' });
      if (res.ok) {
        await loadWorkspace();
        showToast('Emergency Stop engaged: all active agent tasks halted.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Emergency stop error.');
    }
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === activeView) ?? NAV_ITEMS[0];
  const defaultConnector = workspace.connectors.find((c) => c.isDefault);
  const badge = getEffectiveTopBadge();

  // XS (320-359px): 4 items max in bottom nav; S (360-599px): 5 items max
  const bottomNavTargets: WorkspaceView[] =
    breakpoint === 'XS'
      ? ['campaign', 'chat', 'models']
      : ['campaign', 'chat', 'models', 'terminal'];

  // Compact header heights: 48px on phone, 56px on tablet, 60px on laptop+
  const headerHeightClass = isPhone
    ? 'h-12'
    : breakpoint === 'M' || breakpoint === 'L'
      ? 'h-14'
      : 'h-[60px]';

  // Full-bleed flex views (Chat & Terminal fill 100% remaining vertical height)
  const isFullHeightFlexView =
    activeView === 'chat' || activeView === 'terminal';

  // Sidebar width state for M (72px rail / 240px expanded) vs L/XL/XXL/XXXL
  const showDesktopSidebar = !isPhone;
  const isRailMode = isMedium ? !railExpanded : sidebarCollapsed;
  const sidebarWidthClass = isMedium
    ? railExpanded
      ? 'w-[240px]'
      : 'w-[72px]'
    : sidebarCollapsed
      ? 'w-[72px]'
      : breakpoint === 'L'
        ? 'w-[250px]'
        : 'w-[268px]';

  const mainClasses = isFullHeightFlexView
    ? isPhone
      ? 'flex-1 min-h-0 flex flex-col overflow-hidden px-3 py-2'
      : breakpoint === 'M' || breakpoint === 'L'
        ? 'flex-1 min-h-0 flex flex-col overflow-hidden p-4'
        : 'flex-1 min-h-0 flex flex-col overflow-hidden p-5'
    : isPhone
      ? 'flex-1 min-h-0 overflow-y-auto p-3'
      : breakpoint === 'M' || breakpoint === 'L'
        ? 'flex-1 min-h-0 overflow-y-auto p-4'
        : 'flex-1 min-h-0 overflow-y-auto p-6';

  const statusIndicatorColor =
    runtimeStatus === 'error'
      ? 'bg-[#D97706]'
      : badge.modeLabel === 'Local'
        ? activeEngine === 'None'
          ? 'bg-[#64748B]'
          : 'bg-[#16A34A]'
        : 'bg-[#60A5FA]';

  const standaloneMode = isStandaloneOfflineMode();

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-full w-full max-w-full bg-[#090C10] text-[#F1F5F9] flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Tablet / Laptop / Desktop Navigation Rail or Sidebar (600px+) */}
          {showDesktopSidebar && (
            <aside
              className={`${sidebarWidthClass} shrink-0 flex flex-col border-r border-[#232C3B] bg-[#11161F] transition-[width] duration-200 relative z-20`}
            >
              <div
                className={`${headerHeightClass} px-4 flex items-center justify-between border-b border-[#232C3B]`}
              >
                {!isRailMode && (
                  <span className="font-display text-base font-bold tracking-tight text-[#F1F5F9] whitespace-nowrap truncate">
                    Lokal Studio
                  </span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    isMedium
                      ? setRailExpanded((v) => !v)
                      : setSidebarCollapsed((v) => !v)
                  }
                  aria-label={isRailMode ? 'Expand navigation' : 'Collapse navigation'}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#171E29] mx-auto"
                >
                  {isRailMode ? (
                    <ChevronRight className="w-4 h-4" />
                  ) : (
                    <ChevronLeft className="w-4 h-4" />
                  )}
                </button>
              </div>

              <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={isRailMode ? item.label : undefined}
                      onClick={() => {
                        setActiveView(item.id);
                        if (isMedium && railExpanded) setRailExpanded(false);
                      }}
                      className={`w-full min-h-[42px] flex items-center ${
                        isRailMode ? 'justify-center px-2' : 'gap-3 px-3'
                      } rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#2563EB] text-white'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#171E29]'
                      }`}
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      {!isRailMode && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </nav>

              {!isRailMode && (
                <div className="p-3.5 border-t border-[#232C3B] text-[12px] font-mono text-[#64748B] space-y-1">
                  <div className="truncate text-[#94A3B8]">
                    Local: {activeModel?.name ?? 'Qwen 3 0.5B'} ({activeEngine === 'None' ? 'Standby' : activeEngine})
                  </div>
                  <div className="truncate">
                    External: {defaultConnector?.name ?? (standaloneMode ? 'Offline Standalone' : 'Gemini Built-in')}
                  </div>
                  <div className="tabular-nums">
                    Tier: {workspace.settings.deviceTier} · {workspace.settings.freeRamGb} GB
                  </div>
                </div>
              )}
            </aside>
          )}

          {/* Main Viewport Column */}
          <div
            className="flex-1 min-w-0 min-h-0 flex flex-col"
            onClick={() => {
              if (isMedium && railExpanded) setRailExpanded(false);
            }}
          >
            {/* Compact Top Header */}
            <header
              className={`${headerHeightClass} px-2.5 min-[600px]:px-4 min-[1024px]:px-6 border-b border-[#232C3B] bg-[#11161F]/85 backdrop-blur-sm flex items-center justify-between gap-2 shrink-0`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {isPhone && (
                  <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(true)}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg border border-[#232C3B] text-[#CBD5E1] shrink-0"
                    aria-label="Open navigation"
                  >
                    <Menu className="w-5 h-5" />
                  </button>
                )}
                <h1
                  className={`font-display font-bold text-[#F1F5F9] truncate ${
                    isPhone
                      ? 'text-[15px]'
                      : breakpoint === 'M' || breakpoint === 'L'
                        ? 'text-[18px]'
                        : 'text-[20px]'
                  }`}
                >
                  {isPhone ? activeNav.shortLabel : activeNav.label}
                </h1>
              </div>

              {/* Global Model & Engine Selector Trigger */}
              <div className="flex items-center gap-2 min-w-0 shrink-0">
                <button
                  type="button"
                  onClick={() => setQuickSelectorOpen(true)}
                  title="Tap to switch Local/Cloud model, engine cascade, or quantizations"
                  className="min-h-[36px] max-w-[185px] min-[600px]:max-w-[380px] px-2.5 min-[600px]:px-3 rounded-lg bg-[#090C10] border border-[#232C3B] hover:border-[#2563EB] flex items-center gap-1.5 text-[11px] min-[600px]:text-xs font-mono tabular-nums text-[#E2E8F0] whitespace-nowrap transition-colors"
                >
                  {runtimeStatus === 'loading' || runtimeStatus === 'inferring' ? (
                    <RefreshCw className="w-3 h-3 animate-spin text-[#60A5FA] shrink-0" />
                  ) : (
                    <span className={`w-2 h-2 rounded-full shrink-0 ${statusIndicatorColor}`} />
                  )}
                  <span
                    className={`font-semibold shrink-0 ${
                      badge.modeLabel === 'Local' ? 'text-[#86EFAC]' : 'text-[#60A5FA]'
                    }`}
                  >
                    {badge.modeLabel}
                  </span>
                  <span className="text-[#475569] shrink-0" aria-hidden="true">·</span>
                  <span className="truncate text-[#F1F5F9]">
                    {runtimeStatus === 'loading' ? `Loading ${loadProgressPct}%` : badge.modelLabel}
                  </span>
                  <span className="hidden min-[420px]:inline text-[#475569] shrink-0" aria-hidden="true">·</span>
                  <span className="hidden min-[420px]:inline text-[#94A3B8] shrink-0">
                    {badge.ramLabel}
                  </span>
                  <span className="hidden min-[720px]:inline text-[#475569] shrink-0" aria-hidden="true">·</span>
                  <span className="hidden min-[720px]:inline text-[#CBD5E1] shrink-0">
                    {badge.engineLabel}
                  </span>
                </button>

                {/* 1-Tap Compute Backend Switcher (Desktop/Tablet Header) */}
                <div
                  role="group"
                  aria-label="Compute backend switcher"
                  className="hidden min-[640px]:inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#090C10] border border-[#232C3B] shrink-0"
                >
                  {(
                    [
                      ['Auto', 'Auto', 'Auto cascade: WebGPU then safe CPU WASM'],
                      ['WebGPU', 'GPU', 'Force WebGPU GPU acceleration'],
                      ['WASM', 'CPU', 'Force safe low-CPU WASM with q8_0 KV RAM savings'],
                    ] as const
                  ).map(([pref, label, tip]) => {
                    const selected = enginePreference === pref;
                    const busy = runtimeStatus === 'loading' || runtimeStatus === 'inferring';
                    return (
                      <button
                        key={pref}
                        type="button"
                        disabled={busy}
                        title={tip}
                        onClick={() => void switchComputeBackend(pref)}
                        className={`min-h-[28px] px-2 rounded-md text-[11px] font-mono font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                          selected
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
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setActiveView(activeView === 'campaign' ? 'chat' : 'campaign')
                  }
                  className="min-h-[36px] min-[600px]:min-h-[38px] px-2.5 min-[600px]:px-4 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-[12px] min-[600px]:text-[13px] font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                >
                  {activeView === 'campaign'
                    ? isPhone
                      ? 'Chat'
                      : 'Open Chat Studio'
                    : isPhone
                      ? 'Campaign'
                      : 'New Campaign'}
                </button>
              </div>
            </header>

            {/* Active Module Canvas */}
            <main className={mainClasses}>
              <motion.div
                key={activeView}
                initial={{ opacity: 0, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                className={`max-w-[1280px] mx-auto w-full ${
                  isFullHeightFlexView ? 'flex-1 min-h-0 flex flex-col' : ''
                }`}
              >
                <ErrorBoundary panelName={activeNav.label}>
                  <Suspense
                    fallback={
                      <div className="flex items-center justify-center py-12 text-xs font-mono text-[#94A3B8] gap-2">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
                        Loading {activeNav.label}...
                      </div>
                    }
                  >
                    {activeView === 'campaign' && (
                      <CampaignStudioView
                        campaigns={workspace.campaigns}
                        connectors={workspace.connectors}
                        initialPrompt={campaignDraftPrompt}
                        onCampaignSaved={(campaign: CampaignBundle) =>
                          setWorkspace((prev) => {
                            if (!prev) return prev;
                            const exists = prev.campaigns.some((c) => c.id === campaign.id);
                            return {
                              ...prev,
                              campaigns: exists
                                ? prev.campaigns.map((c) =>
                                    c.id === campaign.id ? campaign : c
                                  )
                                : [campaign, ...prev.campaigns],
                            };
                          })
                        }
                        onCampaignDeleted={(id: string) =>
                          setWorkspace((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  campaigns: prev.campaigns.filter((c) => c.id !== id),
                                }
                              : prev
                          )
                        }
                        onSaveToSandbox={handleSaveSandboxFile}
                        onToast={showToast}
                      />
                    )}

                    {activeView === 'visual' && (
                      <VisualStudioView
                        onSendPromptToCampaign={(p) => {
                          setCampaignDraftPrompt(p);
                          setActiveView('campaign');
                        }}
                        onToast={showToast}
                      />
                    )}

                    {activeView === 'chat' && (
                      <ChatStudioView
                        chats={workspace.chats}
                        connectors={workspace.connectors}
                        sandboxFiles={workspace.sandboxFiles}
                        draftPrompt={chatDraftPrompt}
                        onClearDraftPrompt={() => setChatDraftPrompt('')}
                        onSaveSession={(session: ChatSession) =>
                          setWorkspace((prev) => {
                            if (!prev) return prev;
                            const exists = prev.chats.some((c) => c.id === session.id);
                            return {
                              ...prev,
                              chats: exists
                                ? prev.chats.map((c) => (c.id === session.id ? session : c))
                                : [session, ...prev.chats],
                            };
                          })
                        }
                        onDeleteSession={async (id: string) => {
                          const remainingCount = workspace.chats.filter((c) => c.id !== id).length;
                          if (remainingCount === 0) {
                            await loadWorkspace();
                            return;
                          }
                          setWorkspace((prev) => {
                            if (!prev) return prev;
                            const next = prev.chats.filter((c) => c.id !== id);
                            return { ...prev, chats: next.length ? next : prev.chats };
                          });
                        }}
                        onToast={showToast}
                      />
                    )}

                    {activeView === 'connector' && (
                      <UniversalConnectorView
                        connectors={workspace.connectors}
                        onSaved={(conn: ConnectorConfig) =>
                          setWorkspace((prev) => {
                            if (!prev) return prev;
                            const exists = prev.connectors.some((c) => c.id === conn.id);
                            const mapped = prev.connectors.map((c) =>
                              conn.isDefault && c.id !== conn.id
                                ? { ...c, isDefault: false }
                                : c
                            );
                            return {
                              ...prev,
                              connectors: exists
                                ? mapped.map((c) => (c.id === conn.id ? conn : c))
                                : [conn, ...mapped],
                            };
                          })
                        }
                        onDeleted={(id: string) =>
                          setWorkspace((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  connectors: prev.connectors.filter((c) => c.id !== id),
                                }
                              : prev
                          )
                        }
                        onToast={showToast}
                      />
                    )}

                    {activeView === 'models' && (
                      <ModelHubView
                        models={workspace.models}
                        settings={workspace.settings}
                        onModelsUpdated={(models: ModelRegistryEntry[]) =>
                          setWorkspace((prev) => (prev ? { ...prev, models } : prev))
                        }
                        onToast={showToast}
                      />
                    )}

                    {activeView === 'terminal' && (
                      <TerminalView
                        models={workspace.models}
                        connectors={workspace.connectors}
                        sandboxFiles={workspace.sandboxFiles}
                        backups={workspace.backups}
                        settings={workspace.settings}
                        onSaveSandboxFile={handleSaveSandboxFile}
                        onDeleteSandboxFile={handleDeleteSandboxFile}
                        onRestoreBackup={handleRestoreBackup}
                        onUpdateSettings={handleUpdateSettings}
                        onRunCampaignFromTerminal={(prompt) => {
                          setCampaignDraftPrompt(prompt);
                          setActiveView('campaign');
                        }}
                      />
                    )}

                    {activeView === 'agent' && (
                      <AgentDeviceView
                        sandboxFiles={workspace.sandboxFiles}
                        backups={workspace.backups}
                        auditLog={workspace.auditLog}
                        deviceControlLog={workspace.deviceControlLog}
                        agentTasks={workspace.agentTasks}
                        settings={workspace.settings}
                        onSaveSandboxFile={handleSaveSandboxFile}
                        onRestoreBackup={handleRestoreBackup}
                        onAgentTaskSaved={(task: AgentTask) =>
                          setWorkspace((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  agentTasks: [
                                    task,
                                    ...prev.agentTasks.filter((t) => t.id !== task.id),
                                  ],
                                }
                              : prev
                          )
                        }
                        onDeviceLogAdded={(entry: DeviceControlLogEntry) =>
                          setWorkspace((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  deviceControlLog: [entry, ...prev.deviceControlLog],
                                }
                              : prev
                          )
                        }
                        onEmergencyStop={handleEmergencyStop}
                        onUpdateSettings={handleUpdateSettings}
                        onToast={showToast}
                      />
                    )}

                    {activeView === 'prompts' && (
                      <PromptLibraryView
                        prompts={workspace.prompts}
                        onPromptsUpdated={(prompts: PromptTemplate[]) =>
                          setWorkspace((prev) => (prev ? { ...prev, prompts } : prev))
                        }
                        onUseInCampaign={(text) => {
                          setCampaignDraftPrompt(text);
                          setActiveView('campaign');
                        }}
                        onUseInChat={async (text) => {
                          setChatDraftPrompt(text);
                          setActiveView('chat');
                          await copyTextSafely(text);
                          showToast('Template loaded into Chat Studio composer.');
                        }}
                        onToast={showToast}
                      />
                    )}

                    {activeView === 'readmaps' && (
                      <ReadMapsView
                        onSaveToSandbox={handleSaveSandboxFile}
                        onToast={showToast}
                      />
                    )}

                    {activeView === 'settings' && (
                      <SettingsView
                        settings={workspace.settings}
                        connectors={workspace.connectors}
                        onUpdateSettings={handleUpdateSettings}
                        onToast={showToast}
                      />
                    )}
                  </Suspense>
                </ErrorBoundary>
              </motion.div>
            </main>
          </div>
        </div>

        {/* Phone-only Bottom Navigation Bar (< 600px, compact height for thumb ergonomics) */}
        {isPhone && (
          <nav
            aria-label="Primary mobile navigation"
            className="h-14 shrink-0 bg-[#11161F] border-t border-[#232C3B] flex items-center justify-around px-1 z-30"
          >
            {bottomNavTargets.map((viewId) => {
              const item = NAV_ITEMS.find((n) => n.id === viewId)!;
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors ${
                    active ? 'text-[#60A5FA]' : 'text-[#94A3B8]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[11px] font-medium leading-none">
                    {item.shortLabel}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors ${
                !bottomNavTargets.includes(activeView)
                  ? 'text-[#60A5FA]'
                  : 'text-[#94A3B8]'
              }`}
            >
              <MoreHorizontal className="w-5 h-5" />
              <span className="text-[11px] font-medium leading-none">More</span>
            </button>
          </nav>
        )}

        {/* Phone Slide-over Drawer (< 600px) */}
        {isPhone && mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-black/75"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <aside className="relative w-[272px] max-w-[82vw] bg-[#11161F] border-r border-[#232C3B] flex flex-col z-10">
              <div className="h-12 px-4 flex items-center justify-between border-b border-[#232C3B]">
                <span className="font-display text-[17px] font-bold text-[#F1F5F9]">
                  Lokal Studio
                </span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close navigation"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F1F5F9]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Mobile Compute Backend Toggle inside Drawer */}
              <div className="p-3 border-b border-[#232C3B] space-y-1.5">
                <span className="block text-[11px] font-mono text-[#94A3B8]">
                  Compute Backend
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#090C10] border border-[#232C3B]">
                  {(
                    [
                      ['Auto', 'Auto'],
                      ['WebGPU', 'GPU'],
                      ['WASM', 'CPU'],
                    ] as const
                  ).map(([pref, label]) => {
                    const selected = enginePreference === pref;
                    const busy = runtimeStatus === 'loading' || runtimeStatus === 'inferring';
                    return (
                      <button
                        key={pref}
                        type="button"
                        disabled={busy}
                        onClick={() => void switchComputeBackend(pref)}
                        className={`min-h-[36px] rounded-md text-xs font-mono font-semibold disabled:opacity-50 ${
                          selected ? 'bg-[#2563EB] text-white' : 'text-[#94A3B8]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveView(item.id);
                        setMobileDrawerOpen(false);
                      }}
                      className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 rounded-xl text-[14px] font-medium ${
                        active
                          ? 'bg-[#2563EB] text-white'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="p-4 border-t border-[#232C3B] text-[12px] font-mono text-[#94A3B8] space-y-1">
                <div className="truncate">
                  Local: {activeModel?.name ?? 'Qwen 3 0.5B'} ({activeEngine})
                </div>
                <div className="truncate text-[#64748B]">
                  Tier: {workspace.settings.deviceTier} · {workspace.settings.freeRamGb} GB
                </div>
              </div>
            </aside>
          </div>
        )}

        {/* Quick Model & Engine Selector opened by Top Status Badge */}
        <QuickModelSelectorModal
          open={quickSelectorOpen}
          onClose={() => setQuickSelectorOpen(false)}
          models={workspace.models}
          settings={workspace.settings}
          connectors={workspace.connectors}
          onOpenModelHub={() => setActiveView('models')}
        />

        {/* Toast Notification */}
        {toastMessage && (
          <div className="fixed bottom-16 min-[600px]:bottom-5 left-3 right-3 min-[600px]:left-auto min-[600px]:right-5 z-50 px-4 py-3 rounded-xl bg-[#171E29] border border-[#2563EB]/60 text-[13px] text-[#F1F5F9] shadow-lg min-[600px]:max-w-sm">
            {toastMessage}
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
