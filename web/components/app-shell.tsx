import type { ReactNode } from "react";
import Link from "next/link";
import { ConnectWallet } from "@/components/connect-wallet";

export function AppShell({
  eyebrow,
  title,
  lead,
  back,
  children,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  lead?: ReactNode;
  back?: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <div className="app-sky relative min-h-screen">
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        aria-hidden
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 30%, rgba(255,255,255,0.35) 0.5px, transparent 0.6px), radial-gradient(circle at 70% 60%, rgba(255,255,255,0.25) 0.6px, transparent 0.7px), radial-gradient(circle at 40% 80%, rgba(255,255,255,0.2) 0.5px, transparent 0.6px)",
          backgroundSize: "120px 120px, 180px 180px, 90px 90px",
        }}
      />
      <div className="relative mx-auto flex max-w-3xl flex-col gap-7 px-6 py-10 sm:py-14">
        <header className="flex flex-col gap-4">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
            <div className="min-w-[min(100%,16rem)] flex-1">
              {back ? (
                <Link
                  href={back.href}
                  className="text-xs font-mono uppercase tracking-[0.2em] text-cyan-200/70 no-underline hover:text-amber-200"
                >
                  ← {back.label}
                </Link>
              ) : null}
              {eyebrow ? <p className={`kicker ${back ? "mt-3" : ""}`}>{eyebrow}</p> : null}
              <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                {title}
              </h1>
            </div>
            <div className="shrink-0">
              <ConnectWallet />
            </div>
          </div>
          {lead ? (
            <p className="max-w-prose text-sm leading-relaxed text-zinc-400">
              {lead}
            </p>
          ) : null}
        </header>
        {children}
      </div>
    </div>
  );
}
