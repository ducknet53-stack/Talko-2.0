import React from 'react';
import { MessageCircle, UserSearch } from 'lucide-react';
import type { ActiveTab } from '../types/talko';

interface NavigationProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  hideMobileBar?: boolean;
}

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'chats', label: 'Sohbetler', Icon: MessageCircle },
  { id: 'users', label: 'Kullanıcılar', Icon: UserSearch },
];

export const SidebarTabSwitcher: React.FC<NavigationProps> = React.memo(
  ({ activeTab, onTabChange }) => {
    return (
      <nav
        aria-label="Ana bölümler"
        className="hidden md:grid grid-cols-2 gap-1 p-1.5 mx-4 mt-3 rounded-xl bg-gray-100 dark:bg-gray-800/80 shrink-0"
      >
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0066FF] ${
                isActive
                  ? 'bg-white dark:bg-gray-900 text-[#0066FF] dark:text-blue-400 shadow-2xs'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100'
              }`}
            >
              <Icon
                className="w-4 h-4 shrink-0"
                strokeWidth={isActive ? 2.2 : 1.85}
              />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    );
  }
);

SidebarTabSwitcher.displayName = 'SidebarTabSwitcher';

export const MobileBottomNav: React.FC<NavigationProps> = React.memo(
  ({ activeTab, onTabChange, hideMobileBar = false }) => {
    if (hideMobileBar) {
      return null;
    }

    return (
      <nav
        aria-label="Alt navigasyon"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md border-t border-gray-200 dark:border-gray-800 pb-[env(safe-area-inset-bottom)] transition-colors"
      >
        <div className="grid grid-cols-2 h-14 max-w-md mx-auto">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#0066FF] cursor-pointer ${
                  isActive
                    ? 'text-[#0066FF] dark:text-blue-400'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute top-0 w-10 h-0.5 rounded-b-full bg-[#0066FF] dark:bg-blue-400"
                    aria-hidden="true"
                  />
                )}
                <Icon
                  className="w-5 h-5 shrink-0"
                  strokeWidth={isActive ? 2.25 : 1.8}
                />
                <span
                  className={`text-[11px] leading-tight whitespace-nowrap ${
                    isActive ? 'font-semibold' : 'font-medium'
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }
);

MobileBottomNav.displayName = 'MobileBottomNav';
