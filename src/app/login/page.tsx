import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; disabled?: string }> }) {
  const user = await getCurrentUser();
  if (user) redirect("/");
  const { next, disabled } = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-10 text-center">
          <p className="text-[11px] font-medium uppercase tracking-[0.35em] text-muted-foreground">Glam Glow Go</p>
          <h1 className="mt-3 text-5xl">Welcome back</h1>
          <div className="mx-auto mt-5 h-px w-12 bg-gold" />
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
