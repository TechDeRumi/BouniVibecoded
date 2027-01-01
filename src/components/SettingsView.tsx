import React from 'react';
import { PWAInstallButton } from './PWAInstallButton';
import { firebaseConfig } from '../firebase';
import type { SupportedLanguage, ThinkingDepth, UserPreferences, UserProfile } from '../types/bouni';

interface SettingsViewProps {
  profile: UserProfile | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onUpdatePreferences: (partial: Partial<UserPreferences>) => Promise<void>;
}

const VOICE_OPTIONS = ['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir'];

export const SettingsView: React.FC<SettingsViewProps> = ({
  profile,
  theme,
  onToggleTheme,
  onUpdatePreferences,
}) => {
  const prefs = profile?.preferences;

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-white dark:bg-[#090A0F]">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-6">
          <h1 className="text-2xl font-semibold font-display text-slate-900 dark:text-white">
            Settings & Account
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Configure your voice persona, multilingual preferences, reasoning depth, and appearance.
          </p>
        </div>

        {/* Account Summary */}
        <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              {profile?.name || 'Bouni User'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {profile?.email} · Plan: {profile?.subscriptionPlan || 'free'}
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Theme: {theme === 'dark' ? 'Dark' : 'Light'}
          </button>
        </section>

        {/* Install on Mobile, Laptop & Desktop OS */}
        <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Install Bouni App (Mobile, Laptop &amp; Desktop)
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Run Bouni Call in its own standalone window on Android, iPhone, iPad, Windows, macOS, Linux, and ChromeOS.
              </div>
            </div>
            <PWAInstallButton variant="settings" />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-2 border-t border-slate-100 dark:border-slate-800">
            Web apps cannot embed inside an operating system kernel directly, but installing Bouni Call puts it on your Dock, Taskbar, or Home Screen. For system-wide hotkeys, menu-bar / tray access, or an always-on-top floating window on Windows/macOS/Linux, package this web app with <strong>Tauri</strong> or <strong>Electron</strong> pointing at your live backend URL.
          </p>
        </section>

        {/* Google Cloud & Firebase Connection */}
        <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] space-y-3">
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            Google Cloud & Firebase Project
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Google Cloud Project ID</div>
              <div className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 break-all">
                {firebaseConfig.projectId}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Firestore Database</div>
              <div className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 break-all">
                {firebaseConfig.firestoreDatabaseId}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Authentication Domain</div>
              <div className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 break-all">
                {firebaseConfig.authDomain}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Storage Bucket</div>
              <div className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 break-all">
                {firebaseConfig.storageBucket}
              </div>
            </div>
          </div>
        </section>

        {/* Preferences */}
        <section className="space-y-4">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-white">
                Bouni Voice Persona
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Voice used for Gemini Live real-time calls and audio playback
              </div>
            </div>
            <select
              value={prefs?.voiceName || 'Zephyr'}
              onChange={(e) => void onUpdatePreferences({ voiceName: e.target.value })}
              className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-white">
                Default Conversation Language
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Supports English, Urdu, Pashto, and Hindko
              </div>
            </div>
            <select
              value={prefs?.language || 'en'}
              onChange={(e) =>
                void onUpdatePreferences({ language: e.target.value as SupportedLanguage })
              }
              className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
            >
              <option value="en">English</option>
              <option value="ur">Urdu (اردو)</option>
              <option value="ps">Pashto (پښتو)</option>
              <option value="hno">Hindko (ہندکو)</option>
            </select>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-white">
                Default Reasoning Depth
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Balance between ultra-low voice latency and deep multi-step planning
              </div>
            </div>
            <select
              value={prefs?.thinkingLevel || 'HIGH'}
              onChange={(e) =>
                void onUpdatePreferences({ thinkingLevel: e.target.value as ThinkingDepth })
              }
              className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
            >
              <option value="LOW">Fast (Low Latency)</option>
              <option value="MEDIUM">Balanced</option>
              <option value="HIGH">Deep Reasoning</option>
            </select>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-white">
                Proactive Next-Step Suggestions
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Allow Bouni to suggest helpful next steps without executing unsolicited actions
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void onUpdatePreferences({
                  proactiveSuggestions: !(prefs?.proactiveSuggestions ?? true),
                })
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                prefs?.proactiveSuggestions !== false
                  ? 'border-blue-600 bg-blue-600/15 text-blue-600 dark:text-blue-400'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500'
              }`}
            >
              {prefs?.proactiveSuggestions !== false ? 'Enabled' : 'Off'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
