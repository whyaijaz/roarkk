import React, { useEffect, useState } from 'react';
import {
  Blocks,
  Check,
  CreditCard,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  BillingState,
  IntegrationItem,
  TeamMember,
  TeamRole,
  UserProfile,
} from '../types/roark';
import { formatCurrency } from '../utils/metrics';
import { evaluatePasswordStrength } from '../utils/auth';
import { ProfileAvatar } from '../components/ui/RoarkBrand';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Switch,
} from '../components/ui/primitives';

export type SettingsSection = 'profile' | 'integrations' | 'team' | 'billing';

interface SettingsPageProps {
  profile: UserProfile;
  integrations: IntegrationItem[];
  team: TeamMember[];
  billing: BillingState;
  storageMode: 'supabase' | 'local-postgres-sync';
  initialSection?: SettingsSection;
  onUpdateProfile: (updates: Partial<UserProfile>) => Promise<void>;
  onChangePassword?: (currentPassword: string, newPassword: string) => Promise<void>;
  onToggleIntegration: (integrationId: string, connected: boolean) => Promise<void>;
  onSyncIntegration?: (integrationId: string) => Promise<void>;
  onUpsertTeamMember: (member: Omit<TeamMember, 'id'> & { id?: string }) => Promise<void>;
  onRemoveTeamMember: (memberId: string) => Promise<void>;
  onUpdateBilling: (updates: Partial<BillingState>) => Promise<void>;
}

const TEAM_ROLES: TeamRole[] = ['Inspection', 'Estimator', 'Project Manager', 'AI Ops Admin'];

const INTEGRATION_BADGES: Record<string, { code: string; bg: string; fg: string }> = {
  'int-acculynx': { code: 'AL', bg: '#EBF3FC', fg: '#1D4ED8' },
  'int-jobnimbus': { code: 'JN', bg: '#EFEBF9', fg: '#6D28D9' },
  'int-eagleview': { code: 'EV', bg: '#E8F5EE', fg: '#15803D' },
  'int-hover': { code: 'HV', bg: '#FAF4E1', fg: '#B45309' },
  'int-roofr': { code: 'RF', bg: '#F4F6FA', fg: '#111318' },
  'int-servicetitan': { code: 'ST', bg: '#FEF2F2', fg: '#DC2626' },
};

const PLANS = [
  {
    name: 'Growth AI' as const,
    price: 497,
    audience: 'For single-crew residential roofers',
    seats: 5,
    features: 'Up to 350 AI outbound dials/mo · SMS Unibox · AccuLynx sync',
  },
  {
    name: 'Enterprise Recovery' as const,
    price: 797,
    audience: 'For scaling storm & insurance teams',
    seats: 12,
    features: 'Unlimited AI voice reactivation · EagleView auto-order · 12 seats',
  },
  {
    name: 'Scale Multi-Branch' as const,
    price: 1497,
    audience: 'For multi-market commercial & residential operators',
    seats: 35,
    features: 'Multi-branch routing · Custom SLA · Dedicated data warehouse sync',
  },
];

const SETTINGS_SECTIONS: {
  id: SettingsSection;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'profile', label: 'Profile', hint: 'Avatar & password', icon: User },
  { id: 'integrations', label: 'Integrations', hint: 'AccuLynx & CRM', icon: Blocks },
  { id: 'team', label: 'Team', hint: 'Roles & territories', icon: Users },
  { id: 'billing', label: 'Billing', hint: 'Plan & renewal', icon: CreditCard },
];

