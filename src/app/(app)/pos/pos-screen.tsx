"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, Boxes, Check, Hand, MonitorSmartphone, Minus, Plus, Search, ShoppingCart, Tag, Trash2, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { formatBHD } from "@/lib/money";
import {
  addToCart, calculateTotals, isEligible, lineTotal, removeFromCart, setQuantity, stockProblem,
  type CartLine, type CartProduct, type SchoolLevel,
} from "@/lib/cart";
import { LEVEL_LABELS, type AppSettings } from "@/lib/types";
import { PaymentDialog } from "./payment-dialog";
import { DiscountDialog } from "./discount-dialog";
import { StockDialog, type StockTarget } from "@/components/app/stock-dialog";
import { useCustomerDisplayBroadcast, type CustomerPick, type DisplayState } from "@/lib/customer-display";

export interface PosProduct extends CartProduct {
  image_url: string | null;
  category_id: string | null;
  min_stock: number;
}

interface Props {
  products: PosProduct[];
  categories: { id: string; name: string; color: string }[];
  settings: AppSettings;
  isAdmin: boolean;
  cashierName: string;
  userId: string;
  reservation: PosReservation | null;
}

export interface PosReservation {
  id: string;
  code: string;
  productId: string;
  quantity: number;
  name: string;
  grade: string;
  section: string;
}

export interface StudentInfo {
  name: string;
  grade: string;
  section: string;
}

