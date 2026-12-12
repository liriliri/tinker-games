/**
 * A dev build opens every stage, so a layout, a boss or a secret stage can be
 * checked without playing through the ones before it. Vite folds the flag to
 * false in a production build, which drops the branch with it.
 */
export const DEV_MODE = import.meta.env.DEV
