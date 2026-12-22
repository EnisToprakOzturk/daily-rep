// The github.io build (`vite build --mode phone`, see .env.phone) has no PC: no sync, data only on the phone.
// Read once here; everything else asks services.phoneOnly so tests can choose the mode.
export const PHONE_ONLY: boolean = import.meta.env.VITE_PHONE_ONLY === '1';
