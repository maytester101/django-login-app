"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_LINKS = [
  { href: "/", label: "Sign in" },
  { href: "/testing-dashboard", label: "Testing Dashboard" },
  { href: "/test-plans", label: "Create Test Plans & Test Cases" },
  { href: "/test-suites", label: "Test Suites" },
  { href: "/test-runs", label: "Test Runs" },
  { href: "/testing-reports", label: "Testing reports" },
];

export default function AppSideNav() {
  const pathname = usePathname();

  return (
    <aside className="app-side-nav" aria-label="App navigation">
      <Link className="app-side-nav-brand" href="/">
        django-login-app
      </Link>
      <nav className="app-side-nav-links">
        {NAV_LINKS.map((link) => {
          const isActive =
            link.href === "/" ? pathname === link.href : pathname.startsWith(link.href);

          return (
            <Link
              aria-current={isActive ? "page" : undefined}
              className={isActive ? "app-side-nav-link active" : "app-side-nav-link"}
              href={link.href}
              key={link.href}
            >
              {link.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
