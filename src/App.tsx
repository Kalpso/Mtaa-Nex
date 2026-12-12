import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './app/auth-context.tsx';
import { PublicSite } from './features/public/PublicSite.tsx';
import { AuthScreen } from './features/auth/AuthScreen.tsx';
import { AppShell, type WorkspaceSection } from './features/workspace/AppShell.tsx';
import { LoadingSkeleton } from './design/primitives.tsx';

// Route-level code splitting to keep initial landing JS payload lean
const OverviewView = lazy(() =>
  import('./features/workspace/OverviewView.tsx').then((m) => ({ default: m.OverviewView }))
);
const TradeView = lazy(() =>
  import('./features/workspace/TradeView.tsx').then((m) => ({ default: m.TradeView }))
);
const OpsView = lazy(() =>
  import('./features/workspace/OpsView.tsx').then((m) => ({ default: m.OpsView }))
);
const FlowView = lazy(() =>
  import('./features/workspace/FlowView.tsx').then((m) => ({ default: m.FlowView }))
);
const PayView = lazy(() =>
  import('./features/workspace/PayView.tsx').then((m) => ({ default: m.PayView }))
);
const InsightView = lazy(() =>
  import('./features/workspace/InsightView.tsx').then((m) => ({ default: m.InsightView }))
);
const SettingsView = lazy(() =>
  import('./features/workspace/SettingsView.tsx').then((m) => ({ default: m.SettingsView }))
);
const AdminView = lazy(() =>
  import('./features/workspace/AdminView.tsx').then((m) => ({ default: m.AdminView }))
);

function MtaanexRouter() {
  const { user } = useAuth();
  const [view, setView] = useState<'public' | 'auth' | 'app'>('public');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [section, setSection] = useState<WorkspaceSection>('overview');

  useEffect(() => {
    if (!user && view === 'app') {
      setView('public');
    }
  }, [user, view]);

  if (view === 'auth') {
    return (
      <AuthScreen
        initialMode={authMode}
        onBackToSite={() => setView('public')}
        onSuccess={() => setView('app')}
      />
    );
  }

  if (view === 'app' && user) {
    return (
      <AppShell
        activeSection={section}
        onSelectSection={setSection}
        onBackToPublic={() => setView('public')}
      >
        <Suspense fallback={<LoadingSkeleton rows={5} />}>
          {section === 'overview' && <OverviewView onNavigate={setSection} />}
          {section === 'trade' && <TradeView />}
          {section === 'ops' && <OpsView />}
          {section === 'flow' && <FlowView />}
          {section === 'pay' && <PayView />}
          {section === 'insight' && <InsightView />}
          {section === 'settings' && <SettingsView />}
          {section === 'admin' && <AdminView />}
        </Suspense>
      </AppShell>
    );
  }

  return (
    <PublicSite
      onEnterAuth={(mode) => {
        setAuthMode(mode);
        setView('auth');
      }}
      onOpenApp={() => setView('app')}
    />
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MtaanexRouter />
    </AuthProvider>
  );
}
