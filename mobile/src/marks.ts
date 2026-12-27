/**
 * What to tell a teacher after a sheet of marks is saved.
 *
 * Entering the same paper again replaces the mark rather than adding a second
 * one — the same child, subject, term, title, kind and day is the same paper.
 * A screen that answers "recorded" either way gives a teacher no way to tell
 * that they have just overwritten something, and saying it twice over is
 * exactly how duplicated marks went unnoticed before the API started
 * correcting them.
 *
 * Pure, and out here rather than inside the screen, so the wording can be
 * pinned by a test. The web portal says the same thing in its own words; what
 * has to match is the distinction, not the phrasing.
 */
export const savedMarksNote = (recorded: number, updated: number): string => {
  const plural = (n: number) => (n === 1 ? "mark" : "marks");
  if (updated && !recorded) {
    // The pronoun has to agree: one mark is "it was", not "they were".
    const was = updated === 1 ? "it was" : "they were";
    return `Saved. ${updated} ${plural(updated)} replaced — ${was} already recorded for this term.`;
  }
  if (updated) return `Saved. ${recorded} ${plural(recorded)} recorded, and ${updated} replaced.`;
  return `Saved. ${recorded} ${plural(recorded)} recorded.`;
};
