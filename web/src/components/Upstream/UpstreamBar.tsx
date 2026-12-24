import { ShieldAlertIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { upstreamAlerts, useUpstream } from "@/hooks/useUpstream";
import { ROUTES } from "@/router/routes";
import { useTranslate } from "@/utils/i18n";

const DISMISS_KEY = "upstream-bar-dismissed";

/**
 * A slim bar for the admin when usememos/memos has a newer release or a security advisory than
 * the fork knows (fork). Closing it hides it until something new appears.
 */
const UpstreamBar = () => {
  const t = useTranslate();
  const { data: report } = useUpstream();
  const alerts = upstreamAlerts(report);
  const signature = `${alerts.latest ?? ""}|${alerts.advisories.map((advisory) => advisory.id).join(",")}`;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY);
    } catch {
      return null;
    }
  });
  if (!alerts.any || dismissed === signature) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, signature);
    } catch {
      // Hidden for this visit only.
    }
    setDismissed(signature);
  };

  const message =
    alerts.advisories.length > 0
      ? t("upstream.bar-advisories", { n: alerts.advisories.length })
      : t("upstream.bar-release", { version: alerts.latest ?? "", n: alerts.securityFixes });
  return (
    <div role="status" className="border-b border-mu-line bg-mu-well/95">
      <div className="mx-auto flex min-h-9 w-full items-center gap-2 px-3 mu-caption text-mu-text-secondary">
        <ShieldAlertIcon className={alerts.advisories.length > 0 ? "mu-icon-sm shrink-0 text-mu-danger" : "mu-icon-sm shrink-0"} />
        <Link to={`${ROUTES.SETTING}#upstream`} className="min-w-0 flex-1 truncate hover:text-mu-text">
          {message}
        </Link>
        <button type="button" aria-label={t("common.close")} onClick={dismiss} className="rounded-mu-sm p-1 hover:bg-mu-hover mu-focus">
          <XIcon className="mu-icon-xs" />
        </button>
      </div>
    </div>
  );
};

export default UpstreamBar;
