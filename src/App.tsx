import React, { useEffect, useState } from 'react';
import { AppShell, type NavPage } from './components/layout/AppShell';
import { getAuthToken, roarkApi, setAuthToken, setUnauthorizedHandler } from './lib/api';
import { subscribeWorkspaceRealtime } from './lib/realtime';
import type { RoarkDatabaseState } from './types/roark';
import { resolveAuthModeFromLocation, type AuthMode } from './utils/auth';
import { AuthPage } from './pages/AuthPage';
import { OverviewPage } from './pages/OverviewPage';
import { ClientsPage } from './pages/ClientsPage';
import { PipelinePage } from './pages/PipelinePage';
import { BookingsPage } from './pages/BookingsPage';
import { CalendarPage } from './pages/CalendarPage';
import { UniboxPage } from './pages/UniboxPage';
import { RevenuePage } from './pages/RevenuePage';
import { SettingsPage, type SettingsSection } from './pages/SettingsPage';

function LoadingSkeleton() {
  return (
    <div className="min-h-screen w-full bg-[#121316] p-3 flex gap-3">
      <div className="hidden md:block w-[74px] shrink-0" />
      <div className="flex-1 rounded-[30px] bg-white p-8 space-y-6">
        <div className="h-8 w-44 rounded-xl bg-[#F1F5F9] animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 h-64 rounded-[24px] bg-[#EBF3FC]/70 animate-pulse" />
          <div className="lg:col-span-7 grid grid-cols-3 gap-4">
            <div className="h-64 rounded-[24px] bg-[#EFEBF9]/70 animate-pulse" />
            <div className="h-64 rounded-[24px] bg-[#E8F5EE]/70 animate-pulse" />
            <div className="h-64 rounded-[24px] bg-[#FAF4E1]/70 animate-pulse" />
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 h-72 rounded-[24px] bg-[#F8FAFC] animate-pulse" />
          <div className="lg:col-span-5 h-72 rounded-[24px] bg-[#141518]/10 animate-pulse" />
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [activePage, setActivePage] = useState<NavPage>('Overview');
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('profile');
  const [authChecked, setAuthChecked] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [hasAccounts, setHasAccounts] = useState(true);
  const [authMode, setAuthMode] = useState<AuthMode>(() =>
    resolveAuthModeFromLocation(window.location.pathname, window.location.search),
  );
  const [data, setData] = useState<RoarkDatabaseState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isTriggeringAi, setIsTriggeringAi] = useState(false);
  const [isSeedingDemo, setIsSeedingDemo] = useState(false);
  const [focusedLeadId, setFocusedLeadId] = useState<string | null>(null);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setIsAuthenticated(false);
      setData(null);
      setAuthMode('login');
      window.history.replaceState(null, '', '/login');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let mounted = true;
    roarkApi
      .getAuthStatus()
      .then(async (status) => {
        if (!mounted) return;
        setHasAccounts(status.hasAccounts);
        if (status.authenticated) {
          try {
            const cookieRes = await roarkApi.restoreCookieSession();
            if (!mounted) return;
            setAuthToken(cookieRes.token);
            setData(cookieRes.state);
            setIsAuthenticated(true);
            setErrorMsg(null);
            setAuthChecked(true);
            return;
          } catch {
            try {
              const oauthRes = await roarkApi.completeGoogleSession();
              if (!mounted) return;
              setAuthToken(oauthRes.token);
              setData(oauthRes.state);
              setIsAuthenticated(true);
              setErrorMsg(null);
              setAuthChecked(true);
              return;
            } catch {
              const state = await roarkApi.getBootstrap().catch(() => null);
              if (!mounted) return;
              if (state) {
                setData(state);
                setIsAuthenticated(true);
                setErrorMsg(null);
                setAuthChecked(true);
                return;
              }
            }
          }
        }
        setIsAuthenticated(false);
        setAuthChecked(true);
      })
      .catch((err) => {
        if (!mounted) return;
        console.error('Auth status check failed:', err);
        setIsAuthenticated(false);
        setAuthChecked(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    return subscribeWorkspaceRealtime({
      getAuthToken,
      onSyncNeeded: () => {
        roarkApi
          .getBootstrap()
          .then((fresh) => {
            setData(fresh);
          })
          .catch(() => {
            // Silent background sync retry on next realtime event
          });
      },
    });
  }, [isAuthenticated]);

  function handleAuthModeChange(nextMode: AuthMode) {
    setAuthMode(nextMode);
    const targetPath = nextMode === 'signup' ? '/signup' : '/login';
    window.history.replaceState(null, '', targetPath);
  }

  async function handleLogin(payload: { email: string; password: string }) {
    const res = await roarkApi.login(payload);
    setAuthToken(res.token);
    setData(res.state);
    setHasAccounts(true);
    setIsAuthenticated(true);
    setErrorMsg(null);
    setActivePage('Overview');
    window.history.replaceState(null, '', '/');
  }

  async function handleSignup(payload: {
    name: string;
    companyName: string;
    email: string;
    password: string;
    roleTitle?: string;
  }) {
    const res = await roarkApi.signup(payload);
    setAuthToken(res.token);
    setData(res.state);
    setHasAccounts(true);
    setIsAuthenticated(true);
    setErrorMsg(null);
    setActivePage('Overview');
    window.history.replaceState(null, '', '/');
  }

  async function handleGoogleComplete() {
    const res = await roarkApi.completeGoogleSession();
    setAuthToken(res.token);
    setData(res.state);
    setHasAccounts(true);
    setIsAuthenticated(true);
    setErrorMsg(null);
    setActivePage('Overview');
    window.history.replaceState(null, '', '/');
  }

  async function handleSignOut() {
    try {
      await roarkApi.logout();
    } catch {
      // Ignore network errors on sign out
    }
    setAuthToken(null);
    setIsAuthenticated(false);
    setData(null);
    setFocusedLeadId(null);
    setActivePage('Overview');
    setAuthMode('login');
    window.history.replaceState(null, '', '/login');
  }

  if (!authChecked) {
    return <LoadingSkeleton />;
  }

  if (!isAuthenticated || !data) {
    return (
      <AuthPage
        mode={authMode}
        hasAccounts={hasAccounts}
        onModeChange={handleAuthModeChange}
        onLogin={handleLogin}
        onSignup={handleSignup}
        onGoogleComplete={handleGoogleComplete}
      />
    );
  }

  const unreadThreadCount = data.threads.filter((t) => t.unread).length;

  return (
    <AppShell
      activePage={activePage}
      onNavigate={setActivePage}
      onNavigateSettingsSection={(section) => {
        setSettingsSection(section);
        setActivePage('Settings');
      }}
      profile={data.profile}
      activities={data.activities}
      leads={data.leads}
      unreadThreadCount={unreadThreadCount}
      onSelectLeadFromSearch={(lead) => {
        setFocusedLeadId(lead.id);
        setActivePage('Pipeline');
      }}
      onSignOut={handleSignOut}
    >
      {errorMsg && (
        <div className="mb-4 rounded-2xl border border-[#FDE68A] bg-[#FAF4E1] px-4 py-2.5 text-xs font-medium text-[#92400E]">
          {errorMsg}
        </div>
      )}

      {activePage === 'Overview' && (
        <OverviewPage
          leads={data.leads}
          ledger={data.ledger}
          dailyMetrics={data.dailyMetrics}
          activities={data.activities}
          threads={data.threads}
          onNavigate={setActivePage}
          isTriggeringAi={isTriggeringAi}
          onTriggerAiFollowup={async () => {
            setIsTriggeringAi(true);
            try {
              const updated = await roarkApi.triggerAiFollowup();
              setData(updated);
            } finally {
              setIsTriggeringAi(false);
            }
          }}
          isSeedingDemo={isSeedingDemo}
          onSeedDemoWorkspace={async () => {
            setIsSeedingDemo(true);
            try {
              const updated = await roarkApi.seedDemoWorkspace();
              setData(updated);
            } finally {
              setIsSeedingDemo(false);
            }
          }}
        />
      )}

      {activePage === 'Clients' && (
        <ClientsPage
          clients={data.clients}
          onCreateClient={async (payload) => {
            const updated = await roarkApi.createClient(payload);
            setData(updated);
          }}
          onUpdateClient={async (clientId, updates) => {
            const updated = await roarkApi.updateClient(clientId, updates);
            setData(updated);
          }}
          onDeleteClient={async (clientId) => {
            const updated = await roarkApi.deleteClient(clientId);
            setData(updated);
          }}
        />
      )}

      {activePage === 'Pipeline' && (
        <PipelinePage
          leads={data.leads}
          team={data.team}
          focusedLeadId={focusedLeadId}
          onClearFocusedLead={() => setFocusedLeadId(null)}
          onMoveLeadStage={async (leadId, stage) => {
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    leads: prev.leads.map((l) =>
                      l.id === leadId ? { ...l, stage, lastTouch: 'Just now' } : l,
                    ),
                  }
                : prev,
            );
            const updated = await roarkApi.updateLeadStage(leadId, stage);
            setData(updated);
          }}
          onCreateLead={async (payload) => {
            const res = await roarkApi.createLead(payload);
            setData(res.state);
          }}
          onUpdateLead={async (leadId, updates) => {
            const updated = await roarkApi.updateLead(leadId, updates);
            setData(updated);
          }}
          onDeleteLead={async (leadId) => {
            const updated = await roarkApi.deleteLead(leadId);
            setData(updated);
          }}
          onConvertToBooking={async (leadId, payload) => {
            const updated = await roarkApi.convertLeadToBooking(leadId, payload);
            setData(updated);
          }}
        />
      )}

      {activePage === 'Bookings' && (
        <BookingsPage
          bookings={data.bookings}
          team={data.team}
          onCreateBooking={async (payload) => {
            const updated = await roarkApi.createBooking(payload);
            setData(updated);
          }}
          onUpdateBooking={async (id, updates) => {
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    bookings: prev.bookings.map((b) =>
                      b.id === id ? { ...b, ...updates } : b,
                    ),
                  }
                : prev,
            );
            const updated = await roarkApi.updateBooking(id, updates);
            setData(updated);
          }}
          onDeleteBooking={async (id) => {
            const updated = await roarkApi.deleteBooking(id);
            setData(updated);
          }}
          onBulkUpdateBookings={async (ids, updates) => {
            const idSet = new Set(ids);
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    bookings: prev.bookings.map((b) =>
                      idSet.has(b.id) ? { ...b, ...updates } : b,
                    ),
                  }
                : prev,
            );
            const updated = await roarkApi.bulkUpdateBookings(ids, updates);
            setData(updated);
          }}
          onOpenCalendar={() => setActivePage('Calendar')}
        />
      )}

      {activePage === 'Unibox' && (
        <UniboxPage
          threads={data.threads}
          onSendMessage={async (threadId, body, channel) => {
            const updated = await roarkApi.sendMessage(threadId, body, channel);
            setData(updated);
          }}
          onMarkThreadRead={async (threadId) => {
            const updated = await roarkApi.markThreadRead(threadId);
            setData(updated);
          }}
          onDraftAiReply={(threadId, channel) => roarkApi.draftAiReply(threadId, channel)}
          onCreateThread={async (payload) => {
            const updated = await roarkApi.createThread(payload);
            setData(updated);
          }}
          onOpenBookings={() => setActivePage('Bookings')}
        />
      )}

      {activePage === 'Calendar' && (
        <CalendarPage
          bookings={data.bookings}
          team={data.team}
          onCreateBooking={async (payload) => {
            const updated = await roarkApi.createBooking(payload);
            setData(updated);
          }}
          onUpdateBooking={async (id, updates) => {
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    bookings: prev.bookings.map((b) =>
                      b.id === id ? { ...b, ...updates } : b,
                    ),
                  }
                : prev,
            );
            const updated = await roarkApi.updateBooking(id, updates);
            setData(updated);
          }}
          onDeleteBooking={async (id) => {
            const updated = await roarkApi.deleteBooking(id);
            setData(updated);
          }}
        />
      )}

      {activePage === 'Revenue' && (
        <RevenuePage
          ledger={data.ledger}
          onCreateLedgerRow={async (payload) => {
            const updated = await roarkApi.createLedgerRow(payload);
            setData(updated);
          }}
          onUpdateLedgerRow={async (rowId, updates) => {
            const updated = await roarkApi.updateLedgerRow(rowId, updates);
            setData(updated);
          }}
          onDeleteLedgerRow={async (rowId) => {
            const updated = await roarkApi.deleteLedgerRow(rowId);
            setData(updated);
          }}
        />
      )}

      {activePage === 'Settings' && (
        <SettingsPage
          profile={data.profile}
          integrations={data.integrations}
          team={data.team}
          billing={data.billing}
          storageMode={data.storageMode}
          initialSection={settingsSection}
          onUpdateProfile={async (updates) => {
            const updated = await roarkApi.updateProfile(updates);
            setData(updated);
          }}
          onChangePassword={async (currentPassword, newPassword) => {
            const updated = await roarkApi.changePassword({ currentPassword, newPassword });
            setData(updated);
          }}
          onToggleIntegration={async (id, connected) => {
            const updated = await roarkApi.toggleIntegration(id, connected);
            setData(updated);
          }}
          onSyncIntegration={async (id) => {
            const updated = await roarkApi.syncIntegration(id);
            setData(updated);
          }}
          onUpsertTeamMember={async (member) => {
            const updated = await roarkApi.upsertTeamMember(member);
            setData(updated);
          }}
          onRemoveTeamMember={async (id) => {
            const updated = await roarkApi.removeTeamMember(id);
            setData(updated);
          }}
          onUpdateBilling={async (updates) => {
            const updated = await roarkApi.updateBilling(updates);
            setData(updated);
          }}
        />
      )}
    </AppShell>
  );
}
