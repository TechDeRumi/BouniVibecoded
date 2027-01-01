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
    <aside className="w-[272px] h-full flex flex-col bg-white dark:bg-[#202124] border-r border-[#dadce0] dark:border-[#3c4043] text-[#202124] dark:text-[#e8eaed] shrink-0">
      {/* Header */}
      <div className="px-4 py-3 flex items-center justify-between border-b border-[#dadce0] dark:border-[#3c4043] bg-white dark:bg-[#202124]">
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
          className="p-1.5 rounded-full text-[#5f6368] hover:text-[#202124] hover:bg-[#f1f3f4] dark:text-[#9aa0a6] dark:hover:text-[#e8eaed] dark:hover:bg-[#303134] cursor-pointer"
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
          className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-full bg-[#1a73e8] hover:bg-[#1765cc] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <MessageSquarePlus className="w-4 h-4" />
          <span>New Conversation</span>
        </button>

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#9aa0a6]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search conversations..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-full bg-[#f1f3f4] dark:bg-[#303134] border border-transparent focus:bg-white dark:focus:bg-[#202124] focus:border-[#dadce0] dark:focus:border-[#5f6368] text-[#202124] dark:text-[#e8eaed] placeholder:text-[#70757a] dark:placeholder:text-[#9aa0a6] focus:outline-none"
          />
        </div>
      </div>

      {/* Core Navigation */}
      <nav className="px-2 space-y-0.5 border-b border-[#dadce0] dark:border-[#3c4043] pb-3">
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
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#e8f0fe] dark:bg-[#1a73e8]/20 text-[#1967d2] dark:text-[#8ab4f8]'
                  : 'text-[#3c4043] dark:text-[#bdc1c6] hover:bg-[#f1f3f4] dark:hover:bg-[#303134] hover:text-[#202124] dark:hover:text-[#e8eaed]'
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
        <div className="px-2 pb-2 text-xs font-medium text-[#70757a] dark:text-[#9aa0a6]">
          Recent History
        </div>
        {filteredConversations.length === 0 ? (
          <p className="px-2 py-3 text-xs text-[#70757a] dark:text-[#9aa0a6]">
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
                    className={`flex-1 text-left px-2.5 py-2 rounded-full text-xs transition-colors truncate cursor-pointer ${
                      isSelected
                        ? 'bg-[#e8f0fe] dark:bg-[#1a73e8]/20 text-[#1967d2] dark:text-[#8ab4f8] font-medium'
                        : 'text-[#3c4043] dark:text-[#bdc1c6] hover:bg-[#f1f3f4] dark:hover:bg-[#303134] hover:text-[#202124] dark:hover:text-[#e8eaed]'
                    }`}
                  >
                    {conv.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteConversation(conv.conversationId)}
                    aria-label={`Delete ${conv.title}`}
                    className="opacity-0 group-hover:opacity-100 p-1.5 rounded-full text-[#70757a] hover:text-[#ea4335] transition-opacity cursor-pointer"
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
      <div className="p-3 border-t border-[#dadce0] dark:border-[#3c4043] space-y-2.5">
        <PWAInstallButton variant="sidebar" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {profile?.profileImage ? (
              <img
                src={profile.profileImage}
                alt={profile.name}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-[#dadce0] dark:border-[#5f6368] shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-[#e8f0fe] text-[#1a73e8] dark:bg-[#1a73e8]/20 dark:text-[#8ab4f8] flex items-center justify-center text-xs font-semibold shrink-0">
                {(profile?.name || 'B').charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#202124] dark:text-[#e8eaed] truncate">
                {profile?.name || 'Bouni User'}
              </div>
              <div className="text-[11px] text-[#70757a] dark:text-[#9aa0a6] truncate">
                {profile?.email || ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle dark or light mode"
              className="p-2 rounded-full text-[#5f6368] hover:text-[#202124] dark:text-[#9aa0a6] dark:hover:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#303134] transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              className="p-2 rounded-full text-[#5f6368] hover:text-[#ea4335] dark:text-[#9aa0a6] dark:hover:text-[#f28b82] hover:bg-[#f1f3f4] dark:hover:bg-[#303134] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );

  if (!mobileOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="fixed inset-0 bg-black/35 backdrop-blur-[1px]" onClick={onCloseMobile} />
      <div className="relative z-10 h-full shadow-[0_8px_32px_rgba(32,33,36,0.22)]">{content}</div>
    </div>
  );
};
