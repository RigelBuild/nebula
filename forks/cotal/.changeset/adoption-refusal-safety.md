---
"@cotal-ai/core": patch
"@cotal-ai/manager": patch
"@cotal-ai/seat": patch
"@cotal-ai/tmux": patch
"@cotal-ai/zellij": patch
---

Preserve live seats when adoption is refused or fails. Status reports unadopted seats as deferred; they stay held until adoption, proven exit, or operator attestation. Report a pinned native manager recovery command when a preservation abort fails.
