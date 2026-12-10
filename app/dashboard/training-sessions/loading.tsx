export default function TrainingSessionsLoading() {
  return (
    <main className="module-page min-h-screen bg-background px-4 py-6 text-content sm:px-6 lg:px-10">
      <div className="module-stack mx-auto flex w-full max-w-7xl flex-col gap-8">
        <section className="module-hero overflow-hidden rounded-3xl border border-panel bg-panel-soft p-6 shadow-hero sm:p-8 lg:p-10">
          <div className="h-4 w-40 animate-pulse rounded bg-panel-chip" />
          <div className="mt-4 h-10 w-72 max-w-full animate-pulse rounded bg-panel-chip" />
          <div className="mt-4 h-4 w-full max-w-xl animate-pulse rounded bg-panel-chip" />
        </section>
        <section className="rounded-3xl border border-panel bg-panel p-6 shadow-panel sm:p-8">
          <div className="space-y-4">
            <div className="h-20 animate-pulse rounded-2xl bg-panel-inset" />
            <div className="h-20 animate-pulse rounded-2xl bg-panel-inset" />
            <div className="h-20 animate-pulse rounded-2xl bg-panel-inset" />
          </div>
        </section>
      </div>
    </main>
  );
}
