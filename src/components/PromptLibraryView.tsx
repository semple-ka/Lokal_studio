import React, { useState } from 'react';
import { BookOpen, Plus, Send, Trash2 } from 'lucide-react';
import type { PromptTemplate } from '../types/studio';
import { useBreakpoint } from '../lib/useBreakpoint';
import { apiFetch } from '../lib/standaloneWorkspace';
import { safeParseJsonResponse } from '../lib/browserUtils';

interface PromptLibraryViewProps {
  prompts: PromptTemplate[];
  onPromptsUpdated: (prompts: PromptTemplate[]) => void;
  onUseInCampaign: (promptText: string) => void;
  onUseInChat: (promptText: string) => void;
  onToast: (message: string) => void;
}

const CATEGORIES: PromptTemplate['category'][] = [
  'Campaign',
  'Sales',
  'Summarize Document',
  'Coding',
  'Translate',
  'Agent Task',
  'Device Control Task',
];

export const PromptLibraryView: React.FC<PromptLibraryViewProps> = ({
  prompts,
  onPromptsUpdated,
  onUseInCampaign,
  onUseInChat,
  onToast,
}) => {
  const { isPhone, isDesktop } = useBreakpoint();
  const [compactTab, setCompactTab] = useState<'catalog' | 'add'>('catalog');
  const [filterCategory, setFilterCategory] = useState<string>('All');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<PromptTemplate['category']>('Campaign');
  const [promptText, setPromptText] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !promptText.trim() || isSaving) return;
    setIsSaving(true);
    try {
      const tpl: PromptTemplate = {
        id: `prompt-${Date.now()}`,
        title: title.trim(),
        category,
        promptText: promptText.trim(),
      };
      const res = await apiFetch('/api/prompts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tpl),
      });
      if (res.ok) {
        const data = await safeParseJsonResponse<{ prompts?: PromptTemplate[] }>(res);
        if (data?.prompts) onPromptsUpdated(data.prompts);
        setTitle('');
        setPromptText('');
        if (!isDesktop) setCompactTab('catalog');
        onToast(`Added template "${tpl.title}".`);
      } else {
        onToast('Unable to save template.');
      }
    } catch {
      onToast('Network error saving template.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      const res = await apiFetch(`/api/prompts/${id}`, { method: 'DELETE' });
      if (res.ok) {
        const data = await safeParseJsonResponse<{ prompts?: PromptTemplate[] }>(res);
        if (data?.prompts) onPromptsUpdated(data.prompts);
        onToast('Template deleted.');
      } else {
        onToast('Unable to delete template.');
      }
    } catch {
      onToast('Network error deleting template.');
    }
  }

  const visible =
    filterCategory === 'All'
      ? prompts
      : prompts.filter((p) => p.category === filterCategory);

  const addForm = (
    <form
      onSubmit={handleCreate}
      className={`${isPhone ? 'p-3' : 'p-5'} space-y-4`}
    >
      <div className="flex items-center gap-2 border-b border-[#232C3B] pb-3">
        <BookOpen className="w-4 h-4 text-[#2563EB]" />
        <h2 className="text-[15px] font-bold text-[#F1F5F9]">
          Add Prompt Template
        </h2>
      </div>

      <div className="space-y-1.5">
        <label className="block text-[13px] font-medium text-[#CBD5E1]">Title</label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. SaaS Changelog Email"
          className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
        />
      </div>

      <div className="space-y-1.5">
        <label className="block text-[13px] font-medium text-[#CBD5E1]">Category</label>
        <select
          value={category}
          onChange={(e) =>
            setCategory(e.target.value as PromptTemplate['category'])
          }
          className="w-full min-h-[48px] rounded-xl bg-[#090C10] border border-[#232C3B] px-3 text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
        >
          {CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <label className="block text-[13px] font-medium text-[#CBD5E1]">
          Prompt Text
        </label>
        <textarea
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
          rows={5}
          placeholder="Write reusable prompt instructions..."
          className="w-full rounded-xl bg-[#090C10] border border-[#232C3B] p-3 text-[14px] text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
        />
      </div>

      <button
        type="submit"
        disabled={!title.trim() || !promptText.trim()}
        className="w-full min-h-[48px] min-[600px]:min-h-[44px] flex items-center justify-center gap-1.5 px-4 rounded-xl bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-50 text-[14px] font-bold text-white"
      >
        <Plus className="w-4 h-4" />
        Save Template
      </button>
    </form>
  );

  const catalogContent = (
    <>
      <div className="px-3 min-[600px]:px-4 py-3 border-b border-[#232C3B] flex items-center gap-1.5 overflow-x-auto">
        {['All', ...CATEGORIES].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilterCategory(cat)}
            className={`min-h-[38px] px-3 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
              filterCategory === cat
                ? 'bg-[#2563EB] text-white'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="divide-y divide-[#232C3B]">
        {visible.map((tpl) => (
          <div
            key={tpl.id}
            className={`${isPhone ? 'p-3' : 'p-4'} flex flex-col min-[600px]:flex-row min-[600px]:items-center justify-between gap-3`}
          >
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14px] font-semibold text-[#F1F5F9]">
                  {tpl.title}
                </h3>
                <span className="text-[12px] font-mono text-[#64748B]">
                  · {tpl.category}
                </span>
              </div>
              <p className="text-[13px] text-[#CBD5E1] leading-relaxed">
                {tpl.promptText}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onUseInCampaign(tpl.promptText)}
                className="min-h-[44px] min-[600px]:min-h-[36px] flex-1 min-[600px]:flex-initial flex items-center justify-center gap-1.5 px-3 rounded-lg bg-[#2563EB] hover:bg-[#3B82F6] text-xs font-semibold text-white whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Use in Campaign
              </button>
              <button
                type="button"
                onClick={() => onUseInChat(tpl.promptText)}
                className="min-h-[44px] min-[600px]:min-h-[36px] flex-1 min-[600px]:flex-initial px-3 rounded-lg border border-[#232C3B] bg-[#090C10] hover:border-[#334155] text-xs text-[#E2E8F0] whitespace-nowrap"
              >
                Copy for Chat
              </button>
              <button
                type="button"
                onClick={() => handleDelete(tpl.id)}
                className="min-w-[44px] min-h-[44px] min-[600px]:min-w-[36px] min-[600px]:min-h-[36px] flex items-center justify-center text-[#64748B] hover:text-[#DC2626]"
                title="Delete template"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );

  // < 1024px: Single unified card with Catalog | Add Template tabs (never stack cards)
  if (!isDesktop) {
    return (
      <div className="bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        <div className="px-3 py-2.5 border-b border-[#232C3B]">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#090C10] rounded-xl">
            <button
              type="button"
              onClick={() => setCompactTab('catalog')}
              className={`min-h-[40px] text-[13px] font-semibold rounded-lg tabular-nums ${
                compactTab === 'catalog'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8]'
              }`}
            >
              Catalog ({prompts.length})
            </button>
            <button
              type="button"
              onClick={() => setCompactTab('add')}
              className={`min-h-[40px] text-[13px] font-semibold rounded-lg ${
                compactTab === 'add'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#94A3B8]'
              }`}
            >
              Add Template
            </button>
          </div>
        </div>
        {compactTab === 'catalog' ? catalogContent : addForm}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-12 gap-5 items-start">
      <div className="col-span-4 bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        {addForm}
      </div>
      <div className="col-span-8 bg-[#11161F] border border-[#232C3B] rounded-2xl overflow-hidden">
        {catalogContent}
      </div>
    </div>
  );
};
