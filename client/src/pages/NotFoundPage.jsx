import { Link } from 'react-router-dom';

function NotFoundPage() {
  return (
    <section className="mx-auto flex min-h-[calc(100vh-73px)] max-w-6xl flex-col justify-center px-6 py-20">
      <p className="text-sm font-medium text-cyan-300">404 · Not found</p>
      <h1 className="mt-4 text-3xl font-semibold tracking-tight text-white">
        This page does not exist.
      </h1>
      <Link
        to="/"
        className="mt-6 w-fit text-sm text-slate-400 underline decoration-slate-700 underline-offset-4 hover:text-white"
      >
        Return to QueryLens
      </Link>
    </section>
  );
}

export default NotFoundPage;
