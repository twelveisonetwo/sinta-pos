"use client";
import { useState, useTransition } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { filsToDecimalString, parseBHD } from "@/lib/money";
import type { AppSettings, GradeLevel } from "@/lib/types";
import { saveSetting, type SettingKey } from "./actions";

function useSaver() {
  const [pending, startTransition] = useTransition();
  const save = (key: SettingKey, value: unknown) =>
    startTransition(async () => {
      const r = await saveSetting(key, value);
      if (r.ok) toast.success("Saved"); else toast.error(r.error);
    });
  return { pending, save };
}

function SaveButton({ pending, onClick, disabled }: { pending: boolean; onClick: () => void; disabled?: boolean }) {
  return <Button onClick={onClick} disabled={pending || disabled}>{pending && <Loader2 className="animate-spin" />} Save</Button>;
}

export function SettingsForms({ settings }: { settings: AppSettings }) {
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <SchoolCard initial={settings.school} />
      <BusinessCard initial={settings.business} />
      <PosCard initial={settings.pos} />
      <TaxCard initial={settings.tax} />
      <InventoryCard initial={settings.inventory} />
    </div>
  );
}

function SchoolCard({ initial }: { initial: AppSettings["school"] }) {
  const [v, setV] = useState(initial);
  const { pending, save } = useSaver();
  const setGrade = (i: number, g: Partial<GradeLevel>) => setV({ ...v, grades: v.grades.map((x, j) => (j === i ? { ...x, ...g } : x)) });
  return (
    <Card className="xl:row-span-2">
      <CardHeader>
        <CardTitle>School grades</CardTitle>
        <CardDescription>The grade the cashier picks decides the level. Elementary-only items can&apos;t be sold to middle or high school students.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <label className="flex items-center justify-between gap-4 text-sm">Require student name, grade and section for every sale <Switch checked={v.require_student_info} onCheckedChange={(c) => setV({ ...v, require_student_info: c })} /></label>
        <div className="space-y-2">
          {v.grades.map((g, i) => (
            <div key={i} className="flex gap-2">
              <Input value={g.grade} onChange={(e) => setGrade(i, { grade: e.target.value })} className="flex-1" aria-label="Grade name" />
              <Select value={g.level} onValueChange={(l) => setGrade(i, { level: l as GradeLevel["level"] })}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="elementary">Elementary</SelectItem>
                  <SelectItem value="middle">Middle school</SelectItem>
                  <SelectItem value="high">High school</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="ghost" size="icon" onClick={() => setV({ ...v, grades: v.grades.filter((_, j) => j !== i) })} aria-label="Remove grade"><Trash2 /></Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => setV({ ...v, grades: [...v.grades, { grade: "", level: "elementary" }] })}><Plus /> Add grade</Button>
        </div>
      </CardContent>
      <CardFooter className="justify-end"><SaveButton pending={pending} onClick={() => save("school", v)} disabled={v.grades.some((g) => !g.grade.trim())} /></CardFooter>
    </Card>
  );
}

function BusinessCard({ initial }: { initial: AppSettings["business"] }) {
  const [v, setV] = useState(initial);
  const { pending, save } = useSaver();
  const field = (k: keyof typeof v, label: string) => (
    <div className="space-y-1.5"><Label htmlFor={`b-${k}`}>{label}</Label><Input id={`b-${k}`} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></div>
  );
  return (
    <Card>
      <CardHeader><CardTitle>Receipt details</CardTitle><CardDescription>Printed at the top and bottom of every receipt.</CardDescription></CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {field("name", "Stall / business name")}
        {field("phone", "Phone")}
        {field("address", "Address")}
        {field("vat_number", "VAT number (optional)")}
        <div className="sm:col-span-2">{field("receipt_footer", "Receipt message")}</div>
      </CardContent>
      <CardFooter className="justify-end"><SaveButton pending={pending} onClick={() => save("business", v)} disabled={!v.name.trim()} /></CardFooter>
    </Card>
  );
}

function PosCard({ initial }: { initial: AppSettings["pos"] }) {
  const [cash, setCash] = useState(initial.quick_cash_fils.map(filsToDecimalString).join(", "));
  const [allowDiscount, setAllowDiscount] = useState(initial.allow_cashier_discount);
  const { pending, save } = useSaver();
  const parsed = cash.split(",").map((s) => s.trim()).filter(Boolean).map(parseBHD);
  const valid = parsed.every((p) => p !== null && p > 0) && parsed.length <= 8;
  return (
    <Card>
      <CardHeader><CardTitle>Cashier screen</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="qc">Quick cash buttons (BD, comma separated)</Label>
          <Input id="qc" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0.500, 1, 5, 10, 20" />
          {!valid && <p className="text-xs text-destructive">Use amounts like 0.500, 1, 5 (up to 8).</p>}
        </div>
        <label className="flex items-center justify-between gap-4 text-sm">Cashiers may give discounts <Switch checked={allowDiscount} onCheckedChange={setAllowDiscount} /></label>
      </CardContent>
      <CardFooter className="justify-end">
        <SaveButton pending={pending} disabled={!valid} onClick={() => save("pos", { quick_cash_fils: parsed as number[], allow_cashier_discount: allowDiscount, timezone: "Asia/Bahrain" })} />
      </CardFooter>
    </Card>
  );
}

function TaxCard({ initial }: { initial: AppSettings["tax"] }) {
  const [v, setV] = useState(initial);
  const [rate, setRate] = useState(String(initial.rate_bp / 100));
  const { pending, save } = useSaver();
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(rate.trim());
  const bp = m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null;
  return (
    <Card>
      <CardHeader><CardTitle>Tax (VAT)</CardTitle><CardDescription>Off by default. Bahrain VAT is 10%.</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        <label className="flex items-center justify-between text-sm">Charge tax <Switch checked={v.enabled} onCheckedChange={(c) => setV({ ...v, enabled: c })} /></label>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5"><Label htmlFor="trate">Rate (%)</Label><Input id="trate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="tlabel">Label</Label><Input id="tlabel" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} /></div>
        </div>
        <label className="flex items-center justify-between text-sm">Prices already include tax <Switch checked={v.inclusive} onCheckedChange={(c) => setV({ ...v, inclusive: c })} /></label>
      </CardContent>
      <CardFooter className="justify-end"><SaveButton pending={pending} disabled={bp === null || bp > 10000} onClick={() => save("tax", { ...v, rate_bp: bp })} /></CardFooter>
    </Card>
  );
}

function InventoryCard({ initial }: { initial: AppSettings["inventory"] }) {
  const [v, setV] = useState(initial);
  const { pending, save } = useSaver();
  return (
    <Card>
      <CardHeader><CardTitle>Stock rules</CardTitle></CardHeader>
      <CardContent>
        <label className="flex items-center justify-between gap-4 text-sm">
          <span>Allow selling when stock is 0 (negative stock)<span className="block text-xs text-muted-foreground">Leave off so the cashier can&apos;t sell what you don&apos;t have.</span></span>
          <Switch checked={v.allow_negative_stock} onCheckedChange={(c) => setV({ allow_negative_stock: c })} />
        </label>
      </CardContent>
      <CardFooter className="justify-end"><SaveButton pending={pending} onClick={() => save("inventory", v)} /></CardFooter>
    </Card>
  );
}
