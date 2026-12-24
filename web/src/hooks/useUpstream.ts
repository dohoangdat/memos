import { useQuery, useQueryClient } from "@tanstack/react-query";
import useCurrentUser from "@/hooks/useCurrentUser";
import { forkFetch } from "@/lib/fork-api";
import { isSuperUser } from "@/utils/user";

/** How far the fork is behind usememos/memos (server/upstream); admins only. */
export interface UpstreamRelease {
  tag: string;
  name: string;
  publishedAt: string;
  prerelease: boolean;
  url: string;
  securityNotes: string[];
}

export interface UpstreamAdvisory {
  id: string;
  cve: string;
  summary: string;
  severity: string;
  publishedAt: string;
  url: string;
  patched: string;
}

export interface UpstreamReport {
  base: string;
  current: string;
  compareUrl: string;
  releases: UpstreamRelease[];
  advisories: UpstreamAdvisory[];
  checkedAt: string;
  error?: string;
}

export const upstreamKeys = { all: ["upstream"] as const };

export function useUpstream() {
  const user = useCurrentUser();
  return useQuery({
    queryKey: upstreamKeys.all,
    enabled: Boolean(isSuperUser(user)),
    staleTime: 6 * 3600 * 1000,
    retry: false,
    queryFn: () => forkFetch<UpstreamReport>("/api/x/upstream"),
  });
}

export function useRefreshUpstream() {
  const queryClient = useQueryClient();
  return async () => {
    const report = await forkFetch<UpstreamReport>("/api/x/upstream?refresh=1");
    queryClient.setQueryData(upstreamKeys.all, report);
    return report;
  };
}

/** What deserves a warning: stable releases ahead of the fork, and advisories since its base. */
export const upstreamAlerts = (report?: UpstreamReport) => {
  const stable = report?.releases.filter((release) => !release.prerelease) ?? [];
  const advisories = report?.advisories ?? [];
  const securityFixes = stable.reduce((sum, release) => sum + release.securityNotes.length, 0);
  return { stable, advisories, securityFixes, latest: stable[0]?.tag, any: stable.length > 0 || advisories.length > 0 };
};
