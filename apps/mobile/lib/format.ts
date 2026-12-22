import type { Client, ClientSite, JobCard } from "@jmssaas/shared";

// Shared by the client detail screen and the job detail screen (which shows
// its client's address inline) so the two don't drift into slightly
// different formatting.
export function formatClientAddress(client: Pick<Client, "address_line1" | "address_line2" | "suburb" | "state" | "postcode">): string | null {
  const parts = [
    client.address_line1,
    client.address_line2,
    [client.suburb, client.state, client.postcode].filter(Boolean).join(" "),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

// Where a job actually is - same rule as desktop's JobDetail: the job's
// chosen site, else the client's main address. A chosen site that isn't on
// this device gives null rather than falling back - that would send someone
// to the wrong place. Rows are matched by id because a useQuery can briefly
// still hold the previous job's.
export function formatJobAddress(
  job: Pick<JobCard, "client_id" | "site_id"> | null | undefined,
  clients: readonly Client[],
  sites: readonly ClientSite[]
): string | null {
  if (!job) return null;
  const source = job.site_id ? sites.find((s) => s.id === job.site_id) : clients.find((c) => c.id === job.client_id);
  return source ? formatClientAddress(source) : null;
}
