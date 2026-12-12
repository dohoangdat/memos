import type { Location, Memo, Visibility } from "@/types/proto/api/memo_service_pb";
import type { User } from "@/types/proto/api/user_service_pb";
import { canManageMemo } from "@/utils/user";
import { cacheService } from "./services/cacheService";
import { memoService } from "./services/memoService";
import { createInitialState, type EditorState } from "./state/types";

/**
 * Whether a session may place the memo in a Space of its own. Replies are never placed
 * independently: a comment's Space is its parent's. An edited top-level memo can change
 * its Space; a new one can unless its host fixes the target, such as composing inside a
 * Space.
 */
export const canChooseSpaceFor = ({
  memo,
  currentUser,
  parentMemoName,
  defaultSpace,
}: {
  memo?: Memo;
  currentUser: User | undefined;
  parentMemoName?: string;
  defaultSpace?: string;
}): boolean => (memo ? !memo.parent && canManageMemo(memo, currentUser) : !parentMemoName && !defaultSpace);

export interface InitialEditorStateOptions {
  /** The memo being edited; its draft is never restored from the cache. */
  memo?: Memo;
  /** The persisted draft's key, for a new memo or comment. */
  draftKey: string;
  initialFocusMode?: boolean;
  defaultVisibility?: Visibility;
  defaultCreateTime?: Date;
  defaultLocation?: Location;
  /** Whether the draft may carry a Space of its own; a comment's Space is its parent's. */
  canChooseSpace?: boolean;
  /** Text to start with (shared from another app): a new memo's content, or put at the top of an edited memo's. */
  seedContent?: string;
  /** An edited memo's text to start from instead of its stored content (a decrypted locked memo). */
  replaceContent?: string;
}

/**
 * `addition` as a new block at the top of `content` (fork: the newest shared item first), right
 * below the memo's title, so the memo keeps it. The title is the first H1 when the memo opens
 * with one (within its first few lines), otherwise its first line.
 */
export const prependBlock = (content: string, addition: string) => {
  const body = content.replace(/^\s+|\s+$/g, "");
  if (!body) return addition;
  const lines = body.split("\n");
  const firstLines = lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.trim())
    .slice(0, 3);
  const heading = firstLines.find(({ line }) => /^# \S/.test(line));
  const titleEnd = (heading ?? firstLines[0]).index + 1;
  const title = lines.slice(0, titleEnd).join("\n").replace(/\s+$/, "");
  const rest = lines.slice(titleEnd).join("\n").replace(/^\s+/, "");
  return rest ? `${title}\n\n${addition}\n\n${rest}` : `${title}\n\n${addition}`;
};

/**
 * The draft store's first state, computed once when editing starts: the memo's own
 * fields for an edit, otherwise the persisted draft under `draftKey` over the host's
 * defaults. A cached `null` location is one the user removed, so the default does not
 * come back.
 */
export function initialEditorState({
  memo,
  draftKey,
  initialFocusMode = false,
  defaultVisibility,
  defaultCreateTime,
  defaultLocation,
  canChooseSpace = false,
  seedContent,
  replaceContent,
}: InitialEditorStateOptions): EditorState {
  const base = createInitialState(initialFocusMode);
  if (memo) {
    cacheService.clear(draftKey);
    const fromMemo = memoService.fromMemo(memo);
    const state = { ...base, ...fromMemo, content: replaceContent ?? fromMemo.content };
    return seedContent ? { ...state, content: prependBlock(state.content, seedContent) } : state;
  }
  const draft = cacheService.loadDraft(draftKey);
  const visibility = draft.visibility ?? defaultVisibility ?? base.metadata.visibility;
  return {
    ...base,
    content: seedContent ?? draft.content,
    metadata: {
      ...base.metadata,
      attachments: draft.attachments.length > 0 ? draft.attachments : base.metadata.attachments,
      location: draft.location === null ? undefined : (draft.location ?? defaultLocation),
      visibility,
      space: canChooseSpace ? draft.space : undefined,
    },
    timestamps: defaultCreateTime ? { createTime: defaultCreateTime, updateTime: defaultCreateTime } : base.timestamps,
  };
}
