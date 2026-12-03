"use client";

import { useState } from "react";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/states";
import { useApi } from "@/lib/hooks";
import { apiFetch } from "@/lib/api";
import { formatDate } from "@/lib/utils";

interface KnowledgeItem { id: string; title: string; content: string; tags: string[]; active: boolean; created_at: string }

export default function KnowledgeBasePage() {
  const { data, loading, error, refetch } = useApi<{ items: KnowledgeItem[] }>("/api/knowledge-base");
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");

  async function save() {
    if (!title.trim() || !content.trim()) {
      toast.error("Title and content are required");
      return;
    }
    try {
      await apiFetch("/api/knowledge-base", { method: "POST", body: JSON.stringify({ title, content, tags: [], active: true }) });
      toast.success("Knowledge item added");
      setOpen(false); setTitle(""); setContent(""); await refetch();
    } catch (err) { toast.error((err as Error).message); }
  }

  async function remove(item: KnowledgeItem) {
    try {
      await apiFetch(`/api/knowledge-base/${item.id}`, { method: "DELETE" });
      toast.success("Knowledge item deleted"); await refetch();
    } catch (err) { toast.error((err as Error).message); }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Knowledge Base" description="Verified business answers used by AI agents." actions={<Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />Add Knowledge</Button>} />
      <Card><CardHeader><CardTitle>Knowledge articles</CardTitle></CardHeader><CardContent>
        {loading ? <TableSkeleton /> : error ? <ErrorState error={error} onRetry={refetch} /> :
          (data?.items.length ?? 0) === 0 ? <EmptyState icon={BookOpen} title="No knowledge items" description="Add verified business information for agents." /> :
          <div className="grid gap-3 md:grid-cols-2">{data?.items.map((item) => (
            <Card key={item.id}><CardContent className="p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{item.title}</p><p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{item.content}</p><p className="mt-3 text-xs text-muted-foreground">{formatDate(item.created_at)}</p></div><Button variant="ghost" size="icon" onClick={() => void remove(item)}><Trash2 className="h-4 w-4 text-rose-500" /></Button></div></CardContent></Card>
          ))}</div>}
      </CardContent></Card>
      <Dialog open={open} onOpenChange={setOpen}><DialogContent><DialogHeader><DialogTitle>Add knowledge</DialogTitle></DialogHeader><div className="space-y-4"><div className="space-y-2"><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} /></div><div className="space-y-2"><Label>Verified content</Label><Textarea rows={8} value={content} onChange={(e) => setContent(e.target.value)} /></div></div><DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={() => void save()}>Save</Button></DialogFooter></DialogContent></Dialog>
    </div>
  );
}
