import { redirect } from "next/navigation";
import { Store } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; disabled?: string }> }) {
  const user = await getCurrentUser();
  if (user) redirect("/");
  const { next, disabled } = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-br from-primary/10 via-background to-pink-500/10 p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-8 shadow-xl shadow-primary/5">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-3 flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Store className="size-6" />
          </div>
          <h1 className="text-xl font-semibold">School POS</h1>
          <p className="text-sm text-muted-foreground">Sign in to start selling</p>
        </div>
        {disabled && (
          <p className="mb-4 rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
            This account is disabled. Ask an administrator to re-enable it.
          </p>
        )}
        <LoginForm next={next} />
      </div>
    </main>
  );
}
