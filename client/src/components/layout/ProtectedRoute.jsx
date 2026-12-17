import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import LoadingState from '../common/LoadingState.jsx';

export default function ProtectedRoute() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <LoadingState className="min-h-screen" label="Checking your session" />;
  }
  if (status !== 'authenticated') {
    return <Navigate replace state={{ from: location }} to="/login" />;
  }
  return <Outlet />;
}
