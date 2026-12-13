import { redirect } from "next/navigation";
import { after } from "next/server";
import { runSheetSyncSafely } from "@/lib/sheets/worker";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { MobileNav, Sidebar } from "@/components/app/sidebar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) {
    // Signed in to Supabase but disabled or without a profile.
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (data.user) {
      await supabase.auth.signOut();
      redirect("/login?disabled=1");
    }
    redirect("/login");
  }
  // Safety net: push any queued Google Sheets updates in the background after each page load.
  after(runSheetSyncSafely);
  return (
    <div className="flex min-h-dvh">
      <Sidebar user={user} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileNav user={user} />
        {children}
      </div>
    </div>
  );
}
