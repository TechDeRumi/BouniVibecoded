import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Brain,
  Code2,
  FileSearch,
  FileText,
  Grip,
  MessageSquare,
  Settings,
} from 'lucide-react';
import type { NavSection } from './Sidebar';

interface BouniAppLauncherProps {
  activeSection?: NavSection;
  onSelectSection: (section: NavSection) => void;
}

const APPS: Array<{
  id: NavSection;
  label: string;
  icon: React.ReactNode;
  tintClass: string;
}> = [
  {
    id: 'workspace',
    label: 'Chat',
    icon: <MessageSquare className="w-5 h-5" />,
    tintClass: 'bg-[#e8f0fe] text-[#1a73e8] dark:bg-[#1a73e8]/20 dark:text-[#8ab4f8]',
  },
  {
    id: 'analyze',
    label: 'Files',
    icon: <FileSearch className="w-5 h-5" />,
    tintClass: 'bg-[#fce8e6] text-[#ea4335] dark:bg-[#ea4335]/20 dark:text-[#f28b82]',
  },
  {
    id: 'knowledge',
    label: 'Knowledge',
    icon: <FileText className="w-5 h-5" />,
    tintClass: 'bg-[#fef7e0] text-[#b06000] dark:bg-[#fbbc04]/20 dark:text-[#fdd663]',
  },
  {
    id: 'memory',
    label: 'Memory',
    icon: <Brain className="w-5 h-5" />,
    tintClass: 'bg-[#e6f4ea] text-[#188038] dark:bg-[#34a853]/20 dark:text-[#81c995]',
  },
  {
    id: 'agents',
    label: 'Agents',
    icon: <Bot className="w-5 h-5" />,
    tintClass: 'bg-[#e8f0fe] text-[#1967d2] dark:bg-[#4285f4]/20 dark:text-[#8ab4f8]',
  },
  {
    id: 'embed',
    label: 'Embed',
    icon: <Code2 className="w-5 h-5" />,
    tintClass: 'bg-[#f1f3f4] text-[#3c4043] dark:bg-[#5f6368]/30 dark:text-[#e8eaed]',
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: <Settings className="w-5 h-5" />,
    tintClass: 'bg-[#f1f3f4] text-[#5f6368] dark:bg-[#5f6368]/30 dark:text-[#bdc1c6]',
  },
];

export const BouniAppLauncher: React.FC<BouniAppLauncherProps> = ({
  activeSection,
  onSelectSection,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Bouni apps"
        aria-expanded={open}
        className="w-10 h-10 rounded-full flex items-center justify-center text-[#5f6368] dark:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#303134] transition-colors cursor-pointer"
      >
        <Grip className="w-5 h-5" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Bouni workspace apps"
          className="absolute right-0 mt-2 w-[300px] rounded-3xl bg-[#e9eef6] dark:bg-[#28292c] p-2.5 shadow-[0_8px_28px_rgba(32,33,36,0.18)] border border-[#dadce0]/70 dark:border-[#3c4043] z-50"
        >
          <div className="rounded-2xl bg-white dark:bg-[#202124] p-3 grid grid-cols-3 gap-1.5">
            {APPS.map((app) => {
              const isActive = activeSection === app.id;
              return (
                <button
                  key={app.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onSelectSection(app.id);
                    setOpen(false);
                  }}
                  className={`flex flex-col items-center justify-center gap-2 py-3 px-2 rounded-2xl transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#e8f0fe] dark:bg-[#303134]'
                      : 'hover:bg-[#f1f3f4] dark:hover:bg-[#303134]/70'
                  }`}
                >
                  <span
                    className={`w-11 h-11 rounded-full flex items-center justify-center ${app.tintClass}`}
                  >
                    {app.icon}
                  </span>
                  <span className="text-[12px] font-medium text-[#3c4043] dark:text-[#e8eaed] whitespace-nowrap">
                    {app.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
