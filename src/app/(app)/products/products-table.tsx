"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Papa from "papaparse";
import { Archive, ArchiveRestore, Boxes, Download, EyeOff, MoreHorizontal, Pencil, Plus, Search, Trash2, Upload, Eye } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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
import { StockDialog, type StockTarget } from "@/components/app/stock-dialog";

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
  const [stockTarget, setStockTarget] = useState<StockTarget | null>(null);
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

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {[{ id: "all", name: "All", color: "#64748b" }, ...categories].map((c) => {
          const active = cat === c.id;
          return (
            <button
              key={c.id}
              onClick={() => setCat(c.id)}
              className={cn(
                "flex h-12 shrink-0 items-center gap-2 rounded-xl border-2 px-5 text-sm font-semibold transition active:scale-[0.97]",
                active ? "text-white shadow-md" : "bg-card hover:bg-muted",
              )}
              style={active ? { backgroundColor: c.color, borderColor: c.color } : { borderColor: `${c.color}55` }}
            >
              {!active && <span className="size-2.5 rounded-full" style={{ backgroundColor: c.color }} />}
              {c.name}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed py-16 text-center text-muted-foreground">No products found.</div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
          {filtered.map((p) => {
            const c = p.category_id ? catName.get(p.category_id) : null;
            const color = c?.color ?? "#64748b";
            const low = p.track_inventory && p.stock <= p.min_stock;
            return (
              <div
                key={p.id}
                className={cn(
                  "group relative flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm transition hover:border-primary/60 hover:shadow-md",
                  p.status !== "active" && "opacity-60",
                )}
              >
                <button onClick={() => setEditing(p)} className="text-left" aria-label={`Edit ${p.name}`}>
                  <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden" style={{ backgroundColor: `${color}1f` }}>
                    {p.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image_url} alt="" className="size-full object-cover" loading="lazy" />
                    ) : (
                      <span className="text-4xl font-semibold" style={{ color }}>{p.name.slice(0, 1)}</span>
                    )}
                    {p.eligible_levels.length < 3 && (
                      <Badge className="absolute left-2 top-2 bg-amber-500 text-white hover:bg-amber-500">{levelText(p.eligible_levels)}</Badge>
                    )}
                    {p.status !== "active" && (
                      <span className={cn("absolute right-2 top-2 rounded-full px-2.5 py-1 text-xs font-medium capitalize", STATUS_STYLE[p.status])}>{p.status}</span>
                    )}
                  </div>
                  <div className="space-y-1 p-3 pb-2">
                    <p className="line-clamp-2 text-sm font-medium leading-snug">{p.name}</p>
                    <p className="tabular text-base font-semibold text-primary">{formatBHD(p.price_fils)}</p>
                  </div>
                </button>
                <div className="mt-auto flex items-center justify-between gap-1 px-3 pb-3">
                  <button
                    onClick={() => setStockTarget({ id: p.id, name: p.name, stock: p.stock, track_inventory: p.track_inventory })}
                    className={cn(
                      "flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition hover:bg-muted",
                      p.track_inventory && p.stock <= 0 && "border-destructive/50 text-destructive",
                      low && p.stock > 0 && "border-amber-500/60 text-amber-700 dark:text-amber-300",
                    )}
                  >
                    <Boxes className="size-3.5" />
                    {p.track_inventory ? (p.stock <= 0 ? "Sold out" : `${p.stock} left`) : "No count"}
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="size-9" aria-label={`Actions for ${p.name}`}><MoreHorizontal /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => setEditing(p)}><Pencil /> Edit</DropdownMenuItem>
                      {p.status === "active" && <DropdownMenuItem onClick={() => changeStatus(p, "inactive")}><EyeOff /> Hide from cashier</DropdownMenuItem>}
                      {p.status !== "active" && <DropdownMenuItem onClick={() => changeStatus(p, "active")}>{p.status === "archived" ? <ArchiveRestore /> : <Eye />} {p.status === "archived" ? "Restore" : "Show in cashier"}</DropdownMenuItem>}
                      {p.status !== "archived" && <DropdownMenuItem onClick={() => setConfirm({ kind: "archive", product: p })}><Archive /> Archive</DropdownMenuItem>}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => setConfirm({ kind: "delete", product: p })}><Trash2 /> Delete</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            );
          })}
          <button
            onClick={() => setCreating(true)}
            className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed text-sm font-medium text-muted-foreground transition hover:border-primary hover:text-primary"
          >
            <Plus className="size-8" /> Add product
          </button>
        </div>
      )}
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

      <StockDialog product={stockTarget} onClose={() => setStockTarget(null)} />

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
