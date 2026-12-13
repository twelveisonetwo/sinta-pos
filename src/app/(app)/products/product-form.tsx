"use client";

import { useState, useTransition } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createClient } from "@/lib/supabase/client";
import { PRODUCT_IMAGE_BUCKET, productImageUrl } from "@/lib/images";
import { filsToDecimalString, parseBHD } from "@/lib/money";
import type { SchoolLevel } from "@/lib/cart";
import { createProduct, updateProduct } from "./actions";
import type { ProductRow } from "./products-table";

const LEVELS: { key: SchoolLevel; label: string }[] = [
  { key: "elementary", label: "Elementary" },
  { key: "middle", label: "Middle school" },
  { key: "high", label: "High school" },
];

interface FormState {
  name: string;
  sku: string;
  description: string;
  category_id: string;
  price: string;
  image_path: string | null;
  status: "active" | "inactive" | "archived";
  min_stock: string;
  track_inventory: boolean;
  opening_stock: string;
  eligible_levels: SchoolLevel[];
}

const EMPTY: FormState = {
  name: "", sku: "", description: "", category_id: "", price: "", image_path: null, status: "active",
  min_stock: "0", track_inventory: true, opening_stock: "0", eligible_levels: ["elementary", "middle", "high"],
};

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  product: ProductRow | null;
  categories: { id: string; name: string }[];
}

export function ProductForm(props: Props) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={props.open} onOpenChange={(o) => !busy && props.onOpenChange(o)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <ProductFormBody key={props.product?.id ?? "new"} {...props} onBusy={setBusy} />
      </DialogContent>
    </Dialog>
  );
}

function ProductFormBody({ onOpenChange, product, categories, onBusy }: Props & { onBusy: (b: boolean) => void }) {
  const [f, setF] = useState<FormState>(() =>
    product
      ? {
          name: product.name, sku: product.sku ?? "", description: product.description ?? "",
          category_id: product.category_id ?? "", price: filsToDecimalString(product.price_fils),
          image_path: product.image_path, status: product.status, min_stock: String(product.min_stock),
          track_inventory: product.track_inventory, opening_stock: "0", eligible_levels: product.eligible_levels,
        }
      : EMPTY,
  );
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const priceFils = parseBHD(f.price);
  const priceInvalid = f.price !== "" && (priceFils === null || priceFils < 0);

  async function upload(file: File) {
    if (!file.type.startsWith("image/")) return void toast.error("Choose an image file");
    if (file.size > 5 * 1024 * 1024) return void toast.error("Image must be smaller than 5 MB");
    setUploading(true);
    try {
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
      const path = `products/${crypto.randomUUID()}.${ext}`;
      const { error } = await createClient().storage.from(PRODUCT_IMAGE_BUCKET).upload(path, file, {
        cacheControl: "31536000", upsert: false, contentType: file.type,
      });
      if (error) throw error;
      set("image_path", path);
    } catch (e) {
      toast.error(`Upload failed: ${(e as Error).message}`);
    } finally {
      setUploading(false);
    }
  }

  function save() {
    setError(null);
    const payload = {
      name: f.name, sku: f.sku, description: f.description, category_id: f.category_id || null, price: f.price,
      image_path: f.image_path, status: f.status, min_stock: f.min_stock || 0, track_inventory: f.track_inventory,
      eligible_levels: f.eligible_levels,
    };
    onBusy(true);
    startTransition(async () => {
      const r = product
        ? await updateProduct(product.id, payload)
        : await createProduct({ ...payload, opening_stock: f.opening_stock || 0 });
      if (r.ok) {
        toast.success(product ? "Product saved" : "Product added");
        onOpenChange(false);
      } else setError(r.error);
      onBusy(false);
    });
  }

  const imageUrl = productImageUrl(f.image_path);

  return (
    <>
        <DialogHeader>
          <DialogTitle>{product ? "Edit product" : "Add product"}</DialogTitle>
          <DialogDescription>Prices are in Bahraini Dinar with three decimals, for example 1.500.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
          <div className="space-y-2">
            <Label>Picture</Label>
            <label className="relative flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border-2 border-dashed text-xs text-muted-foreground hover:bg-muted/50">
              {imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imageUrl} alt="" className="absolute inset-0 size-full object-cover" />
              ) : uploading ? (
                <Loader2 className="size-6 animate-spin" />
              ) : (
                <>
                  <ImagePlus className="size-6" /> Upload
                </>
              )}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) upload(file); e.target.value = ""; }} />
            </label>
            {f.image_path && (
              <Button variant="ghost" size="sm" className="w-full" onClick={() => set("image_path", null)}>
                <X /> Remove picture
              </Button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pname">Name *</Label>
              <Input id="pname" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={120} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pprice">Price (BD) *</Label>
              <Input id="pprice" inputMode="decimal" placeholder="1.500" value={f.price} onChange={(e) => set("price", e.target.value)} aria-invalid={priceInvalid} />
              {priceInvalid && <p className="text-xs text-destructive">Up to 3 decimals, e.g. 0.750</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="psku">SKU / code</Label>
              <Input id="psku" value={f.sku} onChange={(e) => set("sku", e.target.value)} maxLength={64} />
            </div>
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={f.category_id || "none"} onValueChange={(v) => set("category_id", v === "none" ? "" : v)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No category</SelectItem>
                  {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={f.status} onValueChange={(v) => set("status", v as FormState["status"])}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active (shown on cashier)</SelectItem>
                  <SelectItem value="inactive">Disabled (hidden)</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="pdesc">Description</Label>
          <Textarea id="pdesc" rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={1000} />
        </div>

        <div className="space-y-2 rounded-xl border p-4">
          <p className="text-sm font-medium">Who can buy this?</p>
          <div className="flex flex-wrap gap-4">
            {LEVELS.map((l) => (
              <label key={l.key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={f.eligible_levels.includes(l.key)}
                  onCheckedChange={(c) =>
                    set("eligible_levels", c ? [...new Set([...f.eligible_levels, l.key])] : f.eligible_levels.filter((x) => x !== l.key))
                  }
                />
                {l.label}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">For an elementary-only service, tick only Elementary.</p>
        </div>

        <div className="space-y-3 rounded-xl border p-4">
          <label className="flex items-center justify-between gap-4">
            <span>
              <span className="block text-sm font-medium">Track stock</span>
              <span className="text-xs text-muted-foreground">Turn off for services like hairstyles and nails.</span>
            </span>
            <Switch checked={f.track_inventory} onCheckedChange={(v) => set("track_inventory", v)} />
          </label>
          {f.track_inventory && (
            <div className="grid gap-3 sm:grid-cols-2">
              {!product && (
                <div className="space-y-1.5">
                  <Label htmlFor="popen">Starting stock</Label>
                  <Input id="popen" inputMode="numeric" value={f.opening_stock} onChange={(e) => set("opening_stock", e.target.value.replace(/\D/g, ""))} />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="pmin">Low-stock alert at</Label>
                <Input id="pmin" inputMode="numeric" value={f.min_stock} onChange={(e) => set("min_stock", e.target.value.replace(/\D/g, ""))} />
              </div>
              {product && <p className="self-end text-xs text-muted-foreground">Change stock from the Stock tab so every change is recorded.</p>}
            </div>
          )}
        </div>

        {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>Cancel</Button>
          <Button onClick={save} disabled={pending || uploading || !f.name.trim() || priceFils === null || f.eligible_levels.length === 0}>
            {pending && <Loader2 className="animate-spin" />} {product ? "Save changes" : "Add product"}
          </Button>
        </DialogFooter>
    </>
  );
}
