import { Link } from 'react-router-dom';
import Card from '../components/common/Card.jsx';

function NotFoundPage() {
  return (
    <Card className="mx-auto flex min-h-72 max-w-2xl flex-col items-center justify-center px-6 py-12 text-center">
      <p className="text-sm font-medium text-cyan-200">404 · Not found</p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-white">
        This page does not exist.
      </h1>
      <Link
        className="mt-5 text-sm text-slate-400 underline decoration-slate-700 underline-offset-4 hover:text-white"
        to="/dashboard"
      >
        Return to dashboard
      </Link>
    </Card>
  );
}

export default NotFoundPage;
