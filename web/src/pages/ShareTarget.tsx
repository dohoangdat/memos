import { timestampDate } from "@bufbuild/protobuf/wkt";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Input, Spinner } from "@usememos/ui";
import { FilePlus2Icon, HashIcon, LinkIcon, SearchIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { MemoEditor } from "@/components/MemoEditor";
import RelativeTime from "@/components/RelativeTime";
import { memoServiceClient } from "@/connect";
import { useLocalStorage } from "@/hooks";
import useCurrentUser from "@/hooks/useCurrentUser";
import { memoKeys } from "@/hooks/useMemoQueries";
import { useOrderedTags } from "@/hooks/useTagOrder";
import { useTagCounts } from "@/hooks/useUserQueries";
import { memoSummary } from "@/lib/list-density";
import { OFFLINE_MEMO_PREFIX } from "@/lib/offline/outbox";
import { buildMemoCreatorFilter } from "@/lib/resource-names";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/router/routes";
import { State } from "@/types/proto/api/common_pb";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { useTranslate } from "@/utils/i18n";
import { buildSharedMemoContent, sharedLink } from "@/utils/share-target";

const editTime = (memo: Memo) => Number(memo.updateTime?.seconds ?? 0);
/** Most recently edited first. */
const sortByEdit = (memos: Memo[]) => [...memos].sort((a, b) => editTime(b) - editTime(a));

type Step = { kind: "choose" } | { kind: "new" } | { kind: "append"; name: string };

/** How long the shared page may take to describe itself before the memo goes without it. */
const METADATA_TIMEOUT_MS = 3000;

/**
 * The installed app's share target (see `share_target` in site.webmanifest): another app's
 * share sheet opens `/share?title=…&text=…&url=…`.
 *
 * Fork: adding to a memo you already have comes first, as a compact list of your recent memos
 * with a search field; a new memo is the secondary choice. The shared link's page title and
 * description are fetched (through the server, MemoService.GetLinkMetadata) and written into the
 * memo, which makes tagging easier. The full composer then opens with the result; saving opens
 * the memo, and Back at any point closes the share.
 */
const ShareTarget = () => {
  const t = useTranslate();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [step, setStep] = useState<Step>({ kind: "choose" });
  // A choice made while the page is still being read waits for it (at most METADATA_TIMEOUT_MS).
  const [pending, setPending] = useState<Step | undefined>();
  const shared = { title: params.get("title"), text: params.get("text"), url: params.get("url") };
  const link = sharedLink(shared);
  const metadata = useQuery({
    queryKey: ["share-link-metadata", link],
    enabled: Boolean(link),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: ({ signal }) =>
      memoServiceClient.getLinkMetadata({ url: link }, { signal: AbortSignal.any([signal, AbortSignal.timeout(METADATA_TIMEOUT_MS)]) }),
  });
  const content = buildSharedMemoContent(shared, metadata.data);
  const fetchingPage = Boolean(link) && metadata.isLoading;
  useEffect(() => {
    if (pending && !fetchingPage) {
      setStep(pending);
      setPending(undefined);
    }
  }, [pending, fetchingPage]);
  const choose = (next: Step) => (fetchingPage ? setPending(next) : setStep(next));

  // Which memo to add to (fork): recently edited first, or by tag when the topic is known.
  // A tag can also narrow the recent list; the search narrows either.
  const user = useCurrentUser();
  const [mode, setMode] = useLocalStorage<"recent" | "tags">("share-pick-mode", "recent");
  const [pickTag, setPickTag] = useState<string | undefined>();
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchText.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchText]);
  const orderedTags = useOrderedTags(useTagCounts(true).data ?? {});
  const showingTags = mode === "tags" && !pickTag;
  const picked = useQuery({
    queryKey: ["share-pick", user?.name, search, pickTag],
    enabled: step.kind === "choose" && Boolean(user) && !showingTags,
    queryFn: async () => {
      const conditions = [buildMemoCreatorFilter(user?.name ?? "")].filter(Boolean);
      if (search) conditions.push(`content.contains(${JSON.stringify(search)})`);
      if (pickTag) conditions.push(`tag in [${JSON.stringify(pickTag)}]`);
      const { memos } = await memoServiceClient.listMemos({ pageSize: 100, filter: conditions.join(" && ") });
      return sortByEdit(memos);
    },
  });

  // Until the server answers, the memos the app already holds (the feed's saved copy) are listed,
  // so the share opens at once.
  const queryClient = useQueryClient();
  const cachedMemos = useMemo(() => {
    const byName = new Map<string, Memo>();
    for (const [, data] of queryClient.getQueriesData<{ pages?: { memos?: Memo[] }[]; memos?: Memo[] }>({ queryKey: memoKeys.lists() })) {
      for (const memo of data?.pages?.flatMap((page) => page.memos ?? []) ?? data?.memos ?? [])
        if (memo.state === State.NORMAL) byName.set(memo.name, memo);
    }
    return sortByEdit([...byName.values()]);
  }, [queryClient]);
  const listed =
    picked.data ??
    cachedMemos
      .filter(
        (memo) =>
          (!pickTag || memo.tags.some((tag) => tag === pickTag || tag.startsWith(`${pickTag}/`))) &&
          (!search || memo.content.toLowerCase().includes(search.toLowerCase())),
      )
      .slice(0, 30);
  const tagRows = orderedTags.filter(([tag]) => !searchText.trim() || tag.toLowerCase().includes(searchText.trim().toLowerCase()));

  useEffect(() => {
    if (!buildSharedMemoContent(shared)) navigate(ROUTES.HOME, { replace: true });
  }, [shared.title, shared.text, shared.url, navigate]);

  const leave = () => navigate(ROUTES.HOME, { replace: true });
  const saved = (memoName: string) => {
    toast.add({ title: t("share-target.saved"), type: "success" });
    // Replace /share so Back never offers to share the same thing again. A memo saved offline
    // has no page until it syncs, so the feed shows it waiting instead.
    navigate(memoName.startsWith(OFFLINE_MEMO_PREFIX) ? ROUTES.HOME : `/${memoName}`, { replace: true });
  };

  if (!content) return null;

  if (step.kind !== "choose") {
    return (
      // Fork: no Back handler of its own. The share is the app's only history entry, so Back
      // leaves the app and returns to the one that shared; saving replaces it with the memo.
      <>
        <MemoEditor
          {...(step.kind === "append" ? { mode: "edit" as const, name: step.name } : { draft: { scope: "share" } })}
          autoFocus
          seedContent={content}
          placeholder={t("editor.any-thoughts")}
          onConfirm={step.kind === "append" ? () => saved(step.name) : saved}
          onCancel={leave}
          onFocusModeExit={leave}
        />
      </>
    );
  }

  const pageTitle = metadata.data?.title || shared.title || link;
  return (
    <section className="mx-auto flex w-full max-w-xl flex-col gap-3 px-3 py-3">
      <div className="flex items-start gap-2 rounded-mu-lg border border-mu-line bg-mu-surface px-3 py-2">
        <LinkIcon className="mt-0.5 mu-icon-sm shrink-0 text-mu-text-secondary" />
        <div className="min-w-0 flex-1">
          <p className="truncate mu-label text-mu-text">{pageTitle || t("share-target.title")}</p>
          <p className="truncate mu-caption text-mu-text-secondary">
            {fetchingPage ? t("share-target.fetching") : metadata.data?.description || link || shared.text}
          </p>
        </div>
        {fetchingPage && <Spinner />}
      </div>

      <h1 className="mu-label text-mu-text">{t("share-target.append")}</h1>
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label={t("share-target.append")} className="flex shrink-0 rounded-mu-md border border-mu-line p-0.5">
          {(["recent", "tags"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => {
                setMode(value);
                setPickTag(undefined);
              }}
              className={cn(
                "rounded-mu-sm px-2.5 py-1 mu-caption mu-focus",
                mode === value ? "bg-mu-well text-mu-text" : "text-mu-text-secondary hover:text-mu-text",
              )}
            >
              {t(value === "recent" ? "share-target.mode-recent" : "share-target.mode-tags")}
            </button>
          ))}
        </div>
        {mode === "recent" && (
          <select
            aria-label={t("share-target.filter-tag")}
            value={pickTag ?? ""}
            onChange={(event) => setPickTag(event.target.value || undefined)}
            className="h-8 min-w-0 flex-1 rounded-mu-md border border-mu-line bg-mu-surface px-2 mu-caption text-mu-text mu-focus"
          >
            <option value="">{t("share-target.all-tags")}</option>
            {orderedTags.map(([tag, count]) => (
              <option key={tag} value={tag}>
                #{tag} ({count})
              </option>
            ))}
          </select>
        )}
        {mode === "tags" && pickTag && (
          <button
            type="button"
            onClick={() => setPickTag(undefined)}
            aria-label={`${t("share-target.clear-tag")} #${pickTag}`}
            className="flex min-w-0 items-center gap-1 rounded-mu-md bg-mu-well px-2 py-1 mu-caption text-mu-text mu-focus"
          >
            <HashIcon className="mu-icon-xs shrink-0" />
            <span className="truncate">{pickTag}</span>
            <XIcon className="mu-icon-xs shrink-0" />
          </button>
        )}
      </div>
      <Input
        value={searchText}
        onChange={(event) => setSearchText(event.target.value)}
        prefix={<SearchIcon />}
        placeholder={showingTags ? t("share-target.search-tag") : t("share-target.search")}
        aria-label={showingTags ? t("share-target.search-tag") : t("share-target.search")}
      />
      {showingTags ? (
        <ul
          aria-label={t("share-target.mode-tags")}
          className="flex max-h-[55svh] flex-col overflow-y-auto rounded-mu-lg border border-mu-line bg-mu-surface"
        >
          {tagRows.map(([tag, count]) => (
            <li key={tag} className="border-b border-mu-line/60 last:border-b-0">
              <button
                type="button"
                onClick={() => {
                  setPickTag(tag);
                  setSearchText("");
                }}
                className="flex w-full min-w-0 items-center gap-2 px-3 py-2.5 text-start hover:bg-mu-hover mu-focus"
              >
                <HashIcon className="mu-icon-sm shrink-0 text-mu-text-secondary" />
                <span className="min-w-0 flex-1 truncate mu-body text-mu-text">{tag}</span>
                <span className="shrink-0 mu-caption text-mu-text-secondary">{count}</span>
              </button>
            </li>
          ))}
          {tagRows.length === 0 && <li className="px-3 py-4 mu-caption text-mu-text-secondary">{t("share-target.no-match")}</li>}
        </ul>
      ) : (
        <ul className="flex max-h-[55svh] flex-col overflow-y-auto rounded-mu-lg border border-mu-line bg-mu-surface">
          {listed.map((memo) => {
            const { title, description } = memoSummary(memo.content);
            return (
              <li key={memo.name} className="border-b border-mu-line/60 last:border-b-0">
                <button
                  type="button"
                  disabled={Boolean(pending)}
                  onClick={() => choose({ kind: "append", name: memo.name })}
                  className="flex w-full min-w-0 flex-col gap-0.5 border border-transparent px-3 py-2 text-start hover:bg-mu-hover mu-focus disabled:opacity-60"
                >
                  <span className="flex w-full min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate mu-body text-mu-text">{title || t("memo.untitled")}</span>
                    <span className="shrink-0 mu-caption text-mu-text-secondary">
                      <RelativeTime date={memo.updateTime ? timestampDate(memo.updateTime) : undefined} />
                    </span>
                  </span>
                  {description && <span className="w-full truncate mu-caption text-mu-text-secondary">{description}</span>}
                </button>
              </li>
            );
          })}
          {picked.isFetching && listed.length === 0 && (
            <li className="flex justify-center py-4">
              <Spinner />
            </li>
          )}
          {!picked.isFetching && listed.length === 0 && (
            <li className="px-3 py-4 mu-caption text-mu-text-secondary">{t("share-target.no-match")}</li>
          )}
        </ul>
      )}

      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={leave}>
          {t("common.cancel")}
        </Button>
        <Button
          variant="neutral"
          icon={<FilePlus2Icon />}
          loading={pending?.kind === "new"}
          disabled={Boolean(pending)}
          onClick={() => choose({ kind: "new" })}
        >
          {t("share-target.new-memo")}
        </Button>
      </div>
    </section>
  );
};

export default ShareTarget;
