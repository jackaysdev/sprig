import { describe, expect, it } from "vitest";
import { autoBullet, BULLET, continueBullet, indentBullets, toggleBullets } from "./bullets";

describe("autoBullet", () => {
  it('turns "- " at the start of a line into a bullet', () => {
    expect(autoBullet("- ", 2)).toEqual({ value: BULLET, start: 2, end: 2 });
  });

  it('works for "* " and keeps the indent', () => {
    const value = "groceries\n  * ";
    expect(autoBullet(value, value.length)).toEqual({ value: "groceries\n  • ", start: 14, end: 14 });
  });

  it("leaves a dash in the middle of a line alone", () => {
    expect(autoBullet("oat - ", 6)).toBeNull();
  });
});

describe("continueBullet", () => {
  it("starts a new bullet with the same indent when you press return", () => {
    const value = "  • milk";
    expect(continueBullet(value, value.length, value.length)).toEqual({
      value: "  • milk\n  • ",
      start: 13,
      end: 13,
    });
  });

  it("ends the list when you press return on an empty bullet", () => {
    const value = "• milk\n• ";
    expect(continueBullet(value, value.length, value.length)).toEqual({ value: "• milk\n", start: 7, end: 7 });
  });

  it("does nothing on a plain line or with text selected", () => {
    expect(continueBullet("just a note", 4, 4)).toBeNull();
    expect(continueBullet("• milk", 2, 4)).toBeNull();
  });
});

describe("indentBullets", () => {
  it("nests every bullet in the selection by two spaces", () => {
    const value = "• one\n• two";
    expect(indentBullets(value, 0, value.length, false)?.value).toBe("  • one\n  • two");
  });

  it("un-nests with shift+tab, but never past the left edge", () => {
    expect(indentBullets("  • one\n• two", 0, 13, true)?.value).toBe("• one\n• two");
  });

  it("does nothing when no line is a bullet", () => {
    expect(indentBullets("plain\ntext", 0, 10, false)).toBeNull();
  });
});

describe("toggleBullets", () => {
  it("bullets every non-empty line in the selection", () => {
    const value = "eggs\n\nbread";
    expect(toggleBullets(value, 0, value.length).value).toBe("• eggs\n\n• bread");
  });

  it("removes the bullets when every line already has one", () => {
    const value = "• eggs\n  • bread";
    expect(toggleBullets(value, 0, value.length).value).toBe("eggs\n  bread");
  });

  it("moves the caret along with the text it was in", () => {
    // caret after "eg" moves right by the two characters the bullet adds
    expect(toggleBullets("eggs", 2, 2)).toEqual({ value: "• eggs", start: 4, end: 4 });
  });
});
