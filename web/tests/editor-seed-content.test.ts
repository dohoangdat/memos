import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";
import { initialEditorState } from "@/components/MemoEditor/edit/initialState";
import { cacheService } from "@/components/MemoEditor/edit/services/cacheService";
import { MemoSchema } from "@/types/proto/api/memo_service_pb";

describe("initialEditorState seedContent (shared from another app)", () => {
  it("starts a new memo with the shared text, over a restored draft", () => {
    const draftKey = cacheService.key("users/1", "new:share");
    cacheService.saveNow(draftKey, { ...cacheService.loadDraft(draftKey), content: "old draft" });
    expect(initialEditorState({ draftKey, seedContent: "https://a.vn" }).content).toBe("https://a.vn");
    expect(initialEditorState({ draftKey }).content).toBe("old draft");
  });

  it("puts the shared text at the top of an existing memo, below its title: first line or opening H1 (fork)", () => {
    const memo = create(MemoSchema, { name: "memos/1", content: "Notes\n\n#tag\n\n" });
    const state = initialEditorState({ memo, draftKey: cacheService.key("users/1", "edit:memos/1"), seedContent: "https://a.vn" });
    expect(state.content).toBe("Notes\n\nhttps://a.vn\n\n#tag");
    const titled = create(MemoSchema, { name: "memos/2", content: "# Đọc sau\n\n- cũ" });
    const next = initialEditorState({ memo: titled, draftKey: cacheService.key("users/1", "edit:memos/2"), seedContent: "https://b.vn" });
    expect(next.content).toBe("# Đọc sau\n\nhttps://b.vn\n\n- cũ");
    const imageFirst = create(MemoSchema, { name: "memos/3", content: "![](a.png)\n# Tiêu đề\nnội dung" });
    const third = initialEditorState({ memo: imageFirst, draftKey: cacheService.key("users/1", "edit:memos/3"), seedContent: "X" });
    expect(third.content).toBe("![](a.png)\n# Tiêu đề\n\nX\n\nnội dung");
  });
});
