// Browser stand-in for node:path (only used by the engine's CLI entry check).
export const resolve = (...parts) => parts.join('/');