export function PosScreen({ products, categories, settings, isAdmin, cashierName, userId, reservation }: Props) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  // Paying for a reservation: start with its item and student filled in.
  const [paying4, setPaying4] = useState<PosReservation | null>(reservation);
  const [lines, setLines] = useState<CartLine[]>(() => {
    const p = reservation && products.find((x) => x.id === reservation.productId);
    return p && reservation ? addToCart([], p, reservation.quantity) : [];
  });
  const [discount, setDiscount] = useState(0);
  const [student, setStudent] = useState<StudentInfo>(
    reservation ? { name: reservation.name, grade: reservation.grade, section: reservation.section } : { name: "", grade: "", section: "" },
  );
  const [paying, setPaying] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [cartOpen, setCartOpen] = useState(false); // phones only
  const [stockMode, setStockMode] = useState(false);
  const [stockTarget, setStockTarget] = useState<StockTarget | null>(null);

  const grades = settings.school.grades;
  const level: SchoolLevel | null = grades.find((g) => g.grade === student.grade)?.level ?? null;
  const requireStudent = settings.school.require_student_info;
  const allowNegative = settings.inventory.allow_negative_stock;
  const canDiscount = isAdmin || settings.pos.allow_cashier_discount;

  // Keep cart products fresh after a refresh (prices / stock).
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const freshLines = useMemo(
    () => lines.filter((l) => byId.has(l.product.id)).map((l) => ({ ...l, product: byId.get(l.product.id)! })),
    [lines, byId],
  );
  const totals = calculateTotals(freshLines, discount, settings.tax);

  // Second screen for the customer (/display on another device).
  const [lastPaid, setLastPaid] = useState<Extract<DisplayState, { status: "paid" }> | null>(null);
  const displayState = useMemo<DisplayState>(() => {
    if (freshLines.length > 0) {
      return {
        status: "cart",
        lines: freshLines.map((l) => ({ productId: l.product.id, name: l.product.name, quantity: l.quantity, lineTotal: lineTotal(l) })),
        subtotal: totals.subtotal, discount: totals.discount, total: totals.total, studentName: student.name.trim(),
      };
    }
    return lastPaid ?? { status: "idle" };
  }, [freshLines, totals.subtotal, totals.discount, totals.total, student.name, lastPaid]);
  // What the customer tapped on their screen: productId -> how many taps.
  // Only the cashier can turn a pick into a cart line.
  const [picks, setPicks] = useState<Map<string, number>>(new Map());
  const onPick = useCallback(
    ({ productId }: CustomerPick) => {
      if (!byId.has(productId)) return;
      setPicks((m) => new Map(m).set(productId, (m.get(productId) ?? 0) + 1));
    },
    [byId],
  );
  useCustomerDisplayBroadcast(userId, displayState, onPick);
  function dropPick(productId: string, all = false) {
    setPicks((m) => {
      const n = m.get(productId) ?? 0;
      if (n === 0) return m;
      const next = new Map(m);
      if (all || n <= 1) next.delete(productId);
      else next.set(productId, n - 1);
      return next;
    });
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter(
      (p) =>
        (category === "all" || p.category_id === category) &&
        (!q || p.name.toLowerCase().includes(q) || (p.sku ?? "").toLowerCase().includes(q)),
    );
  }, [products, query, category]);

  const ineligibleLines = level ? freshLines.filter((l) => !isEligible(l.product, level)) : [];
  const stockIssues = freshLines.map((l) => stockProblem(l, allowNegative)).filter(Boolean) as string[];
  const studentMissing = requireStudent && (!student.name.trim() || !student.grade || !student.section.trim());

  const blockers: string[] = [];
  if (freshLines.length === 0) blockers.push("Add items to the cart");
  if (studentMissing) blockers.push("Enter the student's name, grade and section");
  if (ineligibleLines.length) blockers.push(`Not for ${LEVEL_LABELS[level!].toLowerCase()}: ${ineligibleLines.map((l) => l.product.name).join(", ")}`);
  blockers.push(...stockIssues);

  function add(p: PosProduct) {
    if (stockMode) {
      setStockTarget({ id: p.id, name: p.name, stock: p.stock, track_inventory: p.track_inventory });
      return;
    }
    if (level && !isEligible(p, level)) {
      toast.error(`${p.name} is for ${p.eligible_levels.map((l) => LEVEL_LABELS[l]).join(", ")} only`);
      return;
    }
    const inCart = freshLines.find((l) => l.product.id === p.id)?.quantity ?? 0;
    if (p.track_inventory && !allowNegative && inCart + 1 > p.stock) {
      toast.error(p.stock <= 0 ? `${p.name} is out of stock` : `Only ${p.stock} ${p.name} left`);
      return;
    }
    setLines((ls) => addToCart(ls, p));
    dropPick(p.id);
  }

  function resetSale() {
    if (paying4) {
      setPaying4(null);
      router.replace("/pos");
    }
    setLines([]);
    setPicks(new Map());
    setDiscount(0);
    setStudent({ name: "", grade: "", section: "" });
  }

  const cartPanel = (
    <CartPanel
      lines={freshLines}
      totals={totals}
      taxLabel={settings.tax.label}
      taxInclusive={settings.tax.inclusive}
      student={student}
      setStudent={setStudent}
      grades={grades}
      level={level}
      requireStudent={requireStudent}
      canDiscount={canDiscount}
      blockers={blockers}
      onQty={(id, q) => {
        const p = byId.get(id);
        if (p && p.track_inventory && !allowNegative && q > p.stock) {
          toast.error(`Only ${Math.max(0, p.stock)} ${p.name} left`);
          q = Math.max(1, p.stock);
        }
        setLines((ls) => setQuantity(ls, id, q));
      }}
      onRemove={(id) => setLines((ls) => removeFromCart(ls, id))}
      onClear={() => setConfirmClear(true)}
      onDiscount={() => setDiscountOpen(true)}
      onCharge={() => {
        setCartOpen(false);
        setPaying(true);
      }}
      ineligibleIds={new Set(ineligibleLines.map((l) => l.product.id))}
    />
  );

  return (
    <div className="flex h-dvh min-h-0 flex-1 flex-col md:flex-row">
      {/* Product area */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="space-y-3 border-b bg-background p-3 md:p-4">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or SKU"
                className="h-12 rounded-lg pl-10 text-base"
                aria-label="Search products"
              />
              {query && (
                <button
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground hover:bg-muted"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            {isAdmin && (
              <Button
                variant={stockMode ? "default" : "outline"}
                className="h-12 rounded-lg px-4"
                onClick={() => setStockMode((m) => !m)}
                aria-pressed={stockMode}
              >
                {stockMode ? <Check className="size-5" /> : <Boxes className="size-5" />}
                <span className="hidden sm:inline">{stockMode ? "Done" : "Edit stock"}</span>
              </Button>
            )}
            <Button variant="outline" className="h-12 rounded-lg px-3" asChild>
              <a href="/display" target="_blank" rel="noopener" aria-label="Open the customer screen" title="Customer screen">
                <MonitorSmartphone className="size-5" />
              </a>
            </Button>
            <div className="hidden text-right text-xs text-muted-foreground lg:block">
              <p>Cashier</p>
              <p className="font-medium text-foreground">{cashierName}</p>
            </div>
          </div>
          {paying4 && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-gold/60 bg-gold/10 px-4 py-3 text-sm">
              <span>Taking payment for reservation <b>{paying4.code}</b> · {paying4.name}</span>
              <button className="text-muted-foreground hover:text-foreground" onClick={() => { setPaying4(null); router.replace("/pos"); }}>Not now</button>
            </div>
          )}
          {picks.size > 0 && !stockMode && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gold bg-gold/15 px-3 py-2.5 text-sm">
              <span className="flex items-center gap-1.5 font-medium">
                <Hand className="size-4 animate-pulse text-gold" /> Customer picked:
              </span>
              {[...picks].map(([id, n]) => {
                const p = byId.get(id);
                if (!p) return null;
                return (
                  <span key={id} className="flex items-center overflow-hidden rounded-md border border-gold/70 bg-background">
                    <button className="px-3 py-1.5 font-medium hover:bg-gold/20" onClick={() => add(p)} title="Add to the cart">
                      <Plus className="mr-1 inline size-3.5" />
                      {p.name}
                      {n > 1 && <span className="ml-1 text-muted-foreground">×{n}</span>}
                    </button>
                    <button className="border-l border-gold/50 px-2 py-1.5 text-muted-foreground hover:text-foreground" onClick={() => dropPick(id, true)} aria-label={`Dismiss ${p.name}`}>
                      <X className="size-3.5" />
                    </button>
                  </span>
                );
              })}
              <button className="ml-auto text-xs text-muted-foreground hover:text-foreground" onClick={() => setPicks(new Map())}>Clear</button>
            </div>
          )}
          {stockMode && (
            <div className="flex items-center gap-2 rounded-lg bg-primary/10 px-4 py-3 text-sm font-medium text-primary">
              <Boxes className="size-4" /> Tap any product to set how many you have. Tap Done when finished.
            </div>
          )}
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <CategoryChip active={category === "all"} onClick={() => setCategory("all")} color="#64748b">
              All
            </CategoryChip>
            {categories.map((c) => (
              <CategoryChip key={c.id} active={category === c.id} onClick={() => setCategory(c.id)} color={c.color}>
                {c.name}
              </CategoryChip>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 pb-28 md:p-4 md:pb-4">
          {filtered.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 py-16 text-muted-foreground">
              <Search className="size-8" />
              <p>No products match.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {filtered.map((p) => {
                const cat = categories.find((c) => c.id === p.category_id);
                const blocked = !stockMode && level !== null && !isEligible(p, level);
                const out = !stockMode && p.track_inventory && !allowNegative && p.stock <= 0;
                const low = p.track_inventory && p.stock > 0 && p.stock <= Math.max(3, p.min_stock);
                const inCart = freshLines.find((l) => l.product.id === p.id)?.quantity ?? 0;
                const picked = !stockMode && (picks.get(p.id) ?? 0) > 0;
                return (
                  <button
                    key={p.id}
                    onClick={() => add(p)}
                    disabled={blocked || out}
                    className={cn(
                      "group relative flex flex-col overflow-hidden rounded-lg border bg-card text-left transition",
                      "active:scale-[0.98] enabled:hover:border-gold",
                      "disabled:cursor-not-allowed disabled:opacity-45",
                      inCart > 0 && "border-primary ring-2 ring-primary/30",
                      picked && "border-gold ring-4 ring-gold/60",
                      stockMode && "border-dashed border-primary/60",
                    )}
                  >
                    <div
                      className="relative flex aspect-[4/3] items-center justify-center overflow-hidden"
                      style={{ backgroundColor: `${cat?.color ?? "#0f766e"}1f` }}
                    >
                      {p.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.image_url} alt="" className="size-full object-cover" loading="lazy" />
                      ) : (
                        <span className="text-3xl font-semibold" style={{ color: cat?.color ?? "#0f766e" }}>
                          {p.name.slice(0, 1)}
                        </span>
                      )}
                      {p.track_inventory && (
                        <span
                          className={cn(
                            "absolute bottom-2 right-2 rounded-full px-2.5 py-1 text-xs font-semibold shadow-sm",
                            p.stock <= 0 ? "bg-destructive text-white" : low ? "bg-gold text-gold-foreground" : "bg-background/90 text-foreground",
                          )}
                        >
                          {p.stock <= 0 ? "Sold out" : `${p.stock} left`}
                        </span>
                      )}
                      {stockMode && !p.track_inventory && (
                        <span className="absolute bottom-2 right-2 rounded-full bg-background/90 px-2.5 py-1 text-xs font-medium text-muted-foreground shadow-sm">
                          No count
                        </span>
                      )}
                      {inCart > 0 && (
                        <span className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground shadow">
                          {inCart}
                        </span>
                      )}
                      {p.eligible_levels.length < 3 && (
                        <Badge className="absolute left-2 top-2 rounded-sm bg-gold text-gold-foreground hover:bg-gold">
                          {p.eligible_levels.map((l) => (l === "elementary" ? "Elem" : l === "middle" ? "Middle" : "High")).join(" + ")} only
                        </Badge>
                      )}
                      {picked && (
                        <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-gold px-2.5 py-1 text-xs font-semibold text-gold-foreground shadow">
                          <Hand className="size-3.5" /> Customer wants
                        </span>
                      )}
                      {blocked && (
                        <div className="absolute inset-0 flex items-center justify-center bg-background/60">
                          <Ban className="size-8 text-destructive" />
                        </div>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col gap-1 p-3">
                      <p className="line-clamp-2 text-sm font-medium leading-snug">{p.name}</p>
                      <div className="mt-auto flex items-end justify-between gap-2">
                        <span className="tabular text-base font-semibold text-primary">{formatBHD(p.price_fils)}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Cart: side panel on iPad / laptop */}
      <aside className="hidden h-dvh w-[340px] shrink-0 flex-col border-l bg-card md:flex lg:w-[380px] xl:w-[420px]">
        {cartPanel}
      </aside>

      {/* Phones: bottom bar + sheet */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 p-3 backdrop-blur md:hidden">
        <Button className="h-14 w-full justify-between text-base" onClick={() => setCartOpen(true)}>
          <span className="flex items-center gap-2">
            <ShoppingCart className="size-5" /> {totals.itemCount} items
          </span>
          <span className="tabular">{formatBHD(totals.total)}</span>
        </Button>
      </div>
      <Sheet open={cartOpen} onOpenChange={setCartOpen}>
        <SheetContent side="bottom" className="flex h-[92dvh] flex-col p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Cart</SheetTitle>
          </SheetHeader>
          {cartPanel}
        </SheetContent>
      </Sheet>

      <PaymentDialog
        open={paying}
        onOpenChange={setPaying}
        lines={freshLines}
        totals={totals}
        student={student}
        level={level}
        quickCash={settings.pos.quick_cash_fils}
        receiptSettings={settings}
        cashierName={cashierName}
        reservationId={paying4?.id ?? null}
        onCompleted={(r) => {
          setLastPaid({
            status: "paid", total: r.totalFils, received: r.receivedFils, change: r.changeFils,
            // Same numbers the database just confirmed, shown on the customer screen.
            receipt: {
              business: settings.business, taxLabel: settings.tax.label, receiptNumber: r.receiptNumber,
              createdAt: new Date().toISOString(), cashier: cashierName,
              student: { name: student.name.trim() || null, grade: student.grade || null, section: student.section.trim() || null },
              items: freshLines.map((l) => ({ name: l.product.name, quantity: l.quantity, unitPrice: l.product.price_fils, lineTotal: lineTotal(l) })),
              subtotal: totals.subtotal, discount: totals.discount, tax: totals.tax, taxInclusive: settings.tax.inclusive,
              total: r.totalFils, received: r.receivedFils, change: r.changeFils, status: "completed", refunded: 0,
            },
          });
          resetSale();
          router.refresh();
        }}
        onPriceChanged={() => router.refresh()}
      />
      <StockDialog
        product={stockTarget}
        onClose={() => setStockTarget(null)}
        onSaved={() => router.refresh()}
      />
      <DiscountDialog
        open={discountOpen}
        onOpenChange={setDiscountOpen}
        subtotal={totals.subtotal}
        value={discount}
        onApply={setDiscount}
      />
      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear this sale?</AlertDialogTitle>
            <AlertDialogDescription>All items, the discount and the student details will be removed.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction onClick={resetSale} className="bg-destructive text-white hover:bg-destructive/90">
              Clear
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function CategoryChip({ active, onClick, color, children }: { active: boolean; onClick: () => void; color: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex h-11 shrink-0 items-center gap-2 rounded-md border px-5 text-sm font-medium tracking-wide transition active:scale-[0.97]",
        active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary/40",
      )}
      >
      {!active && <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} />}
      {children}
    </button>
  );
}

function CartPanel(props: {
  lines: CartLine[];
  totals: ReturnType<typeof calculateTotals>;
  taxLabel: string;
  taxInclusive: boolean;
  student: StudentInfo;
  setStudent: (s: StudentInfo) => void;
  grades: AppSettings["school"]["grades"];
  level: SchoolLevel | null;
  requireStudent: boolean;
  canDiscount: boolean;
  blockers: string[];
  ineligibleIds: Set<string>;
  onQty: (id: string, q: number) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onDiscount: () => void;
  onCharge: () => void;
}) {
  const { lines, totals, student, setStudent, grades, level } = props;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Student */}
      <div className="space-y-2 border-b p-4">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <UserRound className="size-4" /> Student {props.requireStudent && <span className="text-destructive">*</span>}
          </p>
          {level && <Badge variant="secondary">{LEVEL_LABELS[level]}</Badge>}
        </div>
        <Input
          placeholder="Student name"
          value={student.name}
          onChange={(e) => setStudent({ ...student, name: e.target.value })}
          className="h-11"
          aria-label="Student name"
          maxLength={120}
        />
        <div className="grid grid-cols-2 gap-2">
          <Select value={student.grade} onValueChange={(v) => setStudent({ ...student, grade: v })}>
            <SelectTrigger className="h-11 w-full" aria-label="Grade">
              <SelectValue placeholder="Grade" />
            </SelectTrigger>
            <SelectContent>
              {grades.map((g) => (
                <SelectItem key={g.grade} value={g.grade} className="py-2.5">
                  {g.grade}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            placeholder="Section"
            value={student.section}
            onChange={(e) => setStudent({ ...student, section: e.target.value })}
            className="h-11"
            aria-label="Section"
            maxLength={40}
          />
        </div>
      </div>

      {/* Lines */}
      <div className="flex items-center justify-between px-4 pb-1 pt-3">
        <p className="text-sm font-semibold">Cart · {totals.itemCount} items</p>
        {lines.length > 0 && (
          <Button variant="ghost" size="sm" onClick={props.onClear} className="text-destructive hover:text-destructive">
            <Trash2 /> Clear
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        {lines.length === 0 ? (
          <div className="flex h-full min-h-32 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <ShoppingCart className="size-8" />
            Tap a product to add it
          </div>
        ) : (
          <ul className="divide-y">
            {lines.map((l) => (
              <li key={l.product.id} className={cn("px-2 py-3", props.ineligibleIds.has(l.product.id) && "bg-destructive/5")}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{l.product.name}</p>
                    <p className="tabular text-xs text-muted-foreground">{formatBHD(l.product.price_fils)} each</p>
                    {props.ineligibleIds.has(l.product.id) && (
                      <p className="text-xs text-destructive">Not available for {LEVEL_LABELS[level!].toLowerCase()}</p>
                    )}
                  </div>
                  <p className="tabular text-sm font-semibold">{formatBHD(lineTotal(l))}</p>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <div className="flex items-center gap-1">
                    <Button variant="outline" size="icon" className="size-10" onClick={() => props.onQty(l.product.id, l.quantity - 1)} aria-label="Decrease quantity">
                      <Minus />
                    </Button>
                    <Input
                      value={l.quantity}
                      inputMode="numeric"
                      onChange={(e) => {
                        const n = parseInt(e.target.value.replace(/\D/g, ""), 10);
                        if (!Number.isNaN(n) && n > 0) props.onQty(l.product.id, n);
                      }}
                      className="tabular h-10 w-14 text-center"
                      aria-label={`Quantity of ${l.product.name}`}
                    />
                    <Button variant="outline" size="icon" className="size-10" onClick={() => props.onQty(l.product.id, l.quantity + 1)} aria-label="Increase quantity">
                      <Plus />
                    </Button>
                  </div>
                  <Button variant="ghost" size="icon" className="size-10 text-muted-foreground hover:text-destructive" onClick={() => props.onRemove(l.product.id)} aria-label={`Remove ${l.product.name}`}>
                    <Trash2 />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Totals */}
      <div className="space-y-3 border-t bg-muted/30 p-4">
        <dl className="space-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="tabular">{formatBHD(totals.subtotal)}</dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-muted-foreground">Discount</dt>
            <dd className="flex items-center gap-2">
              {props.canDiscount && lines.length > 0 && (
                <button onClick={props.onDiscount} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                  <Tag className="size-3" /> {totals.discount ? "Change" : "Add"}
                </button>
              )}
              <span className="tabular">{totals.discount ? `-${formatBHD(totals.discount)}` : formatBHD(0)}</span>
            </dd>
          </div>
          {totals.tax > 0 && (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                {props.taxLabel} {props.taxInclusive ? "(included)" : ""}
              </dt>
              <dd className="tabular">{formatBHD(totals.tax)}</dd>
            </div>
          )}
          <div className="flex items-baseline justify-between pt-2 text-lg font-semibold">
            <dt>Total</dt>
            <dd className="tabular font-semibold tracking-tight text-3xl text-primary">{formatBHD(totals.total)}</dd>
          </div>
        </dl>
        {props.blockers.length > 0 && lines.length > 0 && (
          <ul className="space-y-0.5 text-xs text-destructive">
            {props.blockers.map((b) => (
              <li key={b}>• {b}</li>
            ))}
          </ul>
        )}
        <Button className="h-14 w-full text-lg font-semibold" disabled={props.blockers.length > 0} onClick={props.onCharge}>
          Charge {formatBHD(totals.total)}
        </Button>
      </div>
    </div>
  );
}
