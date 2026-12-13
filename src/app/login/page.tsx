import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; disabled?: string }> }) {
  const user = await getCurrentUser();
  if (user) redirect("/");
  const { next, disabled } = await searchParams;
  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <div className="relative hidden flex-col items-center justify-center gap-6 bg-sidebar p-12 text-sidebar-foreground lg:flex">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="" className="size-40 rounded-full ring-1 ring-sidebar-primary/40" />
        <div className="text-center">
          <p className="font-display text-4xl">School POS</p>
          <p className="mt-2 text-xs font-medium uppercase tracking-[0.3em] text-sidebar-primary">Cashier · Stock · Sales</p>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-10 flex flex-col items-center text-center lg:items-start lg:text-left">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" className="mb-5 size-16 rounded-full lg:hidden" />
          <h1 className="text-4xl">Welcome back</h1>
          <p className="mt-1 text-sm text-muted-foreground">Sign in to open the till.</p>
          <div className="mt-4 h-px w-12 bg-gold" />
        </div>
        {disabled && (
          <p className="mb-4 rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
            This account is disabled. Ask an administrator to re-enable it.
          </p>
        )}
        <LoginForm next={next} />
      </div>
      </div>
    </main>
  );
}
