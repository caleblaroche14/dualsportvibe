/** True on phones only. Tablets and computers, touch screens included, keep the normal game. */
export const PHONE = typeof navigator !== 'undefined' && /iPhone|iPod|Android.+Mobile/.test(navigator.userAgent);
