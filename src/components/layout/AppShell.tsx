import React, { useEffect, useState } from 'react';
import {
  Bell,
  CalendarCheck2,
  CalendarDays,
  ChevronDown,
  DollarSign,
  Inbox,
  Kanban,
  LayoutGrid,
  LogOut,
  Search,
  Settings,
  Users,
} from 'lucide-react';
import type { ActivityEvent, Lead, UserProfile } from '../../types/roark';
import { roarkApi } from '../../lib/api';
import { cn } from '../../utils/cn';
import { formatCurrency } from '../../utils/metrics';
import { ProfileAvatar, RoarkMark } from '../ui/RoarkBrand';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../ui/primitives';

import type { SettingsSection } from '../../pages/SettingsPage';

export type NavPage =
  | 'Overview'
  | 'Clients'
  | 'Pipeline'
  | 'Bookings'
  | 'Unibox'
  | 'Calendar'
  | 'Revenue'
  | 'Settings';

interface NavItem {
  id: NavPage;
  label: string;
  group: 'operations' | 'control';
  shortcut: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  badge?: number;
}

interface AppShellProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  onNavigateSettingsSection?: (section: SettingsSection) => void;
  profile: UserProfile;
  activities: ActivityEvent[];
  leads: Lead[];
  unreadThreadCount: number;
  children: React.ReactNode;
  onSelectLeadFromSearch?: (lead: Lead) => void;
  onSignOut?: () => void;
}

