import { createFocusRegistry, FocusNotesFunction } from "./focus-registry";

const focus: FocusNotesFunction = async () => true;

describe("focus registry", () => {
  it("returns a registered focus function", () => {
    const registry = createFocusRegistry<string>();
    registry.register("child", focus);

    expect(registry.get("child")).toBe(focus);
  });

  it("removes the registration when cleanup runs", () => {
    const registry = createFocusRegistry<string>();
    const unregister = registry.register("child", focus);

    unregister();

    expect(registry.get("child")).toBeUndefined();
  });

  it("does not remove a newer replacement when an old cleanup runs", () => {
    const registry = createFocusRegistry<string>();
    const oldFocus: FocusNotesFunction = async () => false;
    const unregisterOld = registry.register("child", oldFocus);
    registry.register("child", focus);

    unregisterOld();

    expect(registry.get("child")).toBe(focus);
  });

  it("supports duplicate cleanup calls", () => {
    const registry = createFocusRegistry<string>();
    const unregister = registry.register("child", focus);

    unregister();
    unregister();

    expect(registry.get("child")).toBeUndefined();
  });
});
