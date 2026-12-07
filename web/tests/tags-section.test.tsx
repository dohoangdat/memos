import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SIDEBAR_ROW_BOX_CLASSES, SIDEBAR_ROW_COUNT_RAIL_CLASSES, SIDEBAR_ROW_SLOT_CLASSES } from "@/components/AppSidebar/SidebarRow";
import TagsSection from "@/components/AppSidebar/TagsSection";
import { MemoFilterProvider } from "@/contexts/MemoFilterContext";

// The user's tag order comes from the server; without one, tags come most used first.
vi.mock("@/hooks/useTagOrder", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/useTagOrder")>("@/hooks/useTagOrder");
  return { ...actual, useOrderedTags: (counts: Record<string, number>) => actual.orderTags(counts, []) };
});

vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));
// The rename dialog's data hooks; the dialog stays closed in these tests.
vi.mock("@/components/TagRename/TagRenameDialog", () => ({ TagRenameDialog: () => null }));

describe("TagsSection", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("keeps the title count-free and uses the shared section action grammar", () => {
    render(
      <MemoryRouter>
        <MemoFilterProvider>
          <TagsSection tagCount={{ a: 2, "a/b": 1 }} scope="home" />
        </MemoFilterProvider>
      </MemoryRouter>,
    );

    const heading = screen.getByRole("heading", { name: "common.tags", level: 2 });
    expect(heading.parentElement).toHaveTextContent(/^common.tags$/);

    // Fork: the section's one action opens the tag manager page.
    const manage = screen.getByRole("link", { name: "setting.tag-manager.label" });
    expect(manage).toHaveAttribute("href", "/setting#tag-manager");
    expect(manage.querySelector("svg")).not.toBeNull();
    expect(screen.queryByRole("menuitemcheckbox")).not.toBeInTheDocument();
  });

  it("shows the tree view when chosen on the tag manager page", () => {
    localStorage.setItem("tag-view-as-tree", "true");
    render(
      <MemoryRouter>
        <MemoFilterProvider>
          <TagsSection tagCount={{ a: 2, "a/b": 1 }} scope="home" />
        </MemoFilterProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("tree")).toBeInTheDocument();
  });

  it("offers a rename on your own tags only", () => {
    const { rerender } = render(
      <MemoryRouter>
        <MemoFilterProvider>
          <TagsSection tagCount={{ alpha: 2 }} scope="home" />
        </MemoFilterProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: "tag-rename.action #alpha" })).toBeNull();
    rerender(
      <MemoryRouter>
        <MemoFilterProvider>
          <TagsSection tagCount={{ alpha: 2 }} scope="home" canRename />
        </MemoFilterProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "tag-rename.action #alpha" })).toBeInTheDocument();
  });

  it("keeps flat rows on the shared row grammar with a trailing count rail", () => {
    render(
      <MemoryRouter>
        <MemoFilterProvider>
          <TagsSection tagCount={{ alpha: 2, "a/very-long-tag-path": 1 }} scope="home" />
        </MemoFilterProvider>
      </MemoryRouter>,
    );

    const alpha = screen.getByText("alpha");
    const alphaButton = alpha.closest("button") as HTMLButtonElement;
    const path = alpha.parentElement?.parentElement as HTMLSpanElement;
    const count = screen.getByText("2");

    expect(alphaButton.parentElement).toHaveClass(...SIDEBAR_ROW_BOX_CLASSES.split(" "));
    // The # sits in the same fixed slot the tree uses, so switching modes keeps it in place.
    expect(alphaButton.firstElementChild).toHaveClass(...SIDEBAR_ROW_SLOT_CLASSES.split(" "));
    expect(path).toHaveClass("truncate", "text-start");
    expect(path).not.toContainElement(count);
    expect(count).toHaveClass(...SIDEBAR_ROW_COUNT_RAIL_CLASSES.split(" "));
  });
});
