import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { SetupRequired } from "@/components/setup-required";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return <SetupRequired />;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name,email,role")
    .eq("id", user.id)
    .maybeSingle();

  return (
    <AppShell
      user={{
        email: profile?.email ?? user.email ?? "",
        name: profile?.full_name ?? user.email?.split("@")[0] ?? "User",
        role: profile?.role === "admin" ? "admin" : "operator",
      }}
    >
      {children}
    </AppShell>
  );
}
