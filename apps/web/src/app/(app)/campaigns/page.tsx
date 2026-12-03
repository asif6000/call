"use client";

import { useMemo, useState } from "react";
import { Loader2, Megaphone, Play, Plus } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { useApi } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import { formatDate } from "@/lib/utils";

interface Campaign {
  id: string;
  name: string;
  status: string;
  agent_id: string | null;
  scheduled_at: string | null;
  retry_limit: number;
  max_concurrency: number;
  created_at: string;
  campaign_contacts: Array<{ id: string; status: string }>;
}

export default function CampaignsPage() {
  const campaigns = useApi<{ items: Campaign[] }>("/api/campaigns");
  const agents = useApi<{ items: Array<{ id: string; name: string; active: boolean }> }>("/api/agents");
  const contacts = useApi<{ items: Array<{ id: string; name: string; phone_number: string; consent_status: string }> }>("/api/contacts");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", description: "", agent_id: "", contact_ids: [] as string[] });

  const availableContacts = useMemo(
    () => (contacts.data?.items ?? []).filter((contact) => contact.consent_status === "granted"),
    [contacts.data],
  );

  async function createCampaign() {
    if (!form.name.trim() || !form.agent_id) {
      toast.error("Campaign name and agent are required");
      return;
    }
    if (form.contact_ids.length === 0) {
      toast.error("Select at least one consented contact");
      return;
    }
    setSaving(true);
    try {
      await apiFetch("/api/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          description: form.description.trim() || null,
          agent_id: form.agent_id,
          contact_ids: form.contact_ids,
        }),
      });
      toast.success("Campaign created");
      setOpen(false);
      setForm({ name: "", description: "", agent_id: "", contact_ids: [] });
      await campaigns.refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function startCampaign(campaign: Campaign) {
    setStarting(campaign.id);
    try {
      const result = await apiFetch<{ queued: number }>(`/api/campaigns/${campaign.id}/start`, { method: "POST" });
      toast.success(`${result.queued} call${result.queued === 1 ? "" : "s"} queued`);
      await campaigns.refetch();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setStarting(null);
    }
  }

  function toggleContact(id: string) {
    setForm((current) => ({
      ...current,
      contact_ids: current.contact_ids.includes(id)
        ? current.contact_ids.filter((item) => item !== id)
        : [...current.contact_ids, id],
    }));
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campaigns"
        description="Schedule consent-gated outbound calling batches."
        actions={<Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />New Campaign</Button>}
      />
      <Card>
        <CardHeader><CardTitle>Calling campaigns</CardTitle></CardHeader>
        <CardContent>
          {campaigns.loading ? <TableSkeleton /> : campaigns.error ? <ErrorState error={campaigns.error} onRetry={campaigns.refetch} /> :
            (campaigns.data?.items.length ?? 0) === 0 ? <EmptyState icon={Megaphone} title="No campaigns" description="Create a campaign and select consented contacts." /> :
            <Table>
              <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Status</TableHead><TableHead>Contacts</TableHead><TableHead>Created</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>{campaigns.data?.items.map((campaign) => (
                <TableRow key={campaign.id}>
                  <TableCell className="font-medium">{campaign.name}</TableCell>
                  <TableCell className="capitalize">{campaign.status}</TableCell>
                  <TableCell>{campaign.campaign_contacts?.length ?? 0}</TableCell>
                  <TableCell>{formatDate(campaign.created_at)}</TableCell>
                  <TableCell>
                    <Button size="sm" variant="outline" disabled={campaign.status === "running" || starting === campaign.id} onClick={() => void startCampaign(campaign)}>
                      {starting === campaign.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Start
                    </Button>
                  </TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>}
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader><DialogTitle>Create calling campaign</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2"><Label>Campaign name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="space-y-2"><Label>Description</Label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <div className="space-y-2"><Label>AI agent</Label><Select value={form.agent_id} onChange={(e) => setForm({ ...form, agent_id: e.target.value })}><option value="">Select an agent</option>{agents.data?.items.filter((agent) => agent.active).map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</Select></div>
            <div className="space-y-2">
              <Label>Consented contacts</Label>
              <div className="max-h-52 space-y-2 overflow-y-auto rounded-lg border p-3">
                {availableContacts.length === 0 ? <p className="text-sm text-muted-foreground">No contacts have granted consent.</p> : availableContacts.map((contact) => (
                  <label key={contact.id} className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 hover:bg-slate-50">
                    <input type="checkbox" checked={form.contact_ids.includes(contact.id)} onChange={() => toggleContact(contact.id)} />
                    <span className="text-sm"><span className="font-medium">{contact.name}</span><span className="ml-2 text-muted-foreground">{contact.phone_number}</span></span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={() => void createCampaign()} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Create Campaign</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
