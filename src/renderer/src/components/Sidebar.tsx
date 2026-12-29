import React, { useEffect, useState } from 'react';
import { useNavigation } from '../context/NavigationContext';
import { useQueue } from '../context/QueueContext';
import { RouteId } from '../types/routes';
import {
  HomeIcon,
  YouTubeIcon,
  InstagramIcon,
  FacebookIcon,
  QueueIcon,
  HistoryIcon,
  SettingsIcon
} from './Icons';
import youcutLogo from '../assets/youcut-icon.png';
import { StatusPill } from './Badge';

export const Sidebar: React.FC = () => {
  const { currentRoute, navigate, status } = useNavigation();
  const { allUnfinishedCount } = useQueue();
  const [hasAppUpdate, setHasAppUpdate] = useState(false);

  useEffect(() => {
    const sync = (st: any) => {
      const ytStatus = st?.tools?.youcut?.status;
      setHasAppUpdate(
        ytStatus === 'available' ||
          ytStatus === 'downloading' ||
          ytStatus === 'waitingForIdle' ||
          ytStatus === 'installing'
      );
    };
    window.api?.getUpdatesState?.().then(sync).catch(() => {});
    const unsub = window.api?.onUpdatesState?.(sync);
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, []);

  interface NavItem {
    id: RouteId;
    label: string;
    icon: React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>;
    badge?: number;
    dot?: boolean;
  }

  const primaryItems: NavItem[] = [
    { id: 'home', label: 'Home', icon: HomeIcon }
  ];

  const platformItems: NavItem[] = [
    { id: 'youtube', label: 'YouTube', icon: YouTubeIcon },
    { id: 'instagram', label: 'Instagram', icon: InstagramIcon },
    { id: 'facebook', label: 'Facebook', icon: FacebookIcon }
  ];

  const secondaryItems: NavItem[] = [
    { id: 'queue', label: 'Queue', icon: QueueIcon, badge: allUnfinishedCount },
    { id: 'history', label: 'History', icon: HistoryIcon },
    { id: 'settings', label: 'Settings', icon: SettingsIcon, dot: hasAppUpdate }
  ];

  const renderNavButton = (item: NavItem) => {
    const isActive = currentRoute === item.id;
    const Icon = item.icon;

    return (
      <button
        key={item.id}
        type="button"
        data-route={item.id}
        onClick={() => navigate(item.id)}
        className={`w-full flex items-center gap-3 h-11 px-3.5 rounded-[12px] text-sm text-left transition-all select-none ${
          isActive
            ? 'border border-border-strong bg-surface text-foreground font-semibold shadow-sm'
            : 'border border-transparent bg-transparent text-foreground-muted font-medium hover:text-foreground hover:bg-card'
        }`}
      >
        <Icon
          size={18}
          className={isActive ? 'text-accent' : 'currentColor'}
          strokeWidth={isActive ? 2.4 : 2}
        />
        <span className="flex-1 truncate">{item.label}</span>
        {typeof item.badge === 'number' && item.badge > 0 && (
          <span className="px-2 py-0.5 rounded-full bg-accent text-[#1A0805] text-[11px] font-bold">
            {item.badge}
          </span>
        )}
        {item.dot && (
          <span
            data-testid="sidebar-update-dot"
            className="w-2.5 h-2.5 rounded-full bg-status-danger ring-2 ring-sidebar flex-none"
            title="Update available — open Settings to install"
            aria-label="Update available"
          />
        )}
      </button>
    );
  };

  return (
    <aside className="w-[195px] xl:w-[216px] flex-none box-border p-5 xl:p-6 px-3.5 xl:px-4 bg-sidebar border-r border-border-subtle flex flex-col gap-5 select-none h-full transition-[width] duration-150">
      {/* Brand Header */}
      <div
        className="flex items-center gap-3 px-2 mb-2 cursor-pointer active:scale-95 transition-transform"
        onClick={() => navigate('home')}
      >
        <img
          src={youcutLogo}
          alt="YouCut"
          className="w-9 h-9 object-contain select-none flex-none"
          draggable={false}
        />
        <div className="font-display font-bold text-xl tracking-tight text-foreground">
          YouCut
        </div>
      </div>

      {/* Navigation List */}
      <nav className="flex flex-col gap-1 flex-1">
        {primaryItems.map(renderNavButton)}

        <div className="px-3.5 pt-4 pb-1.5 text-[11px] font-semibold tracking-wider text-foreground-muted select-none">
          PLATFORMS
        </div>
        {platformItems.map(renderNavButton)}

        <div className="h-[1px] bg-border-subtle my-3" />

        {secondaryItems.map(renderNavButton)}
      </nav>

      {/* Status Pill Bottom Left */}
      <div className="mt-auto pt-2">
        <StatusPill state={status.state} text={status.text} count={status.count} />
      </div>
    </aside>
  );
};
