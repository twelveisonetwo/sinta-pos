import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getSettings } from "@/lib/settings";
import { productImageUrl } from "@/lib/images";
import { PageHeader } from "@/components/app/page-header";
import { ReservationsBoard, type ReservationRow } from "./reservations-board";

export const metadata = { title: "Reservations" };

function twoWeeksAgo() {
  return new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
}

export default async function ReservationsPage() {
  await requireUser();
  const supabase = await createClient();
  const since = twoWeeksAgo();
  const [{ data, error }, { data: products }, settings] = await Promise.all([
    supabase
      .from("reservations_view")
      .select("id, code, product_id, product_name, image_path, quantity, price_fils, customer_name, customer_grade, customer_section, scheduled_at, hold_until, status, effective_status, receipt_number, sale_id, notes, cancel_reason, created_at, created_by_name")
      .or(`status.in.(reserved,paid),created_at.gte.${since}`)
      .order("scheduled_at", { ascending: true, nullsFirst: false })
      .limit(300),
    supabase.from("products").select("id, name, price_fils, eligible_levels, category_id").eq("status", "active").order("name"),
    getSettings(),
  ]);
  if (error) throw new Error(error.message);
  const rows = (data ?? []).map((r) => ({ ...r, price_fils: Number(r.price_fils), image_url: productImageUrl(r.image_path) })) as ReservationRow[];
  return (
    <main className="flex-1 p-4 md:p-6 lg:p-8">
      <PageHeader title="Reservations" description="Book a service for a time. Unpaid bookings expire when their hold time runs out." />
      <ReservationsBoard
        rows={rows}
        products={(products ?? []).map((p) => ({ ...p, price_fils: Number(p.price_fils) }))}
        grades={settings.school.grades}
      />
    </main>
  );
}
