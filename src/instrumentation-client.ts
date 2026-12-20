import { z } from "zod";

// Runs before the application becomes interactive. Zod 4 probes for eval
// support with `new Function("")`; under our Content-Security-Policy (no
// 'unsafe-eval') that caught probe is still reported as a CSP violation on
// every page that mounts a validated form. `jitless` skips the probe and uses
// the interpreter, which is the documented setting for strict CSPs. Validation
// results are identical; server-side parsing keeps the default fast path.
z.config({ jitless: true });
