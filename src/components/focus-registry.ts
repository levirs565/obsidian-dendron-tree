import type { Note } from "../engine/note";

export type FocusNotesFunction = (pathNotes: Note[]) => Promise<boolean>;

interface FocusRegistration {
  focus: FocusNotesFunction;
}

export function createFocusRegistry<Key>() {
  const registrations = new Map<Key, FocusRegistration>();

  return {
    get(key: Key) {
      return registrations.get(key)?.focus;
    },

    register(key: Key, focus: FocusNotesFunction) {
      const registration: FocusRegistration = { focus };
      registrations.set(key, registration);

      return () => {
        if (registrations.get(key) === registration) registrations.delete(key);
      };
    },
  };
}
