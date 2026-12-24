/**
 * Done tasks sink (fork): when an item of a checklist is ticked it moves below a `---` line that
 * splits the list in two, open tasks above and done tasks below; unticking moves it back up.
 *
 * A checklist here is a run of top-level `- [ ]` / `- [x]` items (with their indented lines),
 * optionally split once by a `---` line between blank lines, which is how this function writes it.
 */

const TASK = /^[-*+] \[( |x|X)\](?: |$)/;
const DIVIDER = /^(?:-{3,}|\*{3,}|_{3,})\s*$/;

interface Item {
  lines: string[];
  done: boolean;
}

interface Group {
  start: number;
  end: number; // exclusive
  items: Item[];
  /** Items written after the divider, in their original group (to keep relative order). */
  splitAt: number | undefined;
}

const findGroups = (lines: string[]): Group[] => {
  const groups: Group[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!TASK.test(lines[i])) {
      i++;
      continue;
    }
    const group: Group = { start: i, end: i, items: [], splitAt: undefined };
    let inFence = false;
    while (i < lines.length) {
      const line = lines[i];
      const task = line.match(TASK);
      if (task && !inFence) {
        group.items.push({ lines: [line], done: task[1] !== " " });
        i++;
        continue;
      }
      const last = group.items[group.items.length - 1];
      if (/^\s+\S/.test(line)) {
        if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
        last.lines.push(line);
        i++;
        continue;
      }
      if (inFence && line.trim() === "") {
        last.lines.push(line);
        i++;
        continue;
      }
      // Blank lines and at most one divider may sit between items of the same list.
      let j = i;
      while (j < lines.length && lines[j].trim() === "") j++;
      let divider = false;
      if (group.splitAt === undefined && j < lines.length && DIVIDER.test(lines[j]) && j > i) {
        divider = true;
        j++;
        while (j < lines.length && lines[j].trim() === "") j++;
      }
      if (j < lines.length && j > i && TASK.test(lines[j])) {
        if (divider) group.splitAt = group.items.length;
        i = j;
        continue;
      }
      break;
    }
    // Trailing blank lines stay outside the group.
    group.end = i;
    groups.push(group);
  }
  return groups;
};

/** An item with no text, such as the new line left after the last task; dropped when sorting. */
const isEmpty = (item: Item) => item.lines.length === 1 && item.lines[0].replace(TASK, "").trim() === "";

const render = (group: Group): string[] => {
  const keep = (items: Item[]) => items.filter((item) => !isEmpty(item));
  const before = keep(group.splitAt === undefined ? group.items : group.items.slice(0, group.splitAt));
  const after = keep(group.splitAt === undefined ? [] : group.items.slice(group.splitAt));
  const open = [...before, ...after].filter((item) => !item.done);
  // Newly ticked items (still above the line) lead the done part; earlier ones follow.
  const done = [...before.filter((item) => item.done), ...after.filter((item) => item.done)];
  const lines = (items: Item[]) => items.flatMap((item) => item.lines);
  if (!open.length) return lines(done);
  if (!done.length) return lines(open);
  return [...lines(open), "", "---", "", ...lines(done)];
};

/**
 * `markdown` with its checklists split into open and done parts. With `previous` (the text
 * before a tick), only the checklists that changed are rearranged, so a list the user ordered by
 * hand elsewhere in the memo is left alone.
 */
export function sinkDoneTasks(markdown: string, previous?: string): string {
  const lines = markdown.split("\n");
  const groups = findGroups(lines);
  if (!groups.length) return markdown;
  const unchanged = new Set(
    previous === undefined
      ? []
      : findGroups(previous.split("\n")).map((group) => previous.split("\n").slice(group.start, group.end).join("\n")),
  );
  let result: string[] = [];
  let cursor = 0;
  for (const group of groups) {
    result = result.concat(lines.slice(cursor, group.start));
    const raw = lines.slice(group.start, group.end);
    result = result.concat(unchanged.has(raw.join("\n")) ? raw : render(group));
    cursor = group.end;
  }
  return result.concat(lines.slice(cursor)).join("\n");
}

/** Whether `next` differs from `previous` only in task checkboxes: a tick, not an edit. */
export const isTaskTick = (previous: string, next: string): boolean => {
  if (previous === next) return false;
  const strip = (text: string) => text.replace(/^([-*+] )\[(?: |x|X)\](?= |$)/gm, "$1[]");
  return strip(previous) === strip(next);
};
