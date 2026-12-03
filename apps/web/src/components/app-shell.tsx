"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  PhoneCall,
  MessageSquare,
  History,
  Users,
  Mic,
  RadioTower,
  Wallet,
  ReceiptText,
  ShieldBan,
  Settings,
  LogOut,
  Menu,
  X,
  AudioLines,
  ChevronRight,
  Bot,
  Megaphone,
  BookOpen,
  Activity,
  BarChart3,
  Disc3,
} from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { useApi } from "@/lib/hooks";
import type { MeResponse } from "@/lib/types";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const NAV_SECTIONS: Array<{
  label: string;
  items: Array<{
    href: string;
    label: string;
    icon: typeof LayoutDashboard;
    adminOnly?: boolean;
  }>;
}> = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/make-call", label: "Make Voice Call", icon: PhoneCall },
      { href: "/agents", label: "AI Agents", icon: Bot },
      { href: "/campaigns", label: "Campaigns", icon: Megaphone },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/live-calls", label: "Live Calls", icon: Activity },
      { href: "/calls", label: "Call History", icon: History },
      { href: "/recordings", label: "Recordings", icon: Disc3 },
      { href: "/contacts", label: "Contacts", icon: Users },
      { href: "/knowledge-base", label: "Knowledge Base", icon: BookOpen },
    ],
  },
  {
    label: "Insights",
    items: [
      { href: "/analytics", label: "Analytics", icon: BarChart3 },
    ],
  },
  {
    label: "Configuration",
    items: [
      { href: "/voice-settings", label: "AI Voice Settings", icon: Mic },
      { href: "/sms-settings", label: "SMS Gateway", icon: MessageSquare },
      { href: "/telephony-settings", label: "Telephony", icon: RadioTower },
      { href: "/wallet", label: "Wallet", icon: Wallet },
      { href: "/transactions", label: "Transactions", icon: ReceiptText },
      { href: "/blocked", label: "Blocked Numbers", icon: ShieldBan, adminOnly: true },
      { href: "/settings", label: "System Settings", icon: Settings, adminOnly: true },
    ],
  },
];

function pageTitle(pathname: string): string {
  const all = NAV_SECTIONS.flatMap((section) => section.items);
  const match = all.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
  return match?.label ?? "Dashboard";
}

export function AppShell({
  user,
  children,
}: {
  user: { email: string; name: string; role: "admin" | "operator" };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { data: me } = useApi<MeResponse>("/api/me");

  const wallet = me?.wallet;
  const sections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => !item.adminOnly || user.role === "admin"),
  }));

  async function signOut() {
    const supabase = getSupabaseBrowserClient();
    await supabase?.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  const sidebar = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 items-center gap-3 border-b border-white/10 px-5">
        <div className="rounded-lg bg-indigo-500 p-2 text-white shadow-lg shadow-indigo-500/30">
          <AudioLines className="h-5 w-5" />
        </div>
        <div>
          <p className="text-sm font-semibold tracking-wide">AVA</p>
          <p className="text-[11px] text-sidebar-muted">Bangla AI Calling Agent</p>
        </div>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5 scrollbar-thin">
        {sections.map((section) => (
          <div key={section.label}>
            <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-sidebar-muted">
              {section.label}
            </p>
            <div className="space-y-1">
              {section.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                      active
                        ? "bg-indigo-500/15 text-white"
                        : "text-sidebar-muted hover:bg-sidebar-accent hover:text-white",
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-4 w-4",
                        active ? "text-indigo-300" : "text-slate-400 group-hover:text-slate-200",
                      )}
                    />
                    <span className="flex-1">{item.label}</span>
                    {active ? <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" /> : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="mb-2 rounded-lg bg-sidebar-accent px-3 py-2.5">
          <p className="truncate text-sm font-medium text-white">{user.name}</p>
          <p className="truncate text-[11px] text-sidebar-muted">{user.email}</p>
          <div className="mt-2 flex items-center justify-between">
            <Badge variant="primary" className="bg-indigo-500/20 text-indigo-200">
              {user.role === "admin" ? "Administrator" : "Operator"}
            </Badge>
            <span className="text-[11px] text-sidebar-muted">
              {wallet ? formatCurrency(wallet.balance, wallet.currency) : "—"}
            </span>
          </div>
        </div>
        <button
          onClick={() => void signOut()}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-white"
        >
          <LogOut className="h-4 w-4" />
          Logout
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">{sidebar}</aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            aria-label="Close navigation"
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-72 shadow-2xl">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 z-10 rounded-md p-1 text-slate-300 hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b bg-white/90 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span>AVA</span>
              <ChevronRight className="h-3.5 w-3.5" />
              <span className="font-medium text-slate-900">{pageTitle(pathname)}</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 rounded-full border bg-slate-50 px-3 py-1.5 text-xs sm:flex">
              <Wallet className="h-3.5 w-3.5 text-indigo-500" />
              <span className="text-muted-foreground">Balance</span>
              <span className="font-semibold text-slate-900">
                {wallet ? formatCurrency(wallet.balance, wallet.currency) : "—"}
              </span>
            </div>
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-100 text-xs font-semibold text-indigo-700">
              {(user.name || user.email || "U").slice(0, 1).toUpperCase()}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl animate-fade-in p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
