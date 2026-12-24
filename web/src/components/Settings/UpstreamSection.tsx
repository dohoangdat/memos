import { Button } from "@usememos/ui";
import { ExternalLinkIcon, RefreshCwIcon, ShieldAlertIcon } from "lucide-react";
import { useState } from "react";
import { upstreamAlerts, useRefreshUpstream, useUpstream } from "@/hooks/useUpstream";
import { showErrorToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";
import SettingGroup from "./SettingGroup";
import SettingSection from "./SettingSection";

const day = (value: string) => new Date(value).toLocaleDateString();

/** The fork against usememos/memos: newer releases, their security fixes and advisories (fork). */
const UpstreamSection = () => {
  const t = useTranslate();
  const { data: report, isLoading } = useUpstream();
  const refresh = useRefreshUpstream();
  const [refreshing, setRefreshing] = useState(false);
  const alerts = upstreamAlerts(report);

  const check = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : t("common.error-occurred"));
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <SettingSection title={t("setting.upstream.label")} description={t("upstream.description")}>
      <div className="flex flex-wrap items-center gap-2 mu-body text-mu-text">
        <span>
          {t("upstream.base")}: <b>{report?.base ?? "…"}</b>
        </span>
        <span className="text-mu-text-secondary">·</span>
        <span>
          {t("upstream.latest")}: <b>{alerts.latest ?? report?.base ?? "…"}</b>
        </span>
        <Button variant="neutral" size="sm" icon={<RefreshCwIcon />} loading={refreshing} onClick={() => void check()}>
          {t("upstream.check-now")}
        </Button>
        {report && (
          <a href={report.compareUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 mu-caption text-mu-accent">
            {t("upstream.compare")} <ExternalLinkIcon className="mu-icon-xs" />
          </a>
        )}
      </div>
      {report?.error && <p className="mu-caption text-mu-danger">{t("upstream.error", { error: report.error })}</p>}
      {report && (
        <p className="mu-caption text-mu-text-secondary">{t("upstream.checked", { time: new Date(report.checkedAt).toLocaleString() })}</p>
      )}
      {isLoading && <p className="mu-caption text-mu-text-secondary">{t("upstream.checking")}</p>}

      <SettingGroup title={t("upstream.advisories")} description={t("upstream.advisories-description")}>
        {alerts.advisories.length === 0 ? (
          <p className="mu-caption text-mu-text-secondary">{t("upstream.no-advisories")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {alerts.advisories.map((advisory) => (
              <li key={advisory.id} className="flex items-start gap-2 rounded-mu-md border border-mu-danger/40 bg-mu-danger/5 px-3 py-2">
                <ShieldAlertIcon className="mt-0.5 mu-icon-sm shrink-0 text-mu-danger" />
                <div className="min-w-0 flex-1">
                  <a href={advisory.url} target="_blank" rel="noreferrer" className="mu-label text-mu-text hover:underline">
                    {advisory.summary}
                  </a>
                  <p className="mu-caption text-mu-text-secondary">
                    {[
                      advisory.severity,
                      advisory.cve || advisory.id,
                      day(advisory.publishedAt),
                      advisory.patched && `${t("upstream.patched")} ${advisory.patched}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SettingGroup>

      <SettingGroup title={t("upstream.releases")} description={t("upstream.releases-description")}>
        {(report?.releases.length ?? 0) === 0 ? (
          <p className="mu-caption text-mu-text-secondary">{t("upstream.up-to-date")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {report?.releases.map((release) => (
              <li key={release.tag} className="rounded-mu-md border border-mu-line px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <a href={release.url} target="_blank" rel="noreferrer" className="mu-label text-mu-text hover:underline">
                    {release.tag}
                  </a>
                  {release.prerelease && (
                    <span className="rounded-mu-sm bg-mu-well px-1.5 mu-caption text-mu-text-secondary">pre-release</span>
                  )}
                  <span className="mu-caption text-mu-text-secondary">{day(release.publishedAt)}</span>
                  {release.securityNotes.length > 0 && (
                    <span className={cn("rounded-mu-sm px-1.5 mu-caption", "bg-mu-danger/10 text-mu-danger")}>
                      {t("upstream.security-fixes", { n: release.securityNotes.length })}
                    </span>
                  )}
                </div>
                {release.securityNotes.length > 0 && (
                  <ul className="mt-1 list-disc ps-5 mu-caption text-mu-text-secondary">
                    {release.securityNotes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </SettingGroup>
    </SettingSection>
  );
};

export default UpstreamSection;
