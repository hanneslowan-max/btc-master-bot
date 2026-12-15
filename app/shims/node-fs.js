// Browser stand-in for node:fs. The engine only touches the disk in its offline/CLI modes,
// which the app never uses.
const unavailable = () => { throw new Error('Sistem berkas tidak tersedia di browser'); };
export const existsSync = () => false;
export const readFileSync = unavailable;
export const writeFileSync = unavailable;
export const appendFileSync = unavailable;
