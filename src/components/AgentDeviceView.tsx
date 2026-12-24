import React, { useState } from 'react';
import {
  AlertOctagon,
  Check,
  FileCode,
  Play,
  RotateCcw,
  ShieldAlert,
  Cpu,
  X,
} from 'lucide-react';
import type {
  AgentTask,
  AuditLogEntry,
  BackupEntry,
  DeviceControlCategory,
  DeviceControlLogEntry,
  PermissionMode,
  SandboxFile,
  WorkspaceSettings,
} from '../types/studio';
import { useBreakpoint } from '../lib/useBreakpoint';
import { useLocalAi } from '../lib/LocalAiContext';
import { apiFetch } from '../lib/standaloneWorkspace';
import { downloadFileSafely, safeParseJsonResponse } from '../lib/browserUtils';

interface AgentDeviceViewProps {
  sandboxFiles: SandboxFile[];
  backups: BackupEntry[];
  auditLog: AuditLogEntry[];
  deviceControlLog: DeviceControlLogEntry[];
  agentTasks: AgentTask[];
  settings: WorkspaceSettings;
  onSaveSandboxFile: (
    path: string,
    content: string,
    taskId?: string
  ) => Promise<void>;
  onRestoreBackup: (backupId: string) => Promise<void>;
  onAgentTaskSaved: (task: AgentTask) => void;
  onDeviceLogAdded: (entry: DeviceControlLogEntry) => void;
  onEmergencyStop: () => Promise<void>;
  onUpdateSettings: (patch: Partial<WorkspaceSettings>) => Promise<void>;
  onToast: (message: string) => void;
}

const DEVICE_CATEGORIES: DeviceControlCategory[] = [
  'File Control',
  'Terminal Control',
  'App Control',
  'System Settings Control',
  'Clipboard Control',
  'Notification Control',
  'Screenshot Control',
  'Media Control',
  'Browser Control',
];

