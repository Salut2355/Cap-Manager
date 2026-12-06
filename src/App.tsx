import React from 'react';
import { AppShell } from './components/AppShell.tsx';
import { ConfirmModal, GlobalSearchDialog, PaymentPromiseModal } from './components/Dialogs.tsx';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext.tsx';
import { AttendanceView } from './views/AttendanceView.tsx';
import { DashboardView } from './views/DashboardView.tsx';
import { GroupsView } from './views/GroupsView.tsx';
import { OperationsView } from './views/OperationsView.tsx';
import { ProspectsView } from './views/ProspectsView.tsx';
import { ReportsView } from './views/ReportsView.tsx';
import { SettingsView } from './views/SettingsView.tsx';
import { StudentsView } from './views/StudentsView.tsx';

function ActiveViewRouter() {
  const { view } = useWorkspace();

  switch (view) {
    case 'dashboard':
      return <DashboardView />;
    case 'students':
      return <StudentsView />;
    case 'groups':
      return <GroupsView />;
    case 'attendance':
      return <AttendanceView />;
    case 'operations':
      return <OperationsView />;
    case 'prospects':
      return <ProspectsView />;
    case 'reports':
      return <ReportsView />;
    case 'settings':
      return <SettingsView />;
    default:
      return <DashboardView />;
  }
}

export function App() {
  return (
    <WorkspaceProvider>
      <AppShell>
        <ActiveViewRouter />
      </AppShell>
      <ConfirmModal />
      <PaymentPromiseModal />
      <GlobalSearchDialog />
    </WorkspaceProvider>
  );
}

export default App;
