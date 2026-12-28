import { useAuth } from '@/app/providers/auth-provider';
import DashboardHome from './DashboardHome';
import BDEDashboard from './BDEDashboard';
import BDMDashboard from './BDMDashboard';
import CEODashboard from './CEODashboard';
import AdminDashboard from './AdminDashboard';
import { RenewalAlerts } from '@/features/renewals/RenewalAlerts';
import { QuickTasksCard } from '@/features/tasks/components/QuickTasksCard';

export default function RoleDashboard() {
  const { user } = useAuth();
  if (!user) return null;

  const page = (() => {
    switch (user.role) {
      case 'ADMIN':      return <AdminDashboard />;
      case 'CEO':        return <CEODashboard />;
      case 'BDM':        return <BDMDashboard />;
      case 'SALES_HEAD': return <BDMDashboard />;
      case 'BDE':        return <BDEDashboard />;
      default:           return <DashboardHome />;
    }
  })();
  // Admin and GM get the "Domain renewals" card inside their dashboard; CEO and developers get this banner
  // (it shows only when something is due within 30 days, and hides itself for other roles)
  // "My quick tasks": these dashboards show it under their own header; the others get it on top
  const ownCard = ['ADMIN', 'BDM', 'SALES_HEAD', 'CEO', 'BDE'].includes(user.role);
  return (
    <>
      {!['ADMIN', 'BDM', 'SALES_HEAD'].includes(user.role) && <RenewalAlerts />}
      {!ownCard && <QuickTasksCard className="mb-5" />}
      {page}
    </>
  );
}
