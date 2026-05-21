"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type NavLink = { href: string; label: string };
type NavSection = { title?: string; links: NavLink[] };

const NAV_SECTIONS: NavSection[] = [
  {
    links: [
      { href: "/", label: "Login App" },
      { href: "/charts", label: "Charts" },
    ],
  },
  {
    title: "Testing Platform",
    links: [
      { href: "/test-plans", label: "Create Test Plans & Test Cases" },
      { href: "/test-suites", label: "Test Suites" },
      { href: "/test-runs", label: "Test Runs" },
      { href: "/testing-reports", label: "Testing reports" },
      { href: "/configurations", label: "Configurations" },
    ],
  },
  {
    title: "OpenClaw",
    links: [
      { href: "/openclaw", label: "OpenClaw Runner" },
      { href: "/openclaw/reports", label: "OpenClaw Reports" },
      { href: "/openclaw/findings", label: "QA Findings" },
      { href: "/openclaw/docs", label: "Documentation" },
      { href: "/openclaw/models", label: "OpenClaw config" },
    ],
  },
];

function isLinkActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === href;
  if (href === "/openclaw") {
    return pathname === "/openclaw";
  }
  return pathname.startsWith(href);
}

export default function AppSideNav() {
  const pathname = usePathname();

  return (
    <aside className="app-side-nav" aria-label="App navigation">
      <Link className="app-side-nav-brand" href="/">
        django-login-app
      </Link>
      <nav className="app-side-nav-links">
        {NAV_SECTIONS.map((section, sectionIdx) => (
          <div className="app-side-nav-section" key={section.title || `section-${sectionIdx}`}>
            {section.title ? (
              <>
                <hr className="app-side-nav-divider" aria-hidden="true" />
                <h2 className="app-side-nav-section-title">{section.title}</h2>
              </>
            ) : null}
            {section.links.map((link) => {
              const isActive = isLinkActive(pathname, link.href);
              return (
                <span className="app-side-nav-link-wrap" key={link.href}>
                  <Link
                    aria-current={isActive ? "page" : undefined}
                    className={isActive ? "app-side-nav-link active" : "app-side-nav-link"}
                    href={link.href}
                  >
                    {link.label}
                  </Link>
                </span>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}
