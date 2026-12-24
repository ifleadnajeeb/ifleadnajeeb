import { useAuth } from '@/app/providers/auth-provider';
import DashboardHome from './DashboardHome';
import BDEDashboard from './BDEDashboard';
import BDMDashboard from './BDMDashboard';
import CEODashboard from './CEODashboard';
import AdminDashboard from './AdminDashboard';
import { RenewalAlerts } from '@/features/renewals/RenewalAlerts';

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
  // renewals expiring within 30 days: Admin, CEO, GM and developers (the banner hides itself for other roles)
  return (<>{user.role !== 'SALES_HEAD' && <RenewalAlerts />}{page}</>);
}
