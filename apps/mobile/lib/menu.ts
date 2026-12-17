import type {Href} from "expo-router";
export interface MenuItem {
  href: Href;
  label: string;
  adminOnly?: boolean;
}

export const MODULES: MenuItem[] = [
  { href: "/tasks", label: "Tasks" },
  { href: "/b2b-referrals", label: "B2B & Referrals", adminOnly: true },
  { href: "/subcontractors", label: "Subcontractors", adminOnly: true },
  { href: "/real-estate", label: "Real Estate & Strata", adminOnly: true },
  { href: "/automation-settings", label: "Automation & Messaging", adminOnly: true },
  { href: "/reports", label: "Forms & Certificates", adminOnly: true },
  { href: "/team", label: "Team/Staff", adminOnly: true },
  { href: "/timesheet", label: "My Timesheet" },
  { href: "/sales/inventory", label: "Inventory" },
  { href: "/sales/price-book", label: "Price Book" },
  { href: "/sales/clients", label: "Clients" },
  { href: "/more/quotes-invoices", label: "Quotes & Invoices" },
  { href: "/channels", label: "Channels" },
];

// Not explicitly called out in the latest tab bar spec, but nothing built
// this session should quietly lose its only way in - kept here rather than
// deleted. Flag with the user if any of these should actually move or go.
export const OTHER: MenuItem[] = [
  { href: "/schedule", label: "Schedule / Dispatch", adminOnly: true },
  { href: "/inbox", label: "Inbox", adminOnly: true },
  { href: "/marketing/google-posts", label: "Google Posts", adminOnly: true },
  { href: "/marketing/blog-posts", label: "Blog Posts", adminOnly: true },
  { href: "/compliance", label: "Compliance (tickets, licences, insurances)" },
  { href: "/knowledge", label: "Knowledge Base" },
  { href: "/notes", label: "Notes" },
  { href: "/ui-settings", label: "UI Settings" },
];

