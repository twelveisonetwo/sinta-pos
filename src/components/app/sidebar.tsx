"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "./nav";
import type { CurrentUser } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ThemeToggle } from "./theme-toggle";
import { signOut } from "@/app/login/actions";

function NavLinks({ user, compact, onNavigate }: { user: CurrentUser; compact: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-1 flex-col gap-1">
      {NAV_ITEMS.filter((i) => i.roles.includes(user.role)).map((item) => {
        const active = pathname === item.href || pathname.startsWith(item.href + "/");
        const link = (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              "flex h-11 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
              compact && "justify-center px-0",
              active
                ? "bg-sidebar-primary text-sidebar-primary-foreground"
                : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            )}
          >
            <item.icon className="size-5 shrink-0" />
            {!compact && <span>{item.label}</span>}
            {compact && <span className="sr-only">{item.label}</span>}
          </Link>
        );
        return compact ? (
          <Tooltip key={item.href}>
            <TooltipTrigger asChild>{link}</TooltipTrigger>
            <TooltipContent side="right">{item.label}</TooltipContent>
          </Tooltip>
        ) : (
          link
        );
      })}
    </nav>
  );
}

function UserBlock({ user, compact }: { user: CurrentUser; compact: boolean }) {
  const initials = user.fullName.split(/\s+/).map((s) => s[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className={cn("flex items-center gap-2 border-t border-sidebar-border pt-3 text-sidebar-foreground", compact ? "flex-col" : "")}>
      <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
        {initials}
      </div>
      {!compact && (
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{user.fullName}</p>
          <p className="text-xs capitalize text-sidebar-foreground/60">{user.role}</p>
        </div>
      )}
      <ThemeToggle />
      <form action={signOut}>
        <Button variant="ghost" size="icon" type="submit" aria-label="Sign out" className="hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
          <LogOut className="size-5" />
        </Button>
      </form>
    </div>
  );
}

function Brand({ compact }: { compact: boolean }) {
  return (
    <div className={cn("mb-6 flex items-center gap-2 px-1", compact && "justify-center")}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="" className="size-10 shrink-0 rounded-full ring-1 ring-sidebar-primary/40" />
      {!compact && (
        <div className="leading-tight">
          <span className="font-display block text-xl">School POS</span>
          <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-sidebar-primary">Cashier &amp; Stock</span>
        </div>
      )}
    </div>
  );
}

export function Sidebar({ user }: { user: CurrentUser }) {
  return (
    <>
      {/* iPad: icon rail. Laptop: full sidebar. */}
      <aside className="no-print sticky top-0 hidden h-dvh w-[72px] shrink-0 flex-col border-r bg-sidebar p-3 md:flex xl:hidden">
        <Brand compact />
        <NavLinks user={user} compact />
        <UserBlock user={user} compact />
      </aside>
      <aside className="no-print sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r bg-sidebar p-4 xl:flex">
        <Brand compact={false} />
        <NavLinks user={user} compact={false} />
        <UserBlock user={user} compact={false} />
      </aside>
    </>
  );
}

export function MobileNav({ user }: { user: CurrentUser }) {
  const [open, setOpen] = useState(false);
  return (
    <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur md:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Open menu">
            <Menu className="size-5" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="flex w-72 flex-col bg-sidebar p-4 text-sidebar-foreground">
          <SheetHeader className="p-0">
            <SheetTitle className="sr-only">Menu</SheetTitle>
          </SheetHeader>
          <Brand compact={false} />
          <NavLinks user={user} compact={false} onNavigate={() => setOpen(false)} />
          <UserBlock user={user} compact={false} />
        </SheetContent>
      </Sheet>
      <span className="font-display text-lg">School POS</span>
    </header>
  );
}
