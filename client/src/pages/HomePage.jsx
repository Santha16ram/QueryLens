function HomePage() {
  return (
    <section className="mx-auto flex min-h-[calc(100vh-73px)] max-w-6xl flex-col justify-center px-6 py-20">
      <p className="mb-5 text-sm font-medium tracking-wide text-cyan-300">
        Query performance, made visible
      </p>
      <h1 className="max-w-3xl text-4xl font-semibold leading-tight tracking-tight text-white sm:text-6xl">
        Understand what your MongoDB queries are really doing.
      </h1>
      <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-400">
        QueryLens will inspect real execution plans, surface costly scans, and
        help you reason about potential indexes.
      </p>
      <div className="mt-10 flex flex-wrap items-center gap-4">
        <span className="rounded-md border border-slate-800 bg-slate-900/70 px-4 py-2.5 text-sm text-slate-400">
          Initial project scaffold
        </span>
      </div>
    </section>
  );
}

export default HomePage;