export function AppShell({
  activePage,
  onNavigate,
  onNavigateSettingsSection,
  profile,
  activities,
  leads,
  unreadThreadCount,
  children,
  onSelectLeadFromSearch,
  onSignOut,
}: AppShellProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [semanticRankIds, setSemanticRankIds] = useState<string[]>([]);
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollContainerRef.current?.scrollTo({ top: 0 });
  }, [activePage]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!searchOpen || q.length < 2) {
      setSemanticRankIds([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      roarkApi
        .semanticSearchLeads(q, 6)
        .then((res) => {
          if (active) {
            setSemanticRankIds(res.matches.map((m) => m.leadId));
          }
        })
        .catch(() => {
          if (active) setSemanticRankIds([]);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchOpen, searchQuery]);

  const navItems: NavItem[] = [
    { id: 'Overview', label: 'Overview', group: 'operations', shortcut: '1', icon: LayoutGrid },
    { id: 'Clients', label: 'Clients', group: 'operations', shortcut: '2', icon: Users },
    { id: 'Pipeline', label: 'Pipeline', group: 'operations', shortcut: '3', icon: Kanban },
    { id: 'Bookings', label: 'Bookings', group: 'operations', shortcut: '4', icon: CalendarCheck2 },
    {
      id: 'Unibox',
      label: 'Unibox',
      group: 'operations',
      shortcut: '5',
      icon: Inbox,
      badge: unreadThreadCount,
    },
    { id: 'Calendar', label: 'Calendar', group: 'operations', shortcut: '6', icon: CalendarDays },
    { id: 'Revenue', label: 'Revenue', group: 'control', shortcut: '7', icon: DollarSign },
    { id: 'Settings', label: 'Settings', group: 'control', shortcut: '8', icon: Settings },
  ];

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      const idx = Number(e.key) - 1;
      if (Number.isInteger(idx) && idx >= 0 && idx < navItems.length) {
        const match = navItems[idx];
        if (match) {
          onNavigate(match.id);
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onNavigate]);

  const operationsItems = navItems.filter((item) => item.group === 'operations');
  const controlItems = navItems.filter((item) => item.group === 'control');

  const matchingLeads = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const textMatches = leads.filter((lead) => {
      if (!q) return true;
      return (
        lead.name.toLowerCase().includes(q) ||
        lead.city.toLowerCase().includes(q) ||
        lead.address.toLowerCase().includes(q) ||
        lead.roofSummary.toLowerCase().includes(q) ||
        lead.insuranceCarrier.toLowerCase().includes(q)
      );
    });
    if (semanticRankIds.length === 0) {
      return textMatches.slice(0, 6);
    }
    const merged: Lead[] = [];
    const seen = new Set<string>();
    for (const id of semanticRankIds) {
      const match = leads.find((l) => l.id === id);
      if (match && !seen.has(match.id)) {
        seen.add(match.id);
        merged.push(match);
      }
    }
    for (const lead of textMatches) {
      if (!seen.has(lead.id)) {
        seen.add(lead.id);
        merged.push(lead);
      }
    }
    return merged.slice(0, 6);
  }, [leads, searchQuery, semanticRankIds]);

  return (
    <TooltipProvider delayDuration={120}>
      <div className="min-h-screen md:h-dvh md:overflow-hidden w-full bg-gradient-to-b from-[#131519] via-[#101216] to-[#0D0E12] p-2 md:p-3 flex flex-col md:flex-row gap-2 md:gap-3">
        {/* Precision-Machined Obsidian Icon Rail */}
        <aside
          aria-label="Primary sidebar navigation"
          className="relative hidden md:flex md:h-full w-[76px] shrink-0 flex-col items-center justify-between py-4 select-none"
        >
          {/* Subtle atmospheric crest glow behind RoarkMark */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 h-24 w-24 rounded-full bg-[#F5F0E1]/[0.07] blur-2xl"
          />

          <div className="relative flex flex-col items-center gap-6 w-full">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onNavigate('Overview')}
                  aria-label="Roark Overview"
                  className="cursor-pointer transition-transform duration-150 hover:scale-[1.04] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-[15px]"
                >
                  <RoarkMark />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" className="flex items-center gap-2">
                <span>{profile.companyName || 'Roark Workspace'}</span>
              </TooltipContent>
            </Tooltip>

            <nav className="flex flex-col items-center gap-2 w-full px-3" aria-label="Workspace pages">
              <div className="flex flex-col items-center gap-1.5 w-full">
                {operationsItems.map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  return (
                    <Tooltip key={item.id}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => onNavigate(item.id)}
                          aria-label={item.label}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'group relative flex h-11 w-11 items-center justify-center rounded-[15px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 roark-nav-btn',
                            active
                              ? 'roark-nav-btn-active text-white'
                              : 'text-[#828896] hover:text-white',
                          )}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute -left-[10px] top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-full bg-gradient-to-b from-[#FAF6EA] via-[#F5F0E1] to-[#D9CEB0] shadow-[0_0_12px_rgba(245,240,225,0.75)]"
                            />
                          )}
                          <Icon
                            className={cn(
                              'h-[19px] w-[19px] transition-transform duration-150 group-hover:scale-[1.06]',
                              active ? 'drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]' : '',
                            )}
                            strokeWidth={active ? 2.1 : 1.75}
                          />
                          {item.badge && item.badge > 0 ? (
                            <span
                              aria-hidden="true"
                              className="absolute -top-1 -right-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-[6px] bg-gradient-to-b from-[#60A5FA] to-[#2563EB] px-1 font-mono text-[9.5px] font-bold leading-none text-white ring-2 ring-[#101216] shadow-[0_3px_8px_rgba(37,99,235,0.5)] tabular-nums"
                            >
                              {item.badge}
                            </span>
                          ) : null}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="flex items-center gap-2.5">
                        <span>{item.label}</span>
                        <kbd className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-[5px] border border-white/15 bg-white/8 px-1 font-mono text-[10px] text-[#A1A7B4]">
                          {item.shortcut}
                        </kbd>
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>

              <div className="roark-rail-divider my-1.5" aria-hidden="true" />

              <div className="flex flex-col items-center gap-1.5 w-full">
                {controlItems.map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  return (
                    <Tooltip key={item.id}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => onNavigate(item.id)}
                          aria-label={item.label}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'group relative flex h-11 w-11 items-center justify-center rounded-[15px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 roark-nav-btn',
                            active
                              ? 'roark-nav-btn-active text-white'
                              : 'text-[#828896] hover:text-white',
                          )}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute -left-[10px] top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-full bg-gradient-to-b from-[#FAF6EA] via-[#F5F0E1] to-[#D9CEB0] shadow-[0_0_12px_rgba(245,240,225,0.75)]"
                            />
                          )}
                          <Icon
                            className={cn(
                              'h-[19px] w-[19px] transition-transform duration-150 group-hover:scale-[1.06]',
                              active ? 'drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]' : '',
                            )}
                            strokeWidth={active ? 2.1 : 1.75}
                          />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="flex items-center gap-2.5">
                        <span>{item.label}</span>
                        <kbd className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-[5px] border border-white/15 bg-white/8 px-1 font-mono text-[10px] text-[#A1A7B4]">
                          {item.shortcut}
                        </kbd>
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </nav>
          </div>

          <div className="relative flex flex-col items-center gap-2.5 w-full">
            <div className="roark-rail-divider" aria-hidden="true" />
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() =>
                    onSignOut
                      ? onSignOut()
                      : onNavigateSettingsSection
                        ? onNavigateSettingsSection('billing')
                        : onNavigate('Settings')
                  }
                  aria-label="Sign out"
                  className="group flex h-11 w-11 items-center justify-center rounded-[15px] text-[#828896] hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 roark-nav-btn"
                >
                  <LogOut
                    className="h-[18px] w-[18px] transition-transform duration-150 group-hover:translate-x-0.5"
                    strokeWidth={1.75}
                  />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">Sign out</TooltipContent>
            </Tooltip>
          </div>
        </aside>

        {/* Mobile Top Navigation Strip */}
        <div className="flex md:hidden items-center justify-between gap-3 px-2 py-1.5 text-white">
          <button
            type="button"
            onClick={() => onNavigate('Overview')}
            aria-label="Roark Overview"
            className="shrink-0"
          >
            <RoarkMark className="h-9 w-9 rounded-xl" />
          </button>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-label={item.label}
                  className={cn(
                    'relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl roark-nav-btn',
                    active ? 'roark-nav-btn-active text-white' : 'text-[#8C919D]',
                  )}
                >
                  <Icon className="h-4 w-4" strokeWidth={active ? 2.1 : 1.75} />
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-[5px] bg-[#3B82F6] px-1 font-mono text-[9px] font-bold text-white ring-2 ring-[#101216]">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Rounded White Workspace Canvas */}
        <main className="flex-1 min-w-0 md:h-full rounded-[26px] md:rounded-[32px] roark-canvas-shell flex flex-col overflow-hidden">
          <div
            ref={scrollContainerRef}
            className="flex-1 min-h-0 overflow-x-hidden md:overflow-y-auto roark-scroll px-4 py-5 sm:px-7 sm:py-6 md:px-9 md:py-7 flex flex-col"
          >
            {/* Top Header Bar */}
            <header className="flex items-center justify-between gap-4 pb-6 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <h1 className="font-display text-[24px] sm:text-[28px] font-bold tracking-[-0.03em] text-[#111318] truncate">
                {activePage}
              </h1>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {/* Command Search Button (Cmd+K) */}
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search leads and jobs"
                className="flex h-10 items-center gap-2.5 rounded-full roark-glass px-3 sm:px-3.5 text-[#475569] transition-all hover:bg-white hover:text-[#111318] cursor-pointer"
              >
                <Search className="h-4 w-4 shrink-0" />
                <span className="hidden md:inline text-xs font-medium text-[#64748B]">
                  Search
                </span>
                <kbd className="hidden md:inline-flex items-center rounded-md border border-[#E2E8F0]/90 bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#64748B]">
                  ⌘K
                </kbd>
              </button>

              {/* Notifications Popover */}
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="Recent AI activity alerts"
                    className="relative flex h-10 w-10 items-center justify-center rounded-full roark-glass text-[#475569] transition-all hover:bg-white hover:text-[#111318] cursor-pointer"
                  >
                    <Bell className="h-4 w-4" />
                    <span className="absolute right-2.5 top-2.5 h-1.5 w-1.5 rounded-full bg-[#3B82F6]" />
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-88 p-4">
                  <div className="flex items-center justify-between pb-3 border-b border-[#F1F3F7]">
                    <span className="font-display text-sm font-semibold text-[#111318]">
                      AI Dispatch Alerts
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate('Pipeline')}
                      className="text-xs font-medium text-[#3B82F6] hover:underline cursor-pointer"
                    >
                      Open Pipeline
                    </button>
                  </div>
                  <div className="mt-3 space-y-3 max-h-72 overflow-y-auto roark-scroll">
                    {activities.slice(0, 5).map((act) => (
                      <div key={act.id} className="text-xs leading-relaxed">
                        <p className="font-medium text-[#1E293B]">{act.message}</p>
                        <p className="text-[#64748B] mt-0.5 tabular-nums">
                          {act.city} · {act.timestampLabel}
                        </p>
                      </div>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>

              {/* Profile Dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Account menu for ${profile.name}`}
                    className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-3 transition-all hover:bg-[#F3F5F9] border border-transparent hover:border-[#E5E9F0] cursor-pointer"
                  >
                    <ProfileAvatar name={profile.name} avatarId={profile.avatarId} size="md" />
                    <span className="hidden sm:inline text-sm font-medium text-[#111318] whitespace-nowrap">
                      {profile.name.split(' ')[0]} {profile.name.split(' ')[1]?.[0] ?? ''}.
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <div className="px-3 py-2 border-b border-[#F1F3F7] mb-1">
                    <p className="text-xs font-semibold text-[#111318] truncate">{profile.name}</p>
                    <p className="text-[11px] text-[#64748B] truncate">{profile.companyName}</p>
                  </div>
                  <DropdownMenuItem
                    onSelect={() =>
                      onNavigateSettingsSection
                        ? onNavigateSettingsSection('profile')
                        : onNavigate('Settings')
                    }
                  >
                    Profile &amp; Avatar
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onNavigate('Revenue')}>
                    Revenue Ledger
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() =>
                      onNavigateSettingsSection
                        ? onNavigateSettingsSection('integrations')
                        : onNavigate('Settings')
                    }
                  >
                    CRM Integrations
                  </DropdownMenuItem>
                  {onSignOut && (
                    <div className="mt-1 pt-1 border-t border-[#F1F3F7]">
                      <DropdownMenuItem
                        onSelect={onSignOut}
                        className="text-[#DC2626] hover:bg-[#FEF2F2] focus:bg-[#FEF2F2]"
                      >
                        Sign out
                      </DropdownMenuItem>
                    </div>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

            {/* Active Page Viewport */}
            <div className="flex-1 min-w-0 animate-roark-in">{children}</div>
          </div>
        </main>

        {/* Global Lead & Claim Search Dialog */}
        <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>Search Homeowners &amp; Claims</DialogTitle>
              <DialogDescription>
                Jump directly to any roofing lead, address, or insurance recovery record.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by homeowner, city (e.g. Plano), or shingle damage..."
                className="w-full h-11 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 text-sm text-[#111318] placeholder:text-[#94A3B8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/25"
              />
              <div className="divide-y divide-[#F1F5F9] max-h-72 overflow-y-auto roark-scroll">
                {matchingLeads.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[#64748B]">
                    No leads match "{searchQuery}".
                  </p>
                ) : (
                  matchingLeads.map((lead) => (
                    <button
                      key={lead.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        if (onSelectLeadFromSearch) {
                          onSelectLeadFromSearch(lead);
                        } else {
                          onNavigate('Pipeline');
                        }
                      }}
                      className="w-full flex items-center justify-between gap-4 py-3 px-2 rounded-xl text-left transition-colors hover:bg-[#F8FAFC] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#111318] truncate">{lead.name}</p>
                        <p className="text-xs text-[#64748B] truncate">
                          {lead.address}, {lead.city} · {lead.stage}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-sm font-semibold text-[#111318] tabular-nums">
                          {formatCurrency(lead.jobValue)}
                        </p>
                        <p className="text-[11px] text-[#64748B] tabular-nums">
                          Score {lead.roarkScore}
                        </p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}
