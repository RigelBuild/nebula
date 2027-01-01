---
"@cotal-ai/cli": patch
---

When a foreground `cotal up` is stopped while its manager is still starting, it no longer reports the intentional manager shutdown as a degraded control plane. Genuine manager startup failures still report the warning.
