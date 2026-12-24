import React, { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import type {
  BackupEntry,
  ConnectorConfig,
  ModelRegistryEntry,
  SandboxFile,
  WorkspaceSettings,
} from '../types/studio';
import {
  isTerminalCommandBlocked,
  STORAGE_BREAKDOWN_890MB,
} from '../lib/studioLogic';
import { useBreakpoint } from '../lib/useBreakpoint';
import { useLocalAi } from '../lib/LocalAiContext';
import { checkWebGpuSupport } from '../lib/localAiEngine';
import { apiFetch } from '../lib/standaloneWorkspace';

interface TerminalLine {
  id: string;
  type: 'cmd' | 'out' | 'err' | 'warn';
  text: string;
}

interface TerminalViewProps {
  models: ModelRegistryEntry[];
  connectors: ConnectorConfig[];
  sandboxFiles: SandboxFile[];
  backups: BackupEntry[];
  settings: WorkspaceSettings;
  onSaveSandboxFile: (path: string, content: string) => Promise<void>;
  onDeleteSandboxFile: (path: string) => Promise<void>;
  onRestoreBackup: (backupId: string) => Promise<void>;
  onUpdateSettings: (patch: Partial<WorkspaceSettings>) => Promise<void>;
  onRunCampaignFromTerminal: (prompt: string) => void;
}

const QUICK_COMMANDS = [
  '/help',
  '/local status',
  '/local probe',
  '/status',
  '/storage',
  '/file list',
  '/model list',
  '/connector list',
  '/clear',
];

export const TerminalView: React.FC<TerminalViewProps> = ({
  models,
  connectors,
  sandboxFiles,
  backups,
  settings,
  onSaveSandboxFile,
  onDeleteSandboxFile,
  onRestoreBackup,
  onUpdateSettings,
  onRunCampaignFromTerminal,
}) => {
  const { isPhone, isDesktop } = useBreakpoint();
  const {
    activeModel,
    activeEngine,
    activeQuant,
    enginePreference,
    runtimeStatus,
    webgpuAvailable,
    webgpuReason,
    wasmAvailable,
    localhostServers,
    lastStartupMs,
    fallbackTrail,
    getDisplayRamGb,
    reprobeEngines,
    loadLocalModel,
    setEnginePreference,
    runLocalChat,
    stopGeneration,
    setQuickSelectorOpen,
  } = useLocalAi();
  const [lines, setLines] = useState<TerminalLine[]>([
    {
      id: 'init-1',
      type: 'out',
      text: 'Lokal Studio Terminal — type /help for command list.',
    },
  ]);
  const [input, setInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines]);

  function pushLine(type: TerminalLine['type'], text: string) {
    setLines((prev) => [
      ...prev,
      { id: `${Date.now()}-${Math.random()}`, type, text },
    ]);
  }

  async function logCommand(command: string, resultSummary: string) {
    try {
      await apiFetch('/api/terminal/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, resultSummary, brainUsed: 'Terminal' }),
      });
    } catch {
      // Non-fatal: keep terminal interactive even if audit persistence fails
    }
  }

  async function runCommand(rawInput: string) {
    const raw = rawInput.trim();
    if (!raw) return;

    setInput('');
    setCmdHistory((prev) => [raw, ...prev]);
    setHistIdx(-1);
    pushLine('cmd', `lokal-studio $ ${raw}`);

    if (isTerminalCommandBlocked(raw)) {
      const msg =
        'BLOCKED: Command matches destructive safety blocklist (e.g. rm -rf /, mkfs, sudo rm). Logged to audit trail.';
      pushLine('err', msg);
      await logCommand(raw, msg);
      return;
    }

    if (!raw.startsWith('/')) {
      pushLine(
        'warn',
        'Commands start with /. Type /help for available commands, or use /campaign <prompt>.'
      );
      return;
    }

    const [cmd, sub, ...rest] = raw.split(/\s+/);

    if (cmd === '/clear') {
      setLines([]);
      return;
    }

    if (cmd === '/help') {
      pushLine(
        'out',
        [
          'Available Commands:',
          '  /help                         Show this command reference',
          '  /local status                 Show active local model, engine, RAM & cascade state',
          '  /local probe                  Probe WebGPU, WASM, Ollama, LM Studio, llama.cpp & vLLM',
          '  /local load <modelId>         Load a local model through hybrid cascade',
          '  /local engine <pref>          Set cascade preference (auto|webgpu|wasm|localhost)',
          '  /local ask <prompt>           Run a live prompt against the active local engine',
          '  /local stop                   Abort any in-progress local generation',
          '  /status                       Show active model, connector, RAM, and permission mode',
          '  /storage                      Show 890 MB Edition storage allocation breakdown',
          '  /model list                   List registered local & downloadable models',
          '  /connector list               List configured Universal Connectors',
          '  /permission <Read Only|Ask|Auto|Deny>  Update default permission mode',
          '  /file list                    List files in /LokalStudio/ sandbox',
          '  /file read <path>             Read a sandbox file',
          '  /file create <path> <text>    Create a sandbox file (permission-gated)',
          '  /file delete <path>           Delete a sandbox file with automatic backup',
          '  /backup list                  List automatic file backups',
          '  /backup restore <id>          Restore a file from backup',
          '  /campaign <prompt>            Open Campaign Studio pre-filled with prompt',
          '  /clear                        Clear terminal output',
        ].join('\n')
      );
      return;
    }

    if (cmd === '/local') {
      if (!sub || sub === 'status') {
        const onlineDaemons = localhostServers.filter((s) => s.online).map((s) => s.engineLabel);
        const out = [
          `Active Local Model: ${activeModel?.name ?? 'None'} (${activeModel?.id ?? 'none'})`,
          `Active Engine: ${activeEngine} · Quant: ${activeQuant} · Preference: ${enginePreference}`,
          `Estimated Memory: ${getDisplayRamGb()} GB · Runtime State: ${runtimeStatus}`,
          `Last Startup Time: ${lastStartupMs ? `${lastStartupMs} ms` : activeModel?.startupTimeLabel ?? 'Not booted'}`,
          `Browser Backends: WebGPU=${webgpuAvailable ? 'Available' : `Unavailable (${webgpuReason || 'n/a'})`} | WASM=${wasmAvailable ? 'Available' : 'Unavailable'}`,
          `Localhost Daemons Online: ${onlineDaemons.length ? onlineDaemons.join(', ') : 'None detected on 11434/1234/8080/8000'}`,
          ...(fallbackTrail.length > 0 ? [`Fallback Trail: ${fallbackTrail.join(' -> ')}`] : []),
        ].join('\n');
        pushLine('out', out);
        await logCommand(raw, `Local engine status: ${activeEngine}`);
        return;
      }

      if (sub === 'probe') {
        pushLine('out', 'Probing WebGPU, WASM, and localhost daemons (Ollama, LM Studio, llama.cpp, vLLM)...');
        const [probed, gpuNow] = await Promise.all([
          reprobeEngines(),
          checkWebGpuSupport(),
        ]);
        const linesOut = [
          `  WebGPU : ${gpuNow.supported ? 'ONLINE' : `OFFLINE (${gpuNow.reason || 'unsupported'})`}`,
          `  WASM   : ${wasmAvailable ? 'ONLINE (wllama v4 GGUF)' : 'OFFLINE'}`,
          ...probed.map(
            (s) =>
              `  ${s.engineLabel.padEnd(10, ' ')} ${s.baseUrl} -> ${s.online ? `ONLINE (${s.latencyMs ?? 0}ms, ${s.models.length} models)` : 'OFFLINE'}`
          ),
        ];
        pushLine('out', linesOut.join('\n'));
        await logCommand(raw, 'Probed hybrid local inference engines');
        return;
      }

      if (sub === 'load') {
        const targetQuery = rest.join(' ').trim().toLowerCase();
        if (!targetQuery) {
          pushLine('err', 'Usage: /local load <modelId> (run /model list to view IDs)');
          return;
        }
        const matched = models.find(
          (m) => m.id.toLowerCase() === targetQuery || m.name.toLowerCase().includes(targetQuery)
        );
        if (!matched) {
          pushLine('err', `Model not found: ${targetQuery}. Run /model list to see IDs.`);
          return;
        }
        pushLine('out', `Booting ${matched.name} (${matched.defaultQuant}) through hybrid cascade...`);
        const ok = await loadLocalModel(matched.id);
        pushLine(
          ok ? 'out' : 'err',
          ok
            ? `Ready: ${matched.name} active.`
            : `Failed to load ${matched.name}. Check /local probe or localhost daemons.`
        );
        await logCommand(raw, ok ? `Loaded ${matched.id}` : `Failed loading ${matched.id}`);
        return;
      }

      if (sub === 'engine') {
        const arg = (rest[0] || '').toLowerCase();
        const map: Record<string, 'Auto' | 'WebGPU' | 'WASM' | 'Localhost'> = {
          auto: 'Auto',
          webgpu: 'WebGPU',
          wasm: 'WASM',
          localhost: 'Localhost',
        };
        const chosen = map[arg];
        if (!chosen) {
          pushLine('err', 'Usage: /local engine <auto|webgpu|wasm|localhost>');
          return;
        }
        await setEnginePreference(chosen);
        pushLine('out', `Local engine cascade preference set to: ${chosen}`);
        await logCommand(raw, `Set local engine preference to ${chosen}`);
        return;
      }

      if (sub === 'ask') {
        const userPrompt = rest.join(' ').trim();
        if (!userPrompt) {
          pushLine('err', 'Usage: /local ask <prompt>');
          return;
        }
        pushLine('out', `Running local inference via ${activeModel?.name ?? 'Active Model'}...`);
        try {
          const res = await runLocalChat({
            messages: [{ role: 'user', content: userPrompt }],
            maxTokens: settings.outputLimit,
          });
          pushLine(
            'out',
            `[${res.engineUsed} · ${res.modelLabel} · ${res.tokensUsed} tok · ${res.latencyMs}ms]\n${res.replyText}`
          );
          await logCommand(raw, `Local ask via ${res.engineUsed} (${res.tokensUsed} tokens)`);
        } catch (err) {
          pushLine(
            'err',
            err instanceof Error ? err.message : 'Local inference failed.'
          );
        }
        return;
      }

      if (sub === 'stop') {
        stopGeneration();
        pushLine('out', 'Aborted active local generation.');
        return;
      }

      pushLine('err', 'Usage: /local <status|probe|load <id>|engine <pref>|ask <prompt>|stop>');
      return;
    }

    if (cmd === '/status') {
      const regActiveModel = activeModel?.name ?? models.find((m) => m.isActive)?.name ?? 'None';
      const defaultConn = connectors.find((c) => c.isDefault)?.name ?? 'None';
      const out = [
        `Device Tier: ${settings.deviceTier} (${settings.freeRamGb} GB free RAM / ${settings.freeStorageGb} GB free storage)`,
        `Active Local Model: ${regActiveModel} (${activeQuant}) · ${getDisplayRamGb()} GB RAM`,
        `Active Local Engine: ${activeEngine} (Preference: ${enginePreference})`,
        `Default Connector: ${defaultConn}`,
        `AI Router Mode: ${settings.defaultAiMode} · Permission Mode: ${settings.defaultPermissionMode}`,
        `Emergency Stop: ${settings.emergencyStopped ? 'ENGAGED' : 'Clear'}`,
      ].join('\n');
      pushLine('out', out);
      await logCommand(raw, 'Displayed studio status');
      return;
    }

    if (cmd === '/storage') {
      const total = STORAGE_BREAKDOWN_890MB.reduce((acc, s) => acc + s.sizeMb, 0);
      const out = [
        ...STORAGE_BREAKDOWN_890MB.map(
          (item) => `  ${item.sizeMb.toString().padStart(4, ' ')} MB  ${item.label}`
        ),
        `  ----`,
        `  ${total} MB  Total 890 MB Edition Footprint`,
      ].join('\n');
      pushLine('out', out);
      return;
    }

    if (cmd === '/model' && sub === 'list') {
      const out = models
        .map(
          (m) =>
            `${m.isActive ? '*' : ' '} ${m.id} · ${m.defaultQuant} · ${m.fileSizeGb}GB · ${m.downloadState}`
        )
        .join('\n');
      pushLine('out', out);
      return;
    }

    if (cmd === '/connector' && sub === 'list') {
      if (connectors.length === 0) {
        pushLine('out', 'No Universal Connectors configured yet.');
        return;
      }
      const out = connectors
        .map(
          (c) =>
            `${c.isDefault ? '*' : ' '} ${c.name} (${c.providerPreset}) · ${c.modelName} · ${c.lastTestStatus} · ${c.baseUrl}`
        )
        .join('\n');
      pushLine('out', out);
      return;
    }

    if (cmd === '/permission') {
      const nextMode = [sub, ...rest].join(' ');
      if (
        nextMode === 'Read Only' ||
        nextMode === 'Ask' ||
        nextMode === 'Auto' ||
        nextMode === 'Deny'
      ) {
        await onUpdateSettings({ defaultPermissionMode: nextMode });
        pushLine('out', `Updated default permission mode to: ${nextMode}`);
        await logCommand(raw, `Permission mode changed to ${nextMode}`);
      } else {
        pushLine('err', 'Usage: /permission <Read Only|Ask|Auto|Deny>');
      }
      return;
    }

    if (cmd === '/file') {
      if (sub === 'list') {
        if (sandboxFiles.length === 0) {
          pushLine('out', 'Sandbox is empty.');
          return;
        }
        pushLine(
          'out',
          sandboxFiles
            .map((f) => `${f.sizeBytes.toString().padStart(6, ' ')} B  ${f.path}`)
            .join('\n')
        );
        return;
      }

      if (sub === 'read') {
        const target = rest[0];
        if (!target) {
          pushLine('err', 'Usage: /file read <path>');
          return;
        }
        const found = sandboxFiles.find((f) => f.path === target);
        if (!found) {
          pushLine('err', `File not found: ${target}. Run /file list to inspect files.`);
          return;
        }
        pushLine('out', found.content);
        await logCommand(raw, `Read ${target}`);
        return;
      }

      if (sub === 'create') {
        if (
          settings.defaultPermissionMode === 'Read Only' ||
          settings.defaultPermissionMode === 'Deny'
        ) {
          pushLine(
            'err',
            `Permission denied (${settings.defaultPermissionMode} mode). Switch to Ask or Auto first.`
          );
          return;
        }
        const target = rest[0];
        const content = rest.slice(1).join(' ');
        if (!target || !target.startsWith('/LokalStudio/')) {
          pushLine('err', 'Path must start with /LokalStudio/');
          return;
        }
        await onSaveSandboxFile(target, content || '# Created from Terminal\n');
        pushLine('out', `Saved ${target} (exit 0)`);
        return;
      }

      if (sub === 'delete') {
        if (
          settings.defaultPermissionMode === 'Read Only' ||
          settings.defaultPermissionMode === 'Deny'
        ) {
          pushLine(
            'err',
            `Permission denied (${settings.defaultPermissionMode} mode).`
          );
          return;
        }
        const target = rest[0];
        if (!target) {
          pushLine('err', 'Usage: /file delete <path>');
          return;
        }
        const exists = sandboxFiles.some((f) => f.path === target);
        if (!exists) {
          pushLine('err', `File not found: ${target}. Run /file list to inspect files.`);
          return;
        }
        await onDeleteSandboxFile(target);
        pushLine('out', `Deleted ${target} with automatic backup created.`);
        return;
      }
    }

    if (cmd === '/backup') {
      if (sub === 'list') {
        if (backups.length === 0) {
          pushLine('out', 'No backups recorded yet.');
          return;
        }
        pushLine(
          'out',
          backups
            .map((b) => `${b.id}  ${b.originalPath} -> ${b.backupPath}`)
            .join('\n')
        );
        return;
      }
      if (sub === 'restore') {
        const backupId = rest[0];
        if (!backupId) {
          pushLine('err', 'Usage: /backup restore <id>. Run /backup list to see IDs.');
          return;
        }
        const exists = backups.some((b) => b.id === backupId);
        if (!exists) {
          pushLine('err', `Backup ID not found: ${backupId}. Run /backup list to see IDs.`);
          return;
        }
        await onRestoreBackup(backupId);
        pushLine('out', `Restored backup ${backupId}`);
        return;
      }
    }

    if (cmd === '/campaign') {
      const campaignPrompt = [sub, ...rest].filter(Boolean).join(' ');
      if (!campaignPrompt) {
        pushLine('err', 'Usage: /campaign <prompt>');
        return;
      }
      pushLine('out', `Opening Campaign Studio with prompt: "${campaignPrompt}"`);
      onRunCampaignFromTerminal(campaignPrompt);
      return;
    }

    pushLine('err', `Unknown command: ${raw}. Type /help for command list.`);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await runCommand(input);
  }

  const activeModelName = activeModel?.name ?? models.find((m) => m.isActive)?.name ?? 'No active model';
  const defaultConnector = connectors.find((c) => c.isDefault)?.name ?? 'Gemini';

  return (
    <div className="flex-1 min-h-0 h-full bg-[#05070A] border border-[#232C3B] rounded-xl min-[600px]:rounded-2xl flex flex-col overflow-hidden font-mono">
      <div className="px-3 min-[600px]:px-4 py-2.5 bg-[#11161F] border-b border-[#232C3B] flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-[#CBD5E1] font-medium">
          Lokal Studio Terminal
        </span>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#94A3B8]">
          <button
            type="button"
            onClick={() => setQuickSelectorOpen(true)}
            className="text-[#60A5FA] hover:text-[#93C5FD]"
          >
            Local: {activeModelName} · {activeEngine === 'None' ? 'Standby' : activeEngine} · {getDisplayRamGb()} GB
          </button>
          {!isPhone && (
            <>
              <span>·</span>
              <span>Permission: {settings.defaultPermissionMode}</span>
              <span>·</span>
              <span>External: {defaultConnector}</span>
            </>
          )}
        </div>
      </div>

      {/* Horizontal-scroll 1-row quick command bar */}
      <div className="px-3 py-2 bg-[#090C10] border-b border-[#232C3B] flex items-center gap-2 overflow-x-auto">
        {QUICK_COMMANDS.map((cmd) => (
          <button
            key={cmd}
            type="button"
            onClick={() => runCommand(cmd)}
            className="min-h-[36px] px-3 rounded-lg bg-[#11161F] border border-[#232C3B] hover:border-[#2563EB] text-[12px] text-[#CBD5E1] whitespace-nowrap shrink-0"
          >
            {cmd}
          </button>
        ))}
      </div>

      <div
        className={`flex-1 overflow-y-auto p-3 min-[600px]:p-4 space-y-2 ${
          isDesktop ? 'text-[14px]' : 'text-[13px]'
        } leading-relaxed`}
      >
        {lines.map((line) => (
          <pre
            key={line.id}
            className={`whitespace-pre-wrap break-words ${
              line.type === 'cmd'
                ? 'text-[#60A5FA] font-medium'
                : line.type === 'err'
                  ? 'text-[#FCA5A5]'
                  : line.type === 'warn'
                    ? 'text-[#FCD34D]'
                    : 'text-[#86EFAC]'
            }`}
          >
            {line.text}
          </pre>
        ))}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="px-3 min-[600px]:px-4 py-2.5 bg-[#090C10] border-t border-[#232C3B] flex items-center gap-2 text-[13px]"
      >
        <span className="text-[#16A34A] font-semibold shrink-0">
          {isPhone ? '$' : 'lokal-studio $'}
        </span>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' && cmdHistory.length > 0) {
              e.preventDefault();
              const nextIdx = Math.min(histIdx + 1, cmdHistory.length - 1);
              setHistIdx(nextIdx);
              setInput(cmdHistory[nextIdx]);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (histIdx <= 0) {
                setHistIdx(-1);
                setInput('');
              } else {
                const nextIdx = histIdx - 1;
                setHistIdx(nextIdx);
                setInput(cmdHistory[nextIdx]);
              }
            }
          }}
          placeholder="/help, /file list, /status..."
          className="flex-1 min-h-[44px] bg-transparent text-[#F1F5F9] placeholder-[#475569] focus:outline-none min-w-0"
        />
        <button
          type="submit"
          aria-label="Run command"
          className="min-w-[48px] min-h-[48px] min-[600px]:min-h-[40px] px-3 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] text-white flex items-center justify-center shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
