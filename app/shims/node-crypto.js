// Browser stand-in for node:crypto (only used by the engine's CLI self-test).
export const createHash = () => { throw new Error('createHash tidak tersedia di browser'); };