export const AgentDeviceView: React.FC<AgentDeviceViewProps> = ({
  sandboxFiles,
  backups,
  auditLog,
  deviceControlLog,
  agentTasks,
  settings,
  onSaveSandboxFile,
  onRestoreBackup,
  onAgentTaskSaved,
  onDeviceLogAdded,
  onEmergencyStop,
  onUpdateSettings,
  onToast,
}) => {
  const { isPhone, isDesktop } = useBreakpoint();
  const {
    activeModel,
    activeEngine,
    getDisplayRamGb,
    generateLocalAgentPlanContent,
    setQuickSelectorOpen,
  } = useLocalAi();
  const [compactTab, setCompactTab] = useState<
    'planner' | 'sandbox' | 'tasks' | 'permissions' | 'audit'
  >('planner');
  const [leftTab, setLeftTab] = useState<'planner' | 'sandbox' | 'tasks'>('planner');
  const [rightTab, setRightTab] = useState<'permissions' | 'audit'>('permissions');
  const [useLocalBrain, setUseLocalBrain] = useState(true);
  const [isPlanning, setIsPlanning] = useState(false);

  const [taskInput, setTaskInput] = useState(
    'Review /LokalStudio/uploads/product_brief.md and create /LokalStudio/sandbox/brief_checklist.md with launch readiness steps.'
  );
  const [selectedFilePath, setSelectedFilePath] = useState<string>(
    sandboxFiles[0]?.path ?? '/LokalStudio/sandbox/launch_notes.txt'
  );
  const [pendingApproval, setPendingApproval] = useState<{
    taskId: string;
    targetPath: string;
    oldContent: string;
    newContent: string;
    category: DeviceControlCategory;
    actionLabel: string;
  } | null>(null);

  const selectedFile = sandboxFiles.find((f) => f.path === selectedFilePath);

  async function handlePlanAgentTask(e: React.FormEvent) {
    e.preventDefault();
    if (!taskInput.trim() || isPlanning) return;
    if (settings.emergencyStopped) {
      await onUpdateSettings({ emergencyStopped: false });
    }

    setIsPlanning(true);
    try {
      const taskId = `task-${Date.now()}`;
      const targetPath = '/LokalStudio/sandbox/brief_checklist.md';
      const existing = sandboxFiles.find((f) => f.path === targetPath);
      const brief =
        sandboxFiles.find((f) => f.path.includes('product_brief'))?.content ?? '';

      const fallbackChecklist = [
        '# Launch Readiness Checklist',
        '',
        `Generated from task: ${taskInput.trim()}`,
        '',
        '1. Verify subject lines & hero visual resolution (1K / 2K / 4K)',
        '2. Confirm product pillars from product_brief.md:',
        ...brief
          .split('\n')
          .filter((l) => /^\d+\./.test(l.trim()))
          .map((l) => `   - ${l.trim()}`),
        '3. Run final Cross-Check before export.',
      ].join('\n');

      let proposedContent = fallbackChecklist;
      let brainLabel = 'Lokal Agent Planner (Deterministic + Native Gate)';

      if (useLocalBrain) {
        try {
          const localRes = await generateLocalAgentPlanContent({
            taskDescription: taskInput.trim(),
            briefContext: brief,
          });
          if (localRes.content) {
            proposedContent = localRes.content;
          }
          brainLabel = `Local: ${localRes.modelLabel} (${localRes.engineUsed})`;
        } catch (localErr) {
          const reason = localErr instanceof Error ? localErr.message : 'Engine unavailable';
          onToast(`Local brain unavailable (${reason}); used deterministic workspace plan.`);
        }
      }

      const newTask: AgentTask = {
        id: taskId,
        description: taskInput.trim(),
        brainUsed: brainLabel,
        toolTier: 'ReAct',
        status:
          settings.defaultPermissionMode === 'Read Only' ||
          settings.defaultPermissionMode === 'Deny'
            ? 'Done'
            : 'Waiting Approval',
        steps: [
          {
            stepNumber: 1,
            label: 'Inspect workspace files in /LokalStudio/',
            toolName: 'file_list',
            target: '/LokalStudio/',
            status: 'Done',
            output: `Found ${sandboxFiles.length} files`,
          },
          {
            stepNumber: 2,
            label: `Propose write to ${targetPath}`,
            toolName: 'file_create',
            target: targetPath,
            status:
              settings.defaultPermissionMode === 'Auto'
                ? 'Done'
                : settings.defaultPermissionMode === 'Read Only' ||
                    settings.defaultPermissionMode === 'Deny'
                  ? 'Denied'
                  : 'Waiting Approval',
            diffPreview: proposedContent,
          },
        ],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      const res = await apiFetch('/api/agent/task', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newTask),
      });
      if (res.ok) {
        const data = await safeParseJsonResponse<{ task?: AgentTask }>(res);
        if (data?.task) onAgentTaskSaved(data.task);
      }

      if (settings.defaultPermissionMode === 'Auto') {
        await onSaveSandboxFile(targetPath, proposedContent, taskId);
        onToast(`Auto-approved sandbox write to ${targetPath}.`);
      } else if (settings.defaultPermissionMode === 'Ask') {
        setPendingApproval({
          taskId,
          targetPath,
          oldContent: existing?.content ?? '(new file)',
          newContent: proposedContent,
          category: 'File Control',
          actionLabel: `Write ${targetPath}`,
        });
      } else {
        onToast(`Stopped at plan preview (${settings.defaultPermissionMode} mode).`);
      }
    } finally {
      setIsPlanning(false);
    }
  }

  async function handleApprovePending(
    decision: 'Allow Once' | 'Allow Always' | 'Deny'
  ) {
    if (!pendingApproval) return;
    if (decision === 'Deny') {
      const devRes = await apiFetch('/api/device/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId: pendingApproval.taskId,
          category: pendingApproval.category,
          deviceAction: pendingApproval.actionLabel,
          target: pendingApproval.targetPath,
          permissionResult: 'Denied',
          userDecision: 'Deny',
          resultSummary: 'User denied proposed file edit.',
        }),
      });
      if (devRes.ok) {
        const d = await safeParseJsonResponse<{ entry?: DeviceControlLogEntry }>(devRes);
        if (d?.entry) onDeviceLogAdded(d.entry);
      }
      setPendingApproval(null);
      onToast('Action denied and logged.');
      return;
    }

    if (decision === 'Allow Always') {
      await onUpdateSettings({
        devicePermissions: {
          ...settings.devicePermissions,
          [pendingApproval.category]: 'Auto',
        },
      });
    }

    await onSaveSandboxFile(
      pendingApproval.targetPath,
      pendingApproval.newContent,
      pendingApproval.taskId
    );

    const devRes = await apiFetch('/api/device/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        taskId: pendingApproval.taskId,
        category: pendingApproval.category,
        deviceAction: pendingApproval.actionLabel,
        target: pendingApproval.targetPath,
        permissionResult: 'Allowed',
        userDecision: decision,
        resultSummary: `Applied file update to ${pendingApproval.targetPath}.`,
      }),
    });
    if (devRes.ok) {
      const d = await safeParseJsonResponse<{ entry?: DeviceControlLogEntry }>(devRes);
      if (d?.entry) onDeviceLogAdded(d.entry);
    }
    setPendingApproval(null);
    onToast(`Approved and applied ${pendingApproval.targetPath}.`);
  }

  async function exportAuditCsv() {
    const header =
      'id,task_id,tool_name,action,target_path,permission_result,user_decision,executed_at\n';
    const rows = auditLog
      .map(
        (a) =>
          `"${a.id}","${a.taskId}","${a.toolName}","${a.action.replace(
            /"/g,
            '""'
          )}","${a.targetPath}","${a.permissionResult}","${a.userDecision}","${new Date(
            a.executedAt
          ).toISOString()}"`
      )
      .join('\n');
    const res = await downloadFileSafely({
      filename: 'lokal-studio-audit-log.csv',
      content: header + rows,
      mimeType: 'text/csv;charset=utf-8',
    });
    if (res === 'downloaded') onToast('Exported audit log CSV.');
    else if (res === 'copied') onToast('Copied audit log CSV to clipboard.');
    else onToast('Unable to export CSV on this device.');
  }

  const combinedLogs = [
    ...deviceControlLog.map((d) => ({
      id: d.id,
      title: `${d.category} · ${d.deviceAction}`,
      summary: d.resultSummary,
      status: d.permissionResult,
      at: d.executedAt,
    })),
    ...auditLog.map((a) => ({
      id: a.id,
      title: `${a.toolName} · ${a.targetPath}`,
      summary: a.resultSummary,
      status: a.permissionResult,
      at: a.executedAt,
    })),
  ].sort((a, b) => b.at - a.at);

  const pad = isPhone ? 'p-3' : 'p-5';

  const plannerContent = (
    <div className={`${pad} space-y-5`}>
      <form onSubmit={handlePlanAgentTask} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#F1F5F9] flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-[#2563EB]" />
            Autonomous Task Runner
          </span>
          <span className="font-mono text-[#94A3B8]">
            3-Tier: Native · Hermes XML · ReAct · Mode:{' '}
            {settings.defaultPermissionMode}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#090C10] border border-[#232C3B] text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Cpu className={`w-3.5 h-3.5 shrink-0 ${activeEngine !== 'None' ? 'text-[#16A34A]' : 'text-[#60A5FA]'}`} />
            <span className="font-mono text-[#CBD5E1] truncate">
              Local: {activeModel.name} · {activeEngine === 'None' ? 'Auto-Boot' : activeEngine} · {getDisplayRamGb()} GB
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setUseLocalBrain((prev) => !prev)}
              className={`px-2.5 py-1 rounded-md font-mono text-[11px] font-semibold transition-colors ${
                useLocalBrain
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-[#171E29] text-[#94A3B8]'
              }`}
            >
              {useLocalBrain ? 'Brain: Local AI' : 'Brain: Deterministic'}
            </button>
            <button
              type="button"
              onClick={() => setQuickSelectorOpen(true)}
              className="text-[11px] font-mono text-[#60A5FA] hover:text-[#93C5FD]"
            >
              Switch
            </button>
          </div>
        </div>

        <textarea
          value={taskInput}
          onChange={(e) => setTaskInput(e.target.value)}
          rows={3}
          className="w-full rounded-xl bg-[#090C10] border border-[#232C3B] p-3 text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
        />
        <div className="flex flex-col min-[600px]:flex-row min-[600px]:items-center justify-between gap-3">
          <span className="text-[12px] text-[#64748B] break-words">
            {settings.emergencyStopped
              ? 'Emergency Stop is engaged; running a new task re-arms the safety gate.'
              : `Workspace boundary: ${settings.allowedWorkspacePath}`}
          </span>
          <button
            type="submit"
            disabled={isPlanning}
            className="min-h-[48px] min-[600px]:min-h-[42px] flex items-center justify-center gap-2 px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-50 text-[14px] font-bold text-white whitespace-nowrap"
          >
            <Play className="w-4 h-4" />
            {isPlanning ? 'Planning Locally...' : 'Run Agent Plan'}
          </button>
        </div>
      </form>

      {pendingApproval && (
        <div className="pt-4 border-t border-[#232C3B] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-[14px] font-semibold text-[#FCD34D]">
              Approval Required: {pendingApproval.actionLabel}
            </h4>
            <span className="text-xs font-mono text-[#94A3B8]">
              {pendingApproval.category}
            </span>
          </div>

          <div className="grid grid-cols-1 min-[600px]:grid-cols-2 gap-3 text-xs font-mono">
            <div className="p-3 rounded-xl bg-[#090C10]">
              <p className="text-[#94A3B8] mb-1.5">Before (Old)</p>
              <pre className="whitespace-pre-wrap break-words text-[#CBD5E1] max-h-40 overflow-y-auto">
                {pendingApproval.oldContent}
              </pre>
            </div>
            <div className="p-3 rounded-xl bg-[#090C10]">
              <p className="text-[#86EFAC] mb-1.5">Proposed (New)</p>
              <pre className="whitespace-pre-wrap break-words text-[#F1F5F9] max-h-40 overflow-y-auto">
                {pendingApproval.newContent}
              </pre>
            </div>
          </div>

          {/* Stacked vertically full-width on phone per V10 spec */}
          <div className="flex flex-col min-[600px]:flex-row items-stretch min-[600px]:items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleApprovePending('Allow Once')}
              className="min-h-[48px] min-[600px]:min-h-[40px] flex items-center justify-center gap-1.5 px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-[13px] font-semibold text-white"
            >
              <Check className="w-4 h-4" />
              Allow Once
            </button>
            <button
              type="button"
              onClick={() => handleApprovePending('Allow Always')}
              className="min-h-[48px] min-[600px]:min-h-[40px] px-4 rounded-xl border border-[#232C3B] bg-[#090C10] hover:border-[#334155] text-[13px] font-medium text-[#E2E8F0]"
            >
              Allow Category
            </button>
            <button
              type="button"
              onClick={() => handleApprovePending('Deny')}
              className="min-h-[48px] min-[600px]:min-h-[40px] flex items-center justify-center gap-1.5 px-4 rounded-xl bg-[#DC2626]/15 text-[13px] font-semibold text-[#FCA5A5]"
            >
              <X className="w-4 h-4" />
              Deny
            </button>
          </div>
        </div>
      )}
    </div>
  );

  const sandboxContent = (
    <div className={`${pad} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#F1F5F9] flex items-center gap-2">
          <FileCode className="w-4 h-4 text-[#2563EB]" />
          /LokalStudio/ Workspace Files
        </span>
        <span className="font-mono tabular-nums text-[#64748B]">
          {sandboxFiles.length} files · {backups.length} backups
        </span>
      </div>

      <div className="grid grid-cols-1 min-[600px]:grid-cols-12 gap-3">
        <div className="min-[600px]:col-span-5 divide-y divide-[#232C3B] bg-[#090C10] rounded-xl max-h-64 overflow-y-auto">
          {sandboxFiles.map((f) => (
            <button
              key={f.path}
              type="button"
              onClick={() => setSelectedFilePath(f.path)}
              className={`w-full min-h-[44px] text-left px-3 py-2 text-xs font-mono truncate ${
                selectedFilePath === f.path
                  ? 'bg-[#171E29] text-[#60A5FA]'
                  : 'text-[#CBD5E1] hover:bg-[#171E29]/50'
              }`}
            >
              {f.path}
            </button>
          ))}
        </div>
        <div className="min-[600px]:col-span-7 p-3 rounded-xl bg-[#090C10] max-h-64 overflow-y-auto">
          <pre className="text-xs font-mono text-[#CBD5E1] whitespace-pre-wrap break-words">
            {selectedFile?.content ?? 'Select a file to inspect its contents.'}
          </pre>
        </div>
      </div>

      {backups.length > 0 && (
        <div className="pt-3 border-t border-[#232C3B] space-y-2">
          <p className="text-xs font-medium text-[#94A3B8]">
            Automatic Pre-Edit Backups
          </p>
          <div className="divide-y divide-[#232C3B]">
            {backups.slice(0, 6).map((b) => (
              <div
                key={b.id}
                className="py-2 flex items-center justify-between gap-2 text-xs font-mono"
              >
                <span className="truncate text-[#CBD5E1]">{b.backupPath}</span>
                <button
                  type="button"
                  onClick={() => onRestoreBackup(b.id)}
                  className="min-h-[38px] flex items-center gap-1 text-[#60A5FA] hover:text-[#93C5FD] shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const tasksContent = (
    <div className={pad}>
      {agentTasks.length === 0 ? (
        <p className="text-[13px] text-[#94A3B8] py-8 text-center">
          No agent tasks executed yet. Run a task from the Agent Planner tab.
        </p>
      ) : (
        <div className="divide-y divide-[#232C3B]">
          {agentTasks.map((t) => (
            <div key={t.id} className="py-3 first:pt-0 last:pb-0 space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2 font-mono">
                <span className="text-[#94A3B8] truncate">
                  {t.toolTier} · {t.brainUsed}
                </span>
                <span className="text-[#F1F5F9] shrink-0">{t.status}</span>
              </div>
              <p className="text-[#CBD5E1]">{t.description}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const permissionsContent = (
    <div className={`${pad} space-y-3`}>
      <p className="text-[13px] text-[#94A3B8]">
        Sensitive categories (System Settings, Clipboard, Screenshot) restrict Auto mode for safety.
      </p>
      <div className="divide-y divide-[#232C3B]">
        {DEVICE_CATEGORIES.map((category) => {
          const current = settings.devicePermissions[category] ?? 'Ask';
          const disallowAuto =
            category === 'System Settings Control' ||
            category === 'Clipboard Control' ||
            category === 'Screenshot Control';
          return (
            <div
              key={category}
              className="py-2.5 flex flex-col min-[600px]:flex-row min-[600px]:items-center justify-between gap-2 text-xs"
            >
              <span className="text-[13px] text-[#CBD5E1]">{category}</span>
              <select
                value={current}
                onChange={(e) =>
                  onUpdateSettings({
                    devicePermissions: {
                      ...settings.devicePermissions,
                      [category]: e.target.value as PermissionMode,
                    },
                  })
                }
                className="min-h-[44px] min-[600px]:min-h-[36px] bg-[#090C10] border border-[#232C3B] rounded-lg px-2.5 text-xs font-mono text-[#F1F5F9]"
              >
                <option value="Read Only">Read Only</option>
                <option value="Ask">Ask</option>
                {!disallowAuto && <option value="Auto">Auto</option>}
                <option value="Deny">Deny</option>
              </select>
            </div>
          );
        })}
      </div>
    </div>
  );

  const auditContent = (
    <div className={`${pad} space-y-3`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-mono text-[#94A3B8]">
          Append-only local action trail
        </span>
        <button
          type="button"
          onClick={exportAuditCsv}
          className="min-h-[36px] text-xs font-medium text-[#60A5FA] hover:text-[#93C5FD]"
        >
          Export CSV
        </button>
      </div>
      <div className="divide-y divide-[#232C3B] max-h-[500px] overflow-y-auto">
        {combinedLogs.slice(0, 30).map((row) => (
          <div key={row.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1 text-xs">
            <div className="flex items-center justify-between gap-2 font-mono">
              <span className="text-[#E2E8F0] truncate">{row.title}</span>
              <span
                className={`shrink-0 ${
                  row.status === 'Allowed'
                    ? 'text-[#16A34A]'
                    : row.status === 'Denied' || row.status === 'Blocked'
                      ? 'text-[#DC2626]'
                      : 'text-[#D97706]'
                }`}
              >
                {row.status}
              </span>
            </div>
            <p className="text-[12px] text-[#94A3B8]">{row.summary}</p>
          </div>
        ))}
      </div>
    </div>
  );

  // < 1024px: Single unified card with 5 tabs + Emergency Stop (never stack cards)
  if (!isDesktop) {
    return (
      <div className="bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        <div className="px-3 py-2.5 border-b border-[#232C3B] space-y-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                ['planner', 'Planner'],
                ['sandbox', `Sandbox (${sandboxFiles.length})`],
                ['tasks', `Tasks (${agentTasks.length})`],
                ['permissions', 'Permissions'],
                ['audit', `Audit (${combinedLogs.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCompactTab(key)}
                className={`min-h-[40px] px-3 text-[13px] font-semibold rounded-lg whitespace-nowrap shrink-0 ${
                  compactTab === key
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#090C10] text-[#94A3B8]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onEmergencyStop}
            className="w-full min-h-[48px] min-[600px]:min-h-[40px] flex items-center justify-center gap-2 px-4 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[14px] font-bold text-white"
          >
            <AlertOctagon className="w-4 h-4" />
            Emergency Stop
          </button>
        </div>

        {compactTab === 'planner' && plannerContent}
        {compactTab === 'sandbox' && sandboxContent}
        {compactTab === 'tasks' && tasksContent}
        {compactTab === 'permissions' && permissionsContent}
        {compactTab === 'audit' && auditContent}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-12 gap-5 items-start">
      <div className="col-span-7 bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#232C3B] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#090C10] rounded-lg">
            <button
              type="button"
              onClick={() => setLeftTab('planner')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                leftTab === 'planner'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Agent Planner
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('sandbox')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap tabular-nums ${
                leftTab === 'sandbox'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Sandbox ({sandboxFiles.length})
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('tasks')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap tabular-nums ${
                leftTab === 'tasks'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Tasks ({agentTasks.length})
            </button>
          </div>

          <button
            type="button"
            onClick={onEmergencyStop}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#EF4444] text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            <AlertOctagon className="w-3.5 h-3.5" />
            Emergency Stop
          </button>
        </div>

        {leftTab === 'planner' && plannerContent}
        {leftTab === 'sandbox' && sandboxContent}
        {leftTab === 'tasks' && tasksContent}
      </div>

      <div className="col-span-5 bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#232C3B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#090C10] rounded-lg">
            <button
              type="button"
              onClick={() => setRightTab('permissions')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                rightTab === 'permissions'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Device Permissions
            </button>
            <button
              type="button"
              onClick={() => setRightTab('audit')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap tabular-nums ${
                rightTab === 'audit'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Audit Log ({combinedLogs.length})
            </button>
          </div>
        </div>

        {rightTab === 'permissions' ? permissionsContent : auditContent}
      </div>
    </div>
  );
};
