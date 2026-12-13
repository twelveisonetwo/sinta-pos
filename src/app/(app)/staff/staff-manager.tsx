"use client";
import { useState, useTransition } from "react";
import { KeyRound, Loader2, Plus, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDate } from "@/lib/format";
import { createStaff, resetStaffPassword, updateStaff } from "./actions";

export interface StaffRow { id: string; email: string | null; fullName: string; role: "admin" | "cashier"; isActive: boolean; createdAt: string }

export function StaffManager({ rows, meId }: { rows: StaffRow[]; meId: string }) {
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<StaffRow | null>(null);
  const [form, setForm] = useState({ email: "", fullName: "", password: "", role: "cashier" as "admin" | "cashier" });
  const [pw, setPw] = useState("");
  const [pending, startTransition] = useTransition();

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, msg: string, done?: () => void) =>
    startTransition(async () => {
      const r = await fn();
      if (r.ok) { toast.success(msg); done?.(); } else toast.error((r as { error: string }).error);
    });

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => { setForm({ email: "", fullName: "", password: "", role: "cashier" }); setCreating(true); }}><Plus /> Add staff</Button>
      </div>
      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="pl-4">Name</TableHead><TableHead>Role</TableHead><TableHead>Added</TableHead><TableHead>Active</TableHead><TableHead className="pr-4 text-right">Password</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="pl-4">
                  <div className="flex items-center gap-3">
                    <div className="flex size-9 items-center justify-center rounded-full bg-accent text-accent-foreground">{r.role === "admin" ? <ShieldCheck className="size-4" /> : <UserRound className="size-4" />}</div>
                    <div><p className="font-medium">{r.fullName}{r.id === meId && <span className="ml-1 text-xs text-muted-foreground">(you)</span>}</p><p className="text-xs text-muted-foreground">{r.email}</p></div>
                  </div>
                </TableCell>
                <TableCell>
                  <Select value={r.role} disabled={r.id === meId || pending} onValueChange={(v) => run(() => updateStaff(r.id, { role: v as "admin" | "cashier" }), "Role updated")}>
                    <SelectTrigger className="h-9 w-32"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="cashier">Cashier</SelectItem><SelectItem value="admin">Admin</SelectItem></SelectContent>
                  </Select>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{formatDate(r.createdAt)}</TableCell>
                <TableCell>
                  <Switch checked={r.isActive} disabled={r.id === meId || pending} aria-label={`Active: ${r.fullName}`}
                    onCheckedChange={(v) => run(() => updateStaff(r.id, { isActive: v }), v ? "Account enabled" : "Account disabled")} />
                </TableCell>
                <TableCell className="pr-4 text-right">
                  <Button size="sm" variant="outline" onClick={() => { setPw(""); setResetting(r); }}><KeyRound /> Reset</Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Add staff</DialogTitle><DialogDescription>They sign in with this email and password. Share the password with them privately.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label htmlFor="sname">Full name</Label><Input id="sname" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="semail">Email</Label><Input id="semail" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="spw">Password (8+ characters)</Label><Input id="spw" type="text" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v as "admin" | "cashier" })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="cashier">Cashier: cashier screen and own sales</SelectItem><SelectItem value="admin">Admin: full access</SelectItem></SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
            <Button disabled={pending || !form.email || !form.fullName || form.password.length < 8} onClick={() => run(() => createStaff(form), "Account created", () => setCreating(false))}>
              {pending && <Loader2 className="animate-spin" />} Create account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={resetting !== null} onOpenChange={(o) => !o && setResetting(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>New password for {resetting?.fullName}</DialogTitle><DialogDescription>At least 8 characters.</DialogDescription></DialogHeader>
          <Input type="text" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetting(null)}>Cancel</Button>
            <Button disabled={pending || pw.length < 8} onClick={() => run(() => resetStaffPassword(resetting!.id, pw), "Password changed", () => setResetting(null))}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
