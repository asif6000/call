import { Database, KeyRound, TerminalSquare } from "lucide-react";

export function SetupRequired() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
      <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-white/5 p-8 backdrop-blur">
        <div className="mb-6 flex items-center gap-3">
          <div className="rounded-xl bg-indigo-500/20 p-3 text-indigo-300">
            <Database className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">AVA setup required</h1>
            <p className="text-sm text-slate-400">Supabase environment variables are missing.</p>
          </div>
        </div>
        <div className="space-y-4 text-sm leading-6 text-slate-300">
          <p>
            Copy <code className="rounded bg-black/30 px-1.5 py-0.5">.env.example</code> to{" "}
            <code className="rounded bg-black/30 px-1.5 py-0.5">.env</code> at the repository root
            and set:
          </p>
          <pre className="overflow-x-auto rounded-xl bg-black/40 p-4 text-xs text-emerald-300">
{`NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
NEXT_PUBLIC_API_URL=http://localhost:4000`}
          </pre>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-white/10 bg-white/5 p-3">
              <KeyRound className="mb-2 h-4 w-4 text-indigo-300" />
              Run the Supabase migrations in{" "}
              <code className="text-emerald-300">supabase/migrations</code>.
            </div>
            <div className="rounded-lg border border-white/10 bg-white/5 p-3">
              <TerminalSquare className="mb-2 h-4 w-4 text-indigo-300" />
              Seed the first admin with <code className="text-emerald-300">npm run seed</code>.
            </div>
          </div>
          <p className="text-xs text-slate-400">
            Restart the web app after updating environment variables.
          </p>
        </div>
      </div>
    </main>
  );
}
