import { describe, expect, it } from "vitest";
import { isTaskTick, sinkDoneTasks } from "@/utils/task-order";

describe("sinkDoneTasks (fork)", () => {
  it("moves a ticked task below a divider, keeping order", () => {
    const before = "# Todo\n\n- [ ] a\n- [ ] b\n- [ ] c\n\n#Working";
    const ticked = "# Todo\n\n- [ ] a\n- [x] b\n- [ ] c\n\n#Working";
    expect(sinkDoneTasks(ticked, before)).toBe("# Todo\n\n- [ ] a\n- [ ] c\n\n---\n\n- [x] b\n\n#Working");
  });

  it("puts the newest done task first in the done part, and unticking moves it back up", () => {
    const sorted = "- [ ] a\n- [ ] c\n\n---\n\n- [x] b";
    const tickA = "- [x] a\n- [ ] c\n\n---\n\n- [x] b";
    expect(sinkDoneTasks(tickA, sorted)).toBe("- [ ] c\n\n---\n\n- [x] a\n- [x] b");
    const untickB = "- [ ] c\n\n---\n\n- [x] a\n- [ ] b";
    expect(sinkDoneTasks(untickB, "- [ ] c\n\n---\n\n- [x] a\n- [x] b")).toBe("- [ ] c\n- [ ] b\n\n---\n\n- [x] a");
  });

  it("drops the divider when every task is done or open, and keeps nested lines with their task", () => {
    expect(sinkDoneTasks("- [ ] a\n\n---\n\n- [ ] b", "- [ ] a\n\n---\n\n- [x] b")).toBe("- [ ] a\n- [ ] b");
    expect(sinkDoneTasks("- [x] a\n  note\n- [ ] b", "- [ ] a\n  note\n- [ ] b")).toBe("- [ ] b\n\n---\n\n- [x] a\n  note");
  });

  it("leaves other checklists of the memo alone", () => {
    const other = "- [x] keep\n- [ ] order";
    const before = `${other}\n\ntext\n\n- [ ] a\n- [ ] b`;
    const ticked = `${other}\n\ntext\n\n- [x] a\n- [ ] b`;
    expect(sinkDoneTasks(ticked, before)).toBe(`${other}\n\ntext\n\n- [ ] b\n\n---\n\n- [x] a`);
  });

  it("tells a tick from an edit", () => {
    expect(isTaskTick("- [ ] a", "- [x] a")).toBe(true);
    expect(isTaskTick("- [ ] a", "- [ ] ab")).toBe(false);
  });
});

describe("sinkDoneTasks with an empty task line (fork)", () => {
  it("drops an empty task line left after the last task", () => {
    expect(sinkDoneTasks("- [x] a\n- [ ] b\n- [ ]", "- [ ] a\n- [ ] b\n- [ ]")).toBe("- [ ] b\n\n---\n\n- [x] a");
  });
});
