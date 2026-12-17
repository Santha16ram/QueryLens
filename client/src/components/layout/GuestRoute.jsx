import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import LoadingState from '../common/LoadingState.jsx';

export default function GuestRoute() {
  const { status } = useAuth();
  if (status === 'loading') {
    return <LoadingState className="min-h-screen" label="Checking your session" />;
  }
  return status === 'authenticated' ? <Navigate replace to="/dashboard" /> : <Outlet />;
}