export function SettingsPage({
  profile,
  integrations,
  team,
  billing,
  storageMode,
  initialSection = 'profile',
  onUpdateProfile,
  onChangePassword,
  onToggleIntegration,
  onSyncIntegration,
  onUpsertTeamMember,
  onRemoveTeamMember,
  onUpdateBilling,
}: SettingsPageProps) {
  const [activeSection, setActiveSection] = useState<SettingsSection>(initialSection);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  const [profileForm, setProfileForm] = useState<UserProfile>(profile);
  const [profileSaved, setProfileSaved] = useState(false);

  useEffect(() => {
    setProfileForm(profile);
  }, [profile]);

  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });
  const [passwordStatus, setPasswordStatus] = useState<string | null>(null);

  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
  const [memberForm, setMemberForm] = useState<{
    name: string;
    email: string;
    role: TeamRole;
    territory: string;
  }>({
    name: '',
    email: '',
    role: 'Inspection',
    territory: 'Plano / Frisco North',
  });

  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    await onUpdateProfile(profileForm);
    setProfileSaved(true);
    setTimeout(() => setProfileSaved(false), 2400);
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!passwords.current) {
      setPasswordStatus('Enter your current password.');
      return;
    }
    if (!evaluatePasswordStrength(passwords.next).isAcceptable) {
      setPasswordStatus(
        'New password must be at least 8 characters with uppercase, lowercase, and a number.',
      );
      return;
    }
    if (passwords.next !== passwords.confirm) {
      setPasswordStatus('Passwords do not match.');
      return;
    }
    try {
      if (onChangePassword) {
        await onChangePassword(passwords.current, passwords.next);
      } else {
        await onUpdateProfile({ passwordLastChanged: 'Dec 12, 2026' });
      }
      setPasswords({ current: '', next: '', confirm: '' });
      setPasswordStatus('Password updated successfully.');
      setTimeout(() => setPasswordStatus(null), 2600);
    } catch (err) {
      setPasswordStatus(err instanceof Error ? err.message : 'Unable to update password.');
    }
  }

  function openAddMember() {
    setEditingMember(null);
    setMemberForm({
      name: '',
      email: '',
      role: 'Inspection',
      territory: 'Plano / Frisco North',
    });
    setTeamModalOpen(true);
  }

  function openEditMember(member: TeamMember) {
    setEditingMember(member);
    setMemberForm({
      name: member.name,
      email: member.email,
      role: member.role,
      territory: member.territory,
    });
    setTeamModalOpen(true);
  }

  async function handleSaveMember(e: React.FormEvent) {
    e.preventDefault();
    if (!memberForm.name.trim() || !memberForm.email.trim()) return;
    await onUpsertTeamMember({
      id: editingMember?.id,
      name: memberForm.name.trim(),
      email: memberForm.email.trim(),
      role: memberForm.role,
      territory: memberForm.territory.trim(),
      activeJobs: editingMember?.activeJobs ?? 0,
      closeRate: editingMember?.closeRate ?? 66.0,
      status: editingMember?.status ?? 'Active',
    });
    setTeamModalOpen(false);
  }

  const seatPct = Math.min(100, Math.round((team.length / Math.max(1, billing.seatsIncluded)) * 100));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left Sticky Section Switcher */}
      <aside className="lg:col-span-3 lg:sticky lg:top-6">
        <div
          role="tablist"
          aria-label="Settings sections"
          className="flex lg:flex-col gap-1.5 overflow-x-auto pb-2 lg:pb-0 no-scrollbar"
        >
          {SETTINGS_SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`settings-tab-${item.id}`}
                aria-selected={active}
                aria-controls={`settings-panel-${item.id}`}
                onClick={() => setActiveSection(item.id)}
                className={`group flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left transition-all duration-150 shrink-0 cursor-pointer ${
                  active
                    ? 'bg-gradient-to-b from-[#1E2128] to-[#111318] text-white shadow-[0_10px_22px_-8px_rgba(17,19,24,0.42),inset_0_1px_0_rgba(255,255,255,0.14)]'
                    : 'text-[#111318] hover:bg-[#F3F5FA]/85'
                }`}
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors ${
                    active
                      ? 'bg-white/12 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                      : 'bg-[#F4F6FA] text-[#64748B] group-hover:bg-white group-hover:shadow-xs'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold leading-tight tracking-[-0.01em]">
                    {item.label}
                  </span>
                  <span
                    className={`hidden lg:block text-xs mt-0.5 ${
                      active ? 'text-[#A1A7B4]' : 'text-[#64748B]'
                    }`}
                  >
                    {item.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Active Settings View (One Section at a Time) */}
      <div className="lg:col-span-9 min-w-0">
        {activeSection === 'profile' && (
          <section
            id="settings-panel-profile"
            role="tabpanel"
            aria-labelledby="settings-tab-profile"
            className="space-y-5 animate-roark-in"
          >
            <div>
              <h2 className="font-display text-lg font-bold text-[#111318]">Profile</h2>
              <p className="text-sm text-[#64748B]">
                Manage your executive identity, workspace avatar, and security credentials.
              </p>
            </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Profile Form */}
            <form
              onSubmit={handleSaveProfile}
              className="xl:col-span-7 roark-card-rim rounded-[26px] p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#EFF2F7]">
                <div className="flex items-center gap-4">
                  <ProfileAvatar
                    name={profileForm.name}
                    avatarId={profileForm.avatarId}
                    size="lg"
                  />
                  <div>
                    <p className="font-semibold text-sm text-[#111318] tracking-[-0.01em]">
                      {profileForm.name}
                    </p>
                    <p className="text-xs text-[#64748B]">{profileForm.roleTitle}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {(['zoia', 'derek', 'hannah', 'mateo'] as const).map((av) => (
                    <button
                      key={av}
                      type="button"
                      aria-label={`Select ${av} avatar`}
                      onClick={() => setProfileForm({ ...profileForm, avatarId: av })}
                      className={`rounded-full p-0.5 transition-all cursor-pointer ${
                        profileForm.avatarId === av
                          ? 'ring-2 ring-[#141518] scale-105 shadow-xs'
                          : 'opacity-70 hover:opacity-100'
                      }`}
                    >
                      <ProfileAvatar name={profileForm.name} avatarId={av} size="sm" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1.5 text-xs font-medium text-[#475569]">
                  <span>Full Name</span>
                  <input
                    value={profileForm.name}
                    onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                    className="w-full h-10 rounded-2xl border border-[#E5E9F0] bg-[#FAFBFD] px-3.5 text-sm text-[#111318] shadow-[inset_0_1px_2px_rgba(15,23,42,0.025)] transition-colors focus:bg-white focus:border-[#94A3B8] focus:outline-none"
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-[#475569]">
                  <span>Work Email</span>
                  <input
                    type="email"
                    value={profileForm.email}
                    onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                    className="w-full h-10 rounded-2xl border border-[#E5E9F0] bg-[#FAFBFD] px-3.5 text-sm text-[#111318] shadow-[inset_0_1px_2px_rgba(15,23,42,0.025)] transition-colors focus:bg-white focus:border-[#94A3B8] focus:outline-none"
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-[#475569]">
                  <span>Company Name</span>
                  <input
                    value={profileForm.companyName}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, companyName: e.target.value })
                    }
                    className="w-full h-10 rounded-2xl border border-[#E5E9F0] bg-[#FAFBFD] px-3.5 text-sm text-[#111318] shadow-[inset_0_1px_2px_rgba(15,23,42,0.025)] transition-colors focus:bg-white focus:border-[#94A3B8] focus:outline-none"
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-[#475569]">
                  <span>Direct Phone</span>
                  <input
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                    className="w-full h-10 rounded-2xl border border-[#E5E9F0] bg-[#FAFBFD] px-3.5 text-sm text-[#111318] shadow-[inset_0_1px_2px_rgba(15,23,42,0.025)] transition-colors focus:bg-white focus:border-[#94A3B8] focus:outline-none"
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-[#475569]">
                  <span>Role Title</span>
                  <input
                    value={profileForm.roleTitle}
                    onChange={(e) => setProfileForm({ ...profileForm, roleTitle: e.target.value })}
                    className="w-full h-10 rounded-2xl border border-[#E5E9F0] bg-[#FAFBFD] px-3.5 text-sm text-[#111318] shadow-[inset_0_1px_2px_rgba(15,23,42,0.025)] transition-colors focus:bg-white focus:border-[#94A3B8] focus:outline-none"
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-[#475569]">
                  <span>Timezone</span>
                  <input
                    value={profileForm.timezone}
                    onChange={(e) => setProfileForm({ ...profileForm, timezone: e.target.value })}
                    className="w-full h-10 rounded-2xl border border-[#E5E9F0] bg-[#FAFBFD] px-3.5 text-sm text-[#111318] shadow-[inset_0_1px_2px_rgba(15,23,42,0.025)] transition-colors focus:bg-white focus:border-[#94A3B8] focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-[#16A34A] font-medium">
                  {profileSaved ? 'Profile changes saved.' : ''}
                </span>
                <Button type="submit">Save Profile</Button>
              </div>
            </form>

            {/* Password Card */}
            <form
              onSubmit={handleChangePassword}
              className="xl:col-span-5 roark-card-rim rounded-[26px] p-6 space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-[#111318] flex items-center gap-2 tracking-[-0.01em]">
                    <Lock className="h-4 w-4 text-[#64748B]" />
                    Change Password
                  </h3>
                  <span className="text-[11px] text-[#64748B]">
                    Updated {profile.passwordLastChanged}
                  </span>
                </div>

                <label className="block space-y-1.5 text-xs font-medium text-[#475569]">
                  <span>Current Password</span>
                  <input
                    type="password"
                    value={passwords.current}
                    onChange={(e) => setPasswords({ ...passwords, current: e.target.value })}
                    placeholder="••••••••••••"
                    className="w-full h-10 rounded-2xl border border-[#E5E9F0] bg-[#FAFBFD] px-3.5 text-sm text-[#111318] shadow-[inset_0_1px_2px_rgba(15,23,42,0.025)] transition-colors focus:bg-white focus:border-[#94A3B8] focus:outline-none"
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-[#475569]">
                  <span>New Password</span>
                  <input
                    type="password"
                    value={passwords.next}
                    onChange={(e) => setPasswords({ ...passwords, next: e.target.value })}
                    placeholder="Minimum 8 characters"
                    className="w-full h-10 rounded-2xl border border-[#E5E9F0] bg-[#FAFBFD] px-3.5 text-sm text-[#111318] shadow-[inset_0_1px_2px_rgba(15,23,42,0.025)] transition-colors focus:bg-white focus:border-[#94A3B8] focus:outline-none"
                  />
                </label>
                <label className="block space-y-1.5 text-xs font-medium text-[#475569]">
                  <span>Confirm New Password</span>
                  <input
                    type="password"
                    value={passwords.confirm}
                    onChange={(e) => setPasswords({ ...passwords, confirm: e.target.value })}
                    placeholder="Repeat new password"
                    className="w-full h-10 rounded-2xl border border-[#E5E9F0] bg-[#FAFBFD] px-3.5 text-sm text-[#111318] shadow-[inset_0_1px_2px_rgba(15,23,42,0.025)] transition-colors focus:bg-white focus:border-[#94A3B8] focus:outline-none"
                  />
                </label>

                {passwordStatus && (
                  <p
                    className={`text-xs font-medium ${
                      passwordStatus.includes('successfully')
                        ? 'text-[#16A34A]'
                        : 'text-[#DC2626]'
                    }`}
                  >
                    {passwordStatus}
                  </p>
                )}
              </div>

              <Button type="submit" variant="secondary" className="w-full">
                Update Password
              </Button>
            </form>
          </div>
          </section>
        )}

        {/* 2. INTEGRATIONS SECTION */}
        {activeSection === 'integrations' && (
          <section
            id="settings-panel-integrations"
            role="tabpanel"
            aria-labelledby="settings-tab-integrations"
            className="space-y-5 animate-roark-in"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-bold text-[#111318]">Integrations</h2>
              <p className="text-sm text-[#64748B]">
                Connect AccuLynx, JobNimbus, aerial measurement providers, and CRM webhooks.
              </p>
            </div>
            <span className="text-xs font-medium text-[#475569] tabular-nums">
              {integrations.filter((i) => i.connected).length} of {integrations.length} active
              {storageMode === 'supabase' ? ' · Supabase Synced' : ''}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {integrations.map((item) => {
              const badge = INTEGRATION_BADGES[item.id] ?? {
                code: item.name.slice(0, 2).toUpperCase(),
                bg: '#F4F6FA',
                fg: '#111318',
              };
              return (
                <div
                  key={item.id}
                  className="roark-card-rim roark-card-rim-interactive rounded-[24px] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div
                        style={{ backgroundColor: badge.bg, color: badge.fg }}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-display text-xs font-bold"
                        aria-hidden="true"
                      >
                        {badge.code}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <h3 className="font-display text-base font-bold text-[#111318]">
                            {item.name}
                          </h3>
                          <span className="text-xs text-[#64748B]">· {item.category}</span>
                        </div>
                        <p className="text-xs leading-relaxed text-[#475569]">{item.description}</p>
                      </div>
                    </div>

                    <Switch
                      aria-label={`Toggle ${item.name} integration`}
                      checked={item.connected}
                      onCheckedChange={(checked) => onToggleIntegration(item.id, checked)}
                    />
                  </div>

                  <div className="pt-3 border-t border-[#F3F5F8] flex items-center justify-between gap-2 text-xs text-[#64748B]">
                    <span className="inline-flex items-center gap-1.5">
                      <Link2 className="h-3.5 w-3.5" />
                      {item.connected ? `Synced ${item.lastSync}` : 'Disconnected'}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono tabular-nums text-[#111318] font-medium">
                        {item.syncedRecords.toLocaleString()} records
                      </span>
                      {item.connected && onSyncIntegration && (
                        <button
                          type="button"
                          disabled={syncingId === item.id}
                          onClick={async () => {
                            setSyncingId(item.id);
                            try {
                              await onSyncIntegration(item.id);
                            } finally {
                              setSyncingId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-2 py-1 text-[11px] font-semibold text-[#111318] hover:bg-[#F1F5F9] cursor-pointer disabled:opacity-55"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${syncingId === item.id ? 'animate-spin' : ''}`}
                          />
                          {syncingId === item.id ? 'Syncing' : 'Sync'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            </div>
          </section>
        )}

        {/* 3. TEAM SECTION */}
        {activeSection === 'team' && (
          <section
            id="settings-panel-team"
            role="tabpanel"
            aria-labelledby="settings-tab-team"
            className="space-y-5 animate-roark-in"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#111318]">Team</h2>
              <p className="text-sm text-[#64748B]">
                Add, update, or remove field inspectors, estimators, and AI operations managers.
              </p>
            </div>
            <Button onClick={openAddMember}>
              <UserPlus className="h-4 w-4" />
              Add Team Member
            </Button>
          </div>

          <div className="roark-card-rim overflow-hidden rounded-[24px]">
            <div className="overflow-x-auto roark-scroll">
              <table className="w-full min-w-[660px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#EFF2F7] bg-[#F8FAFC]/80 text-[11px] uppercase tracking-[0.06em] font-semibold text-[#64748B]">
                    <th className="py-3.5 pl-6 pr-4">Member</th>
                    <th className="py-3.5 px-4">Job Role</th>
                    <th className="py-3.5 px-4">Territory</th>
                    <th className="py-3.5 px-4 text-right">Close Rate</th>
                    <th className="py-3.5 pl-4 pr-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F4F8] text-sm">
                  {team.map((member) => (
                    <tr key={member.id} className="transition-colors hover:bg-[#F8FAFD]">
                      <td className="py-3.5 pl-6 pr-4">
                        <p className="font-semibold text-[#111318]">{member.name}</p>
                        <p className="text-xs text-[#64748B]">{member.email}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <select
                          aria-label={`Job role for ${member.name}`}
                          value={member.role}
                          onChange={(e) =>
                            onUpsertTeamMember({
                              ...member,
                              role: e.target.value as TeamRole,
                            })
                          }
                          className="h-8 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs font-semibold text-[#111318]"
                        >
                          {TEAM_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#475569]">{member.territory}</td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-[#16A34A] tabular-nums">
                        {member.closeRate}%
                      </td>
                      <td className="py-3.5 pl-4 pr-6 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditMember(member)}
                          >
                            Edit
                          </Button>
                          <button
                            type="button"
                            aria-label={`Remove ${member.name}`}
                            onClick={() => onRemoveTeamMember(member.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[#64748B] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </div>
          </section>
        )}

        {/* 4. BILLING SECTION */}
        {activeSection === 'billing' && (
          <section
            id="settings-panel-billing"
            role="tabpanel"
            aria-labelledby="settings-tab-billing"
            className="space-y-5 animate-roark-in"
          >
            <div>
            <h2 className="font-display text-lg font-bold text-[#111318]">Billing</h2>
            <p className="text-sm text-[#64748B]">
              Review your current subscription, renewal end date, seat capacity, and payment method.
            </p>
          </div>

          <div className="roark-pastel-ivory rounded-[26px] p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-display text-xl font-bold text-[#111318] tracking-[-0.02em]">
                    {billing.planName}
                  </h3>
                  <span
                    className={`text-xs font-semibold ${
                      billing.status === 'Active' ? 'text-[#16A34A]' : 'text-[#D97706]'
                    }`}
                  >
                    {billing.status}
                  </span>
                </div>
                <p className="text-sm text-[#475569] tabular-nums">
                  <strong className="font-mono text-[#111318]">
                    {formatCurrency(billing.monthlyPrice)}
                  </strong>{' '}
                  / {billing.billingCycle.toLowerCase()} · Plan end date:{' '}
                  <strong className="text-[#111318]">{billing.planEndDate}</strong>
                </p>
                <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-[#64748B]">
                  <span className="inline-flex items-center gap-1.5">
                    <CreditCard className="h-3.5 w-3.5" />
                    {billing.cardBrand} ending in {billing.cardLast4}
                  </span>
                  <span className="font-mono tabular-nums">
                    Seats: {team.length} / {billing.seatsIncluded} used
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <Button onClick={() => setUpgradeModalOpen(true)}>Upgrade Plan</Button>
                {billing.status === 'Active' ? (
                  <Button variant="danger" onClick={() => setCancelConfirmOpen(true)}>
                    Cancel Plan
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => onUpdateBilling({ status: 'Active' })}
                  >
                    Resume Subscription
                  </Button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/80">
                <div
                  className="h-full rounded-full bg-[#141518] transition-all duration-300"
                  style={{ width: `${seatPct}%` }}
                />
              </div>
              <p className="text-[11px] text-[#716443] font-mono tabular-nums">
                {seatPct}% seat capacity allocated across workspace operations
              </p>
            </div>
            </div>
          </section>
        )}
      </div>

      {/* Add / Edit Team Member Modal */}
      <Dialog open={teamModalOpen} onOpenChange={setTeamModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingMember ? `Edit ${editingMember.name}` : 'Add Team Member'}
            </DialogTitle>
            <DialogDescription>
              Assign a roofing operations role and territory for AI inspection routing.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveMember} className="space-y-3.5">
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Full Name</span>
              <input
                required
                value={memberForm.name}
                onChange={(e) => setMemberForm({ ...memberForm, name: e.target.value })}
                placeholder="e.g., Lucas Vance"
                className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
              />
            </label>
            <label className="block space-y-1 text-xs font-medium text-[#475569]">
              <span>Work Email</span>
              <input
                required
                type="email"
                value={memberForm.email}
                onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })}
                placeholder="lucas@apexcrest-roofing.com"
                className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Job Role</span>
                <select
                  value={memberForm.role}
                  onChange={(e) =>
                    setMemberForm({ ...memberForm, role: e.target.value as TeamRole })
                  }
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] bg-white px-3 text-sm text-[#111318]"
                >
                  {TEAM_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-xs font-medium text-[#475569]">
                <span>Territory</span>
                <input
                  value={memberForm.territory}
                  onChange={(e) => setMemberForm({ ...memberForm, territory: e.target.value })}
                  className="w-full h-10 rounded-xl border border-[#E2E8F0] px-3 text-sm text-[#111318]"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setTeamModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">
                <Plus className="h-4 w-4" />
                {editingMember ? 'Save Changes' : 'Add Member'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Upgrade Plan Modal */}
      <Dialog open={upgradeModalOpen} onOpenChange={setUpgradeModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Choose Your Roark Plan</DialogTitle>
            <DialogDescription>
              Switch tiers immediately. Changes apply to your current billing cycle.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {PLANS.map((plan) => {
              const isCurrent = billing.planName === plan.name;
              return (
                <div
                  key={plan.name}
                  className={`rounded-[20px] p-4 flex flex-col justify-between gap-4 ${
                    isCurrent
                      ? 'border border-[#141518] bg-[#FAFBFD] shadow-[0_8px_20px_-8px_rgba(17,19,24,0.18)]'
                      : 'roark-card-rim'
                  }`}
                >
                  <div>
                    <h4 className="font-display text-sm font-bold text-[#111318]">{plan.name}</h4>
                    <p className="mt-1 font-mono text-xl font-bold text-[#111318] tabular-nums">
                      ${plan.price}
                      <span className="text-xs font-sans font-normal text-[#64748B]">/mo</span>
                    </p>
                    <p className="mt-2 text-xs text-[#64748B]">{plan.audience}</p>
                    <p className="mt-3 text-xs leading-relaxed text-[#475569]">
                      {plan.features}
                    </p>
                  </div>
                  <Button
                    variant={isCurrent ? 'secondary' : 'primary'}
                    disabled={isCurrent}
                    onClick={async () => {
                      await onUpdateBilling({
                        planName: plan.name,
                        monthlyPrice: plan.price,
                        seatsIncluded: plan.seats,
                        status: 'Active',
                      });
                      setUpgradeModalOpen(false);
                    }}
                  >
                    {isCurrent ? (
                      <>
                        <Check className="h-3.5 w-3.5" /> Current Plan
                      </>
                    ) : (
                      'Select Plan'
                    )}
                  </Button>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* Cancel Plan Modal */}
      <Dialog open={cancelConfirmOpen} onOpenChange={setCancelConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel Roark Subscription?</DialogTitle>
            <DialogDescription>
              Your AI outbound dialer and CRM integrations remain active through{' '}
              {billing.planEndDate}. You can resume anytime before then.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCancelConfirmOpen(false)}>
              Keep Active Plan
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                await onUpdateBilling({ status: 'Canceling at Period End' });
                setCancelConfirmOpen(false);
              }}
            >
              Confirm Cancellation
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
