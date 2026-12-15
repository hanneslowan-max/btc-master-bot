// Browser stand-in for node:url (only used by the engine's CLI entry check).
export const pathToFileURL = p => ({ href: String(p) });
