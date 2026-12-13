import { requireAdmin } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "@/components/app/page-header";
import { SETTINGS_TABS } from "./tabs";
import { SettingsForms } from "./settings-forms";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requireAdmin();
  const settings = await getSettings();
  return (
    <main className="flex-1 p-4 md:p-6 lg:p-8">
      <PageHeader title="Settings" description="Receipt details, school grades, tax, stock rules and the cashier screen." tabs={SETTINGS_TABS} activeTab="/settings" />
      <SettingsForms settings={settings} />
    </main>
  );
}
