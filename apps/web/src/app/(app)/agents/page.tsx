"use client";

import { useState } from "react";
import { Bot, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { useApi } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import { formatDate } from "@/lib/utils";

interface Agent {
  id: string;
  name: string;
  description: string | null;
  business_name: string | null;
  business_information: string | null;
  system_instructions: string | null;
  greeting: string | null;
  voice: string | null;
  voice_speed: number;
  conversation_style: string;
  max_call_duration: number;
  ending_instructions: string | null;
  ai_model: string | null;
  active: boolean;
  created_at: string;
}

export default function AgentsPage() {
  const { data, loading, error, refetch } = useApi<{ items: Agent[] }>("/api/agents");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    description: "",
    business_name: "",
    business_information: "",
    system_instructions: "",
    greeting: "আসসালামু আলাইকুম, আমি একটি AI সহকারী।",
    voice: "bn-BD-female",
    voice_speed: 1,
    conversation_style: "professional",
    max_call_duration: 300,
    ending_instructions: "গ্রাহকের সিদ্ধান্ত সম্মান করুন এবং কোনো চাপে না রাখুন।",
    ai_model: "",
    active: true,
  });

  async function createAgent() {
    if (!form.name.trim()) {
      toast.error("Agent name is required");
      return;
    }
    setSaving(true);
    try {
      await apiFetch("/api/agents", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          name: form.name.trim(),
          faqs: [],
        }),
      });
      toast.success("AI agent created");
      setOpen(false);
      await refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteAgent(agent: Agent) {
    try {
      await apiFetch(`/api/agents/${agent.id}`, { method: "DELETE" });
      toast.success("Agent deleted");
      await refetch();
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Agents"
        description="Create natural Bangla outbound agents with business-specific instructions."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> New Agent
          </Button>
        }
      />
      <Card>
        <CardHeader><CardTitle>Configured agents</CardTitle></CardHeader>
        <CardContent>
          {loading ? <TableSkeleton /> : error ? <ErrorState error={error} onRetry={refetch} /> :
            (data?.items.length ?? 0) === 0 ? (
              <EmptyState icon={Bot} title="No AI agents" description="Create the first agent for a campaign." />
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Voice</TableHead><TableHead>Style</TableHead><TableHead>Status</TableHead><TableHead>Created</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {data?.items.map((agent) => (
                    <TableRow key={agent.id}>
                      <TableCell><div className="font-medium">{agent.name}</div><div className="text-xs text-muted-foreground">{agent.business_name || "Business not set"}</div></TableCell>
                      <TableCell>{agent.voice || "Default"}</TableCell>
                      <TableCell className="capitalize">{agent.conversation_style}</TableCell>
                      <TableCell>{agent.active ? "Active" : "Inactive"}</TableCell>
                      <TableCell>{formatDate(agent.created_at)}</TableCell>
                      <TableCell><Button variant="ghost" size="icon" onClick={() => void deleteAgent(agent)}><Trash2 className="h-4 w-4 text-rose-500" /></Button></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>Create AI agent</DialogTitle></DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label>Agent name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="space-y-2"><Label>Business name</Label><Input value={form.business_name} onChange={(e) => setForm({ ...form, business_name: e.target.value })} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Description</Label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Business information</Label><Textarea value={form.business_information} onChange={(e) => setForm({ ...form, business_information: e.target.value })} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Bangla greeting</Label><Textarea value={form.greeting} onChange={(e) => setForm({ ...form, greeting: e.target.value })} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>System instructions</Label><Textarea value={form.system_instructions} onChange={(e) => setForm({ ...form, system_instructions: e.target.value })} /></div>
            <div className="space-y-2"><Label>Voice</Label><Select value={form.voice} onChange={(e) => setForm({ ...form, voice: e.target.value })}><option value="bn-BD-female">Nabanita — Female</option><option value="bn-BD-male">Pradeep — Male</option></Select></div>
            <div className="space-y-2"><Label>Conversation style</Label><Select value={form.conversation_style} onChange={(e) => setForm({ ...form, conversation_style: e.target.value })}><option value="professional">Professional</option><option value="friendly">Friendly</option><option value="formal">Formal</option></Select></div>
            <div className="space-y-2"><Label>Maximum duration (seconds)</Label><Input type="number" value={form.max_call_duration} onChange={(e) => setForm({ ...form, max_call_duration: Number(e.target.value) })} /></div>
            <div className="flex items-center gap-3 pt-6"><Switch checked={form.active} onCheckedChange={(active) => setForm({ ...form, active })} /><Label>Active</Label></div>
            <div className="space-y-2 sm:col-span-2"><Label>Call ending instructions</Label><Textarea value={form.ending_instructions} onChange={(e) => setForm({ ...form, ending_instructions: e.target.value })} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={() => void createAgent()} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Create Agent</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
