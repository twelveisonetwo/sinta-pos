import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { CustomerDisplay } from "./customer-display";

export const metadata = { title: "Customer screen" };

export default async function DisplayPage() {
  const user = await requireUser();
  const settings = await getSettings();
  return <CustomerDisplay userId={user.id} businessName={settings.business.name} />;
}
