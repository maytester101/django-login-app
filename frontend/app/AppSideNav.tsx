"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_LINKS = [
  { href: "/", label: "Login App" },
  { href: "/testing-dashboard", label: "Test Analytics" },
  { href: "/test-plans", label: "Create Test Plans & Test Cases" },
  { href: "/test-suites", label: "Test Suites" },
  { href: "/test-runs", label: "Test Runs" },
  { href: "/testing-reports", label: "Testing reports" },
  { href: "/configurations", label: "Configurations" },
];

export default function AppSideNav() {
  const pathname = usePathname();

  return (
    <aside className="app-side-nav" aria-label="App navigation">
      <Link className="app-side-nav-brand" href="/">
        django-login-app
      </Link>
      <nav className="app-side-nav-links">
        {NAV_LINKS.map((link, index) => {
          const isActive =
            link.href === "/" ? pathname === link.href : pathname.startsWith(link.href);

          return (
            <span className="app-side-nav-link-wrap" key={link.href}>
              <Link
                aria-current={isActive ? "page" : undefined}
                className={isActive ? "app-side-nav-link active" : "app-side-nav-link"}
                href={link.href}
              >
                {link.label}
              </Link>
              {index === 0 ? (
                <>
                  <hr className="app-side-nav-divider" aria-hidden="true" />
                  <h2 className="app-side-nav-section-title">Testing Platform</h2>
                </>
              ) : null}
              {index === NAV_LINKS.length - 1 ? (
                <>
                  <hr className="app-side-nav-divider" aria-hidden="true" />
                  <h2 className="app-side-nav-section-title">OpenClaw</h2>
                </>
              ) : null}
            </span>
          );
        })}
      </nav>
    </aside>
  );
}
