import React, { useState } from 'react';
import {
  Bot,
  Brain,
  Code2,
  FileSearch,
  FileText,
  LogOut,
  MessageSquarePlus,
  Moon,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import type { Conversation, UserProfile } from '../types/bouni';

export type NavSection =
  | 'workspace'
  | 'analyze'
  | 'knowledge'
  | 'memory'
  | 'agents'
  | 'embed'
  | 'settings';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (conversationId: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (conversationId: string) => void;
  profile: UserProfile | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  profile,
  theme,
  onToggleTheme,
  onLogout,
  mobileOpen,
  onCloseMobile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredConversations = conversations.filter((c) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      c.title.toLowerCase().includes(q) ||
      (c.lastMessagePreview || '').toLowerCase().includes(q)
    );
  });

  const navItems: Array<{ id: NavSection; label: string; icon: React.ReactNode }> = [
    { id: 'workspace', label: 'Conversation', icon: <MessageSquarePlus className="w-4 h-4" /> },
    { id: 'analyze', label: 'Analyze Files', icon: <FileSearch className="w-4 h-4" /> },
    { id: 'knowledge', label: 'Knowledge Base', icon: <FileText className="w-4 h-4" /> },
    { id: 'memory', label: 'Memory Brain', icon: <Brain className="w-4 h-4" /> },
    { id: 'agents', label: 'Agents & Tasks', icon: <Bot className="w-4 h-4" /> },
    { id: 'embed', label: 'Embed Studio', icon: <Code2 className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  const content = (
    <aside className="w-[264px] h-full flex flex-col bg-white dark:bg-[#0D0F16] border-r border-slate-200 dark:border-slate-800/80 text-slate-800 dark:text-slate-200 shrink-0">
      {/* Header */}
      <div className="px-4 py-3 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D0F16]">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/assets/aistudio/ChatGPT_Image_Aug_22__2026__10_16_56_AM_66c079ad.png"
            alt="Bouni Call"
            referrerPolicy="no-referrer"
            className="h-10 w-auto object-contain rounded-lg bg-white px-1 py-0.5 shrink-0"
          />
          <span className="font-display font-medium text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            Call
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary CTA + Search */}
      <div className="p-3 space-y-2.5">
        <button
          type="button"
          onClick={() => {
            onNewConversation();
            onSelectSection('workspace');
            onCloseMobile();
          }}
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <MessageSquarePlus className="w-4 h-4" />
          <span>New Conversation</span>
        </button>

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversations..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Core Navigation */}
      <nav className="px-2 space-y-0.5 border-b border-slate-200 dark:border-slate-800/80 pb-3">
        {navItems.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-slate-200/80 dark:bg-slate-800/90 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/40 dark:hover:bg-slate-800/40 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Conversation History */}
      <div className="flex-1 overflow-y-auto px-2 py-3">
        <div className="px-2 pb-2 text-xs font-medium text-slate-500 dark:text-slate-400">
          Recent History
        </div>
        {filteredConversations.length === 0 ? (
          <p className="px-2 py-3 text-xs text-slate-400 dark:text-slate-500">
            {searchQuery ? 'No matching conversations.' : 'Start speaking or typing to create history.'}
          </p>
        ) : (
          <ul className="space-y-1">
            {filteredConversations.map((conv) => {
              const isSelected =
                activeSection === 'workspace' && activeConversationId === conv.conversationId;
              return (
                <li key={conv.conversationId} className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectConversation(conv.conversationId);
                      onSelectSection('workspace');
                      onCloseMobile();
                    }}
                    className={`flex-1 text-left px-2.5 py-2 rounded-lg text-xs transition-colors truncate cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600/10 text-blue-600 dark:text-blue-400 font-medium'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/40 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {conv.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteConversation(conv.conversationId)}
                    aria-label={`Delete ${conv.title}`}
                    className="opacity-0 group-hover:opacity-100 p-1.5 rounded text-slate-400 hover:text-red-500 transition-opacity cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Bottom Install App + Profile + Theme */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800/80 space-y-2.5">
        <PWAInstallButton variant="sidebar" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {profile?.profileImage ? (
              <img
                src={profile.profileImage}
                alt={profile.name}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-blue-600/20 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs font-semibold shrink-0">
                {(profile?.name || 'B').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                {profile?.name || 'Bouni User'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {profile?.email || ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle dark or light mode"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              className="p-2 rounded-lg text-slate-500 hover:text-red-500 dark:text-slate-400 dark:hover:text-red-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-full">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={onCloseMobile} />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
