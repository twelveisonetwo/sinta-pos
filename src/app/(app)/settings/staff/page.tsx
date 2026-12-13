import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/app/page-header";
import { SETTINGS_TABS } from "../tabs";
import { StaffManager, type StaffRow } from "./staff-manager";

export const metadata = { title: "Staff" };

export default async function StaffPage() {
  const me = await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("id, email, full_name, is_active, created_at, roles(key)").order("created_at");
  if (error) throw new Error(error.message);
  const rows: StaffRow[] = (data ?? []).map((p) => ({
    id: p.id, email: p.email, fullName: p.full_name, isActive: p.is_active, createdAt: p.created_at,
    role: (p.roles as unknown as { key: "admin" | "cashier" }).key,
  }));
  return (
    <main className="flex-1 p-4 md:p-6 lg:p-8">
      <PageHeader title="Settings" description="Create cashier and admin logins. Cashiers can only use the cashier screen and see their own sales." tabs={SETTINGS_TABS} activeTab="/settings/staff" />
      <StaffManager rows={rows} meId={me.id} />
    </main>
  );
}
