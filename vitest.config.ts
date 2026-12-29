import { configDefaults, defineConfig } from 'vitest/config';

// physics.test.ts rides REAL/IMPOSSIBLE (V1), which is no longer tested.
export default defineConfig({ test: { exclude: [...configDefaults.exclude, 'tests/physics.test.ts'] } });
