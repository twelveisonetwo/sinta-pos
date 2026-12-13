"use client";
import { useState, useTransition } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Category } from "@/lib/types";
import { deleteCategory, saveCategory } from "../actions";

const COLORS = ["#db2777", "#7c3aed", "#0d9488", "#ea580c", "#2563eb", "#16a34a", "#ca8a04", "#dc2626", "#475569"];

export function CategoriesManager({ categories, counts }: { categories: Category[]; counts: Record<string, number> }) {
  const [editing, setEditing] = useState<Category | "new" | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [form, setForm] = useState({ name: "", description: "", color: COLORS[0], sort_order: "0", is_active: true });
  const [pending, startTransition] = useTransition();

  function open(c: Category | "new") {
    setEditing(c);
    setForm(c === "new"
      ? { name: "", description: "", color: COLORS[categories.length % COLORS.length], sort_order: String(categories.length + 1), is_active: true }
      : { name: c.name, description: c.description ?? "", color: c.color, sort_order: String(c.sort_order), is_active: c.is_active });
  }

  function save() {
    startTransition(async () => {
      const r = await saveCategory(editing === "new" ? null : editing!.id, { ...form, sort_order: form.sort_order || 0 });
      if (r.ok) { toast.success("Category saved"); setEditing(null); } else toast.error(r.error);
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button onClick={() => open("new")}><Plus /> Add category</Button></div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {categories.map((c) => (
          <Card key={c.id} className="flex-row items-center gap-3 p-4">
            <div className="size-10 shrink-0 rounded-lg" style={{ backgroundColor: c.color }} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{c.name} {!c.is_active && <span className="text-xs text-muted-foreground">(hidden)</span>}</p>
              <p className="text-xs text-muted-foreground">{counts[c.id] ?? 0} products · order {c.sort_order}</p>
            </div>
            <Button variant="ghost" size="icon" onClick={() => open(c)} aria-label={`Edit ${c.name}`}><Pencil /></Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleting(c)} aria-label={`Delete ${c.name}`}><Trash2 /></Button>
          </Card>
        ))}
        {categories.length === 0 && <p className="text-sm text-muted-foreground">No categories yet.</p>}
      </div>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Add category" : "Edit category"}</DialogTitle>
            <DialogDescription>Categories appear as tabs on the cashier screen.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label htmlFor="cname">Name</Label><Input id="cname" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} /></div>
            <div className="space-y-1.5"><Label htmlFor="cdesc">Description</Label><Input id="cdesc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={300} /></div>
            <div className="space-y-1.5">
              <Label>Colour</Label>
              <div className="flex flex-wrap gap-2">
                {COLORS.map((col) => (
                  <button key={col} onClick={() => setForm({ ...form, color: col })} aria-label={`Colour ${col}`}
                    className="size-9 rounded-full ring-offset-2 ring-offset-background" style={{ backgroundColor: col, boxShadow: form.color === col ? `0 0 0 3px ${col}55` : undefined, outline: form.color === col ? "2px solid currentColor" : undefined }} />
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label htmlFor="csort">Order</Label><Input id="csort" inputMode="numeric" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: e.target.value.replace(/\D/g, "") })} /></div>
              <label className="flex items-end justify-between gap-2 pb-2 text-sm">Show on cashier <Switch checked={form.is_active} onCheckedChange={(v) => setForm({ ...form, is_active: v })} /></label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={save} disabled={pending || !form.name.trim()}>{pending && <Loader2 className="animate-spin" />} Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Products in this category are kept and become uncategorised.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={() => startTransition(async () => {
              const r = await deleteCategory(deleting!.id);
              if (r.ok) toast.success("Category deleted"); else toast.error(r.error);
              setDeleting(null);
            })}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
