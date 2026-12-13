"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Papa from "papaparse";
import { Archive, ArchiveRestore, Download, EyeOff, MoreHorizontal, Pencil, Plus, Search, Trash2, Upload, Eye } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { formatBHD } from "@/lib/money";
import type { SchoolLevel } from "@/lib/cart";
import { deleteProduct, importProducts, setProductStatus, type ImportRow } from "./actions";
import { ProductForm } from "./product-form";

export interface ProductRow {
  id: string;
  name: string;
  sku: string | null;
  description: string | null;
  category_id: string | null;
  price_fils: number;
  image_path: string | null;
  image_url: string | null;
  status: "active" | "inactive" | "archived";
  min_stock: number;
  track_inventory: boolean;
  eligible_levels: SchoolLevel[];
  stock: number;
  updated_at: string;
}

type StatusFilter = "all" | "active" | "inactive" | "archived";

const STATUS_STYLE: Record<ProductRow["status"], string> = {
  active: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  inactive: "bg-muted text-muted-foreground",
  archived: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
};

export function levelText(levels: SchoolLevel[]) {
  if (levels.length === 3) return "Everyone";
  return levels.map((l) => (l === "elementary" ? "Elementary" : l === "middle" ? "Middle" : "High")).join(", ") + " only";
}

export function ProductsTable({ products, categories }: { products: ProductRow[]; categories: { id: string; name: string; color: string }[] }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [status, setStatus] = useState<StatusFilter>("active");
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: "archive" | "delete"; product: ProductRow } | null>(null);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const catName = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const filtered = products.filter((p) => {
    const s = q.trim().toLowerCase();
    return (
      (status === "all" || p.status === status) &&
      (cat === "all" || p.category_id === cat || (cat === "none" && !p.category_id)) &&
      (!s || p.name.toLowerCase().includes(s) || (p.sku ?? "").toLowerCase().includes(s))
    );
  });

  const counts = {
    all: products.length,
    active: products.filter((p) => p.status === "active").length,
    inactive: products.filter((p) => p.status === "inactive").length,
    archived: products.filter((p) => p.status === "archived").length,
  };

  function changeStatus(p: ProductRow, s: ProductRow["status"]) {
    startTransition(async () => {
      const r = await setProductStatus([p.id], s);
      if (r.ok) toast.success(`${p.name} is now ${s}`);
      else toast.error(r.error);
    });
  }

  function runConfirm() {
    if (!confirm) return;
    const { kind, product } = confirm;
    startTransition(async () => {
      const r = kind === "delete" ? await deleteProduct(product.id) : await setProductStatus([product.id], "archived");
      if (r.ok) toast.success(kind === "delete" ? `${product.name} deleted` : `${product.name} archived`);
      else toast.error(r.error);
      setConfirm(null);
    });
  }

  function onImportFile(file: File) {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase().replace(/\s*\(.*\)\s*/g, "").replace(/[^a-z]+/g, "_").replace(/^_|_$/g, ""),
      complete: (res) => {
        const rows: ImportRow[] = res.data.map((r) => ({
          name: r.name ?? r.product_name ?? "",
          sku: r.sku ?? null,
          category: r.category ?? null,
          price: r.price ?? r.price_bhd ?? "",
          description: r.description ?? null,
          opening_stock: r.opening_stock ?? r.stock ?? r.current_stock ?? null,
          min_stock: r.min_stock ?? r.minimum_stock ?? null,
          status: r.status ?? r.product_status ?? null,
          track_inventory: r.track_inventory ?? r.track_stock ?? null,
          levels: r.levels ?? r.available_to ?? null,
        }));
        startTransition(async () => {
          const r = await importProducts(rows);
          if (!r.ok) return void toast.error(r.error);
          toast.success(`Import done: ${r.data.created} added, ${r.data.updated} updated`);
          if (r.data.errors.length) toast.error(r.data.errors.slice(0, 5).join("\n") + (r.data.errors.length > 5 ? `\n…and ${r.data.errors.length - 5} more` : ""), { duration: 12000 });
        });
      },
      error: (err) => toast.error(`Could not read the file: ${err.message}`),
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or SKU" className="h-10 pl-9" />
        </div>
        <Select value={cat} onValueChange={setCat}>
          <SelectTrigger className="h-10 w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            <SelectItem value="none">No category</SelectItem>
            {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex rounded-lg border p-0.5">
          {(["active", "inactive", "archived", "all"] as StatusFilter[]).map((s) => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={cn("rounded-md px-3 py-1.5 text-sm capitalize", status === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {s} <span className="opacity-70">{counts[s]}</span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex gap-2">
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onImportFile(f); e.target.value = ""; }} />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={pending}><Upload /> Import CSV</Button>
          <Button variant="outline" asChild><a href="/api/export/products"><Download /> Export CSV</a></Button>
          <Button onClick={() => setCreating(true)}><Plus /> Add product</Button>
        </div>
      </div>

      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="pl-4">Product</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead className="text-right">Stock</TableHead>
              <TableHead>Available to</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 && (
              <TableRow><TableCell colSpan={7} className="py-12 text-center text-muted-foreground">No products found.</TableCell></TableRow>
            )}
            {filtered.map((p) => {
              const c = p.category_id ? catName.get(p.category_id) : null;
              const low = p.track_inventory && p.stock <= p.min_stock;
              return (
                <TableRow key={p.id} className="cursor-pointer" onClick={() => setEditing(p)}>
                  <TableCell className="pl-4">
                    <div className="flex items-center gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg text-sm font-semibold" style={{ backgroundColor: `${c?.color ?? "#64748b"}22`, color: c?.color ?? "#64748b" }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {p.image_url ? <img src={p.image_url} alt="" className="size-full object-cover" /> : p.name.slice(0, 1)}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-medium">{p.name}</p>
                        <p className="text-xs text-muted-foreground">{p.sku ?? "No SKU"}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>{c ? <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ backgroundColor: c.color }} />{c.name}</span> : <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="tabular text-right font-medium">{formatBHD(p.price_fils)}</TableCell>
                  <TableCell className={cn("tabular text-right", low && "font-semibold text-destructive")}>
                    {p.track_inventory ? p.stock : <span className="text-xs text-muted-foreground">Service</span>}
                  </TableCell>
                  <TableCell className="text-sm">{p.eligible_levels.length < 3 ? <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-300">{levelText(p.eligible_levels)}</Badge> : <span className="text-muted-foreground">Everyone</span>}</TableCell>
                  <TableCell><span className={cn("rounded-full px-2.5 py-1 text-xs font-medium capitalize", STATUS_STYLE[p.status])}>{p.status}</span></TableCell>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label={`Actions for ${p.name}`}><MoreHorizontal /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setEditing(p)}><Pencil /> Edit</DropdownMenuItem>
                        {p.status === "active" && <DropdownMenuItem onClick={() => changeStatus(p, "inactive")}><EyeOff /> Disable</DropdownMenuItem>}
                        {p.status !== "active" && <DropdownMenuItem onClick={() => changeStatus(p, "active")}>{p.status === "archived" ? <ArchiveRestore /> : <Eye />} {p.status === "archived" ? "Restore" : "Enable"}</DropdownMenuItem>}
                        {p.status !== "archived" && <DropdownMenuItem onClick={() => setConfirm({ kind: "archive", product: p })}><Archive /> Archive</DropdownMenuItem>}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onClick={() => setConfirm({ kind: "delete", product: p })}><Trash2 /> Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
      <p className="text-xs text-muted-foreground">
        CSV columns: name, sku, category, price (BD, e.g. 1.500), description, opening_stock, min_stock, status, track_inventory (yes/no), levels (all, elementary, middle, high).
        Rows with an existing SKU update that product.
      </p>

      <ProductForm
        open={creating || editing !== null}
        onOpenChange={(o) => { if (!o) { setCreating(false); setEditing(null); } }}
        product={editing}
        categories={categories}
      />

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.kind === "delete" ? `Delete ${confirm.product.name}?` : `Archive ${confirm?.product.name}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === "delete"
                ? "This permanently removes a product that was never sold or stocked. Products with history can only be archived."
                : "It disappears from the cashier screen but stays in reports and past receipts. You can restore it later."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); runConfirm(); }} disabled={pending} className={confirm?.kind === "delete" ? "bg-destructive text-white hover:bg-destructive/90" : ""}>
              {confirm?.kind === "delete" ? "Delete" : "Archive"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
